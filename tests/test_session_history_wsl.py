"""Vizzer's session history when the engine runs under WSL on a Windows checkout.

Claude and Codex run on Windows: they keep their transcripts in the Windows home
and record working directories such as ``g:\\work\\demo``. The engine needs Unix
file locks, so it runs under WSL, where the same checkout is ``/mnt/g/work/demo``.

The fixtures build a made-up drive G in a temp folder and stand in for the WSL
drive table, so these tests run on any system. No real transcript is read.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

from vizzer import config, session_history as h, wsl


def git(*args):
    subprocess.run(["git", *map(str, args)], check=True, capture_output=True)


def scratch(test):
    """A temporary folder removed after *test* (Python 3.9 has no ignore_cleanup_errors)."""
    folder = Path(tempfile.mkdtemp()).resolve()
    test.addCleanup(shutil.rmtree, folder, ignore_errors=True)
    return folder


class WslHistoryTest(unittest.TestCase):
    def setUp(self):
        self.base = scratch(self)
        self.drive = self.base / "mnt/g"
        self.windows = self.base / "mnt/c"
        self.linux_home = self.base / "root"
        self.home = self.windows / "Users/alex"
        self.repo = self.drive / "work/demo"
        for folder in (self.linux_home, self.home, self.repo):
            folder.mkdir(parents=True)
        git("init", "-q", self.repo)
        git("-C", self.repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid",
            "commit", "-q", "--allow-empty", "-m", "start")
        for target in (patch.object(wsl, "active", lambda: True),
                       patch.object(wsl, "drive_mounts",
                                    lambda: {"c": self.windows, "g": self.drive}),
                       patch.object(Path, "home", lambda: self.linux_home)):
            target.start()
            self.addCleanup(target.stop)

    def windows_worktree(self, repo, name):
        """A linked worktree whose pointers are drive paths, as Git for Windows writes them."""
        checkout = repo / ".claude/worktrees" / name
        git("-C", repo, "worktree", "add", "-q", "--detach", checkout)
        inside = "G:/" + repo.relative_to(self.drive).as_posix()
        pointer = checkout / ".git"
        pointer.unlink()  # Hidden on Windows, where it cannot be rewritten in place.
        pointer.write_text(f"gitdir: {inside}/.git/worktrees/{name}\n")
        (repo / ".git/worktrees" / name / "gitdir").write_text(
            f"{inside}/.claude/worktrees/{name}/.git\n")
        return checkout

    def history(self, root=None, **options):
        return h.History(root or self.repo, **options)

    def scan(self, index):
        index.refreshing = True
        index._scan()
        self.assertEqual(index.error, "")
        return {session["id"] for session in index.payload()["sessions"]}

    def codex(self, name, cwd, home=None):
        folder = (home or self.home) / ".codex/sessions/2026/01/01"
        folder.mkdir(parents=True, exist_ok=True)
        meta = {"id": name} if cwd is None else {"id": name, "cwd": cwd}
        records = [
            {"type": "session_meta", "payload": meta},
            {"timestamp": h.iso(time.time()), "type": "event_msg",
             "payload": {"type": "agent_message", "message": "Worked on story:made-up."}},
        ]
        (folder / f"{name}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records))

    def claude(self, name, cwd, folder, home=None):
        folder = (home or self.home) / ".claude/projects" / folder
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{name}.jsonl").write_text(json.dumps({
            "timestamp": h.iso(time.time()), "type": "assistant", "sessionId": name, "cwd": cwd,
            "message": {"content": [{"type": "text", "text": "Worked on story:made-up."}]},
        }) + "\n")

    def test_windows_home_and_drive_letters_in_either_case_are_found(self):
        self.codex("upper", r"G:\work\demo")
        self.codex("lower", r"g:\work\demo")
        self.codex("subfolder", "G:\\work\\demo\\.git\\..")
        self.codex("extended", "\\\\?\\G:\\work\\demo")
        self.claude("claude", r"g:\work\demo", "G--work-demo")
        index = self.history()
        self.assertEqual(self.scan(index), {
            "codex:upper", "codex:lower", "codex:subfolder", "codex:extended", "claude:claude"})
        self.assertEqual(index.coverage, {"Codex": 4, "Claude": 1, "unreadable": 0})
        self.assertEqual(index.payload()["references"][0]["storyId"], "story:made-up")

    def test_worktrees_made_by_git_for_windows_belong_to_the_checkout(self):
        checkout = self.windows_worktree(self.repo, "feature")
        (checkout / "src").mkdir()
        self.codex("worktree", r"g:\work\demo\.claude\worktrees\feature")
        self.codex("inside", "G:\\work\\demo\\.claude\\worktrees\\feature\\src")
        self.codex("main", r"G:\work\demo")
        expected = {"codex:worktree", "codex:inside", "codex:main"}
        self.assertEqual(self.scan(self.history()), expected)
        # Serving the worktree itself is the same Git family.
        served = self.history(checkout)
        self.assertEqual(served.project_name, "demo")
        self.assertEqual(self.scan(served), expected)

    def test_other_repositories_and_removed_worktrees_stay_out(self):
        other = self.drive / "work/demo-secrets"
        other.mkdir()
        git("init", "-q", other)
        git("-C", other, "-c", "user.name=t", "-c", "user.email=t@example.invalid",
            "commit", "-q", "--allow-empty", "-m", "start")
        self.windows_worktree(other, "theirs")
        self.windows_worktree(self.repo, "gone")
        shutil.rmtree(self.repo / ".claude/worktrees/gone")
        # A folder that claims one of this checkout's worktrees without being it.
        self.windows_worktree(self.repo, "real")
        forged = self.drive / "work/forged"
        forged.mkdir()
        shutil.copy(self.repo / ".claude/worktrees/real/.git", forged / ".git")
        self.codex("sibling", r"G:\work\demo-secrets")
        self.codex("sibling-worktree", r"G:\work\demo-secrets\.claude\worktrees\theirs")
        self.codex("removed", r"G:\work\demo\.claude\worktrees\gone")
        self.codex("forged", r"G:\work\forged")
        self.codex("unmounted", r"Z:\work\demo")
        self.claude("claude-sibling", r"G:\work\demo-secrets", "G--work-demo-secrets")
        self.assertEqual(self.scan(self.history(cache=self.base / "a")), set())
        listed = self.history(cache=self.base / "b",
                              checkout_roots=[r"g:\work\Demo\.claude\worktrees\gone"])
        self.assertEqual(self.scan(listed), {"codex:removed"})

    def test_every_windows_profile_with_transcripts_and_the_linux_home_are_read(self):
        second = self.windows / "Users/second"
        (self.windows / "Users/Public").mkdir()
        self.codex("one", r"G:\work\demo")
        self.codex("two", r"G:\work\demo", home=second)
        self.codex("linux", r"G:\work\demo", home=self.linux_home)
        index = self.history()
        self.assertEqual(set(index.homes), {self.linux_home, self.home, second})
        self.assertEqual(self.scan(index), {"codex:one", "codex:two", "codex:linux"})
        self.assertEqual(index.cache.parent, self.linux_home / ".cache/vizzer")

    def test_projects_served_from_their_own_folder_do_not_share_a_cache(self):
        # The launcher runs `vizzer serve` in the project folder, so the root is ".".
        other = self.drive / "work/other"
        other.mkdir()
        self.addCleanup(os.chdir, os.getcwd())
        found = []
        for folder in (self.repo, other):
            os.chdir(folder)
            found.append(h.history_cache_dir(Path(".")))
        self.assertNotEqual(*found)
        self.assertEqual(found[0], h.history_cache_dir(self.repo))

    def test_configured_homes_replace_discovery(self):
        second = self.windows / "Users/second"
        self.codex("one", r"G:\work\demo")
        self.codex("two", r"G:\work\demo", home=second)
        index = self.history(homes=[r"C:\Users\second"])
        self.assertEqual(self.scan(index), {"codex:two"})

    def test_codex_titles_are_read_without_touching_the_windows_database(self):
        self.codex("titled", r"G:\work\demo")
        database = self.home / ".codex/state_5.sqlite"
        connection = sqlite3.connect(database)
        connection.execute("CREATE TABLE threads(id,title,cwd,git_branch,model)")
        connection.execute("INSERT INTO threads VALUES('titled','',?,'main','m')", (r"G:\work\demo",))
        connection.commit()
        connection.close()
        before = sorted(path.name for path in database.parent.iterdir())
        index = self.history()
        self.scan(index)
        session = index.session("codex:titled")
        self.assertEqual(session["branch"], "main")
        # The fallback label names the checkout folder, not the whole drive path.
        self.assertEqual(session["title"], "demo · codex:titled")
        self.assertEqual(sorted(path.name for path in database.parent.iterdir()), before)

    def test_sessions_without_an_absolute_working_directory_stay_out(self):
        # Served from its own folder, as the launcher does: a relative or
        # untranslatable working directory must not resolve to the served root.
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(self.repo)
        for name, cwd in (("missing", None), ("empty", ""), ("dot", "."),
                          ("unmounted-parent", "Z:/.."), ("bare-drive", "G:"),
                          ("unc", "\\\\server\\share"), ("relative", "work")):
            self.codex(name, cwd)
        self.assertEqual(self.scan(self.history(Path("."))), set())

    def test_a_network_path_written_with_forward_slashes_stays_out(self):
        # Windows reads //mnt/g/... as share "g" on server "mnt", not as this drive.
        self.codex("unc", "/" + str(self.repo))
        self.assertEqual(self.scan(self.history()), set())

    def test_worktree_records_with_relative_paths_are_followed(self):
        checkout = self.windows_worktree(self.repo, "relative")
        (checkout / ".git").write_text("gitdir: ../../../.git/worktrees/relative\n")
        (self.repo / ".git/worktrees/relative/gitdir").write_text(
            "../../../.claude/worktrees/relative/.git\n")
        self.assertEqual(wsl.worktree_common_dir(checkout),
                         (self.repo / ".git").resolve())
        copy = self.drive / "work/copy"
        copy.mkdir()
        (copy / ".git").write_text("gitdir: ../demo/.git/worktrees/relative\n")
        self.assertIsNone(wsl.worktree_common_dir(copy))

    def test_a_profile_with_only_archived_codex_sessions_is_read(self):
        archived = self.windows / "Users/archived/.codex/archived_sessions"
        archived.mkdir(parents=True)
        self.assertIn(self.windows / "Users/archived", wsl.windows_homes())

    def forged_record(self, name, *, commondir):
        """A checkout whose own worktree record points back at it and claims *commondir*."""
        checkout = self.drive / "work" / name
        record = checkout / "record"
        record.mkdir(parents=True)
        (checkout / ".git").write_text(f"gitdir: G:/work/{name}/record\n")
        (record / "gitdir").write_text(f"G:/work/{name}/.git\n")
        (record / "commondir").write_text(commondir + "\n")
        return checkout

    def test_a_worktree_record_outside_the_served_repository_is_refused(self):
        self.forged_record("absolute", commondir="G:/work/demo/.git")
        self.forged_record("relative", commondir="../../demo/.git")
        self.codex("absolute", r"G:\work\absolute")
        self.codex("relative", r"G:\work\relative")
        self.assertEqual(self.scan(self.history()), set())

    def test_a_link_to_a_registered_worktree_pointer_is_refused(self):
        real = self.windows_worktree(self.repo, "real")
        for name, link in (("symlinked", os.symlink), ("hardlinked", os.link)):
            folder = self.drive / "work" / name
            folder.mkdir()
            link(real / ".git", folder / ".git")
            self.codex(name, f"G:\\work\\{name}")
        self.codex("real", r"G:\work\demo\.claude\worktrees\real")
        self.assertEqual(self.scan(self.history()), {"codex:real"})

    def titles(self, home, *rows):
        database = home / ".codex/state_5.sqlite"
        database.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(database)
        connection.execute("CREATE TABLE threads(id,title,cwd,git_branch,model)")
        connection.executemany("INSERT INTO threads VALUES(?,?,?,?,?)", rows)
        connection.commit()
        connection.close()

    def test_codex_titles_come_only_from_the_session_home_and_project(self):
        second = self.windows / "Users/second"
        self.codex("mine", r"G:\work\demo")
        self.codex("moved", r"G:\work\demo")
        (second / ".codex/sessions").mkdir(parents=True)
        self.titles(second, ("mine", "Second's private title", r"G:\work\private", "b", "m"))
        self.titles(self.home, ("moved", "Elsewhere", r"G:\work\private", "b", "m"))
        index = self.history()
        self.scan(index)
        for sid in ("codex:mine", "codex:moved"):
            session = index.session(sid)
            self.assertEqual(session["cwd"], r"G:\work\demo")
            self.assertNotIn(session["title"], {"Second's private title", "Elsewhere"})

    def test_another_profiles_title_database_is_ignored_even_inside_the_project(self):
        second = self.windows / "Users/second"
        self.codex("mine", r"G:\work\demo")
        (second / ".codex/sessions").mkdir(parents=True)
        self.titles(second, ("mine", "Second's title", r"G:\work\demo", "b", "m"))
        index = self.history()
        self.scan(index)
        self.assertNotEqual(index.session("codex:mine")["title"], "Second's title")

    def test_a_session_takes_titles_from_its_innermost_configured_home(self):
        inner = self.home / "inner"
        self.codex("deep", r"G:\work\demo", home=inner)
        self.titles(self.home, ("deep", "Outer", r"G:\work\demo", "b", "m"))
        self.titles(inner, ("deep", "Inner", r"G:\work\demo", "b", "m"))
        index = self.history(homes=[str(inner), str(self.home)])
        self.scan(index)
        self.assertEqual(index.session("codex:deep")["title"], "Inner")

    def test_app_metadata_without_a_directory_is_not_applied(self):
        self.codex("blank", r"G:\work\demo")
        self.titles(self.home, ("blank", "Nowhere", None, "other", "m"))
        index = self.history()
        self.scan(index)
        session = index.session("codex:blank")
        self.assertEqual((session["cwd"], session["branch"]), (r"G:\work\demo", ""))
        self.assertIn("demo", index.log("codex:blank")["markdown"])

    def test_app_metadata_that_leaves_the_project_is_not_applied(self):
        worktree = self.windows_worktree(self.repo, "real")
        place = r"G:\work\demo\.claude\worktrees\real"
        self.codex("moved", r"G:\work\demo")
        self.titles(self.home, ("moved", "Inside", place, "main", "m"))
        index = self.history()
        self.scan(index)
        self.assertEqual(index.session("codex:moved")["title"], "Inside")
        shutil.rmtree(worktree)
        with sqlite3.connect(self.home / ".codex/state_5.sqlite") as app:
            app.execute("UPDATE threads SET title='Elsewhere', git_branch='other'")
        self.scan(index)
        session = index.session("codex:moved")
        self.assertEqual((session["title"], session["branch"]), ("Inside", "main"))

    def test_a_failing_title_database_does_not_stop_the_scan(self):
        self.codex("mine", r"G:\work\demo")
        index = self.history()
        with patch.object(h.History, "_update_codex_labels",
                          side_effect=PermissionError(13, "Permission denied")):
            self.assertEqual(self.scan(index), {"codex:mine"})
        name = hashlib.sha256(b"codex:mine").hexdigest()[:20] + ".md"
        self.assertIn("story:made-up", (index.cache / "work-history" / name).read_text())

    def test_a_newly_mounted_drive_rebuilds_the_cache(self):
        self.codex("mine", r"G:\work\demo")
        with patch.object(wsl, "drive_mounts", lambda: {"c": self.windows}):
            self.assertEqual(self.scan(self.history()), set())
        self.assertEqual(self.scan(self.history()), {"codex:mine"})

    def test_codex_title_database_is_opened_immutable_only_under_wsl(self):
        self.codex("titled", r"G:\work\demo")
        self.titles(self.home, ("titled", "Title", r"G:\work\demo", "main", "m"))
        opened = []
        real_connect = sqlite3.connect

        def connect(target, *args, **kwargs):
            opened.append(str(target))
            return real_connect(target, *args, **kwargs)

        with patch.object(h.sqlite3, "connect", connect):
            index = self.history()
            self.scan(index)
            with patch.object(wsl, "active", lambda: False):
                index.update_codex_labels()
        uris = [target for target in opened if target.endswith(("immutable=1", "mode=ro"))]
        self.assertEqual([uri.rsplit("?", 1)[1] for uri in uris], ["immutable=1", "mode=ro"])
        self.assertEqual(index.session("codex:titled")["title"], "Title")

    def test_a_profile_that_cannot_be_listed_does_not_stop_the_scan(self):
        second = self.windows / "Users/second"
        self.codex("other", r"G:\work\demo", home=second)
        (second / ".claude/projects").mkdir(parents=True)
        self.codex("mine", r"G:\work\demo")
        locked = second / ".claude/projects"
        real_iterdir = Path.iterdir

        def iterdir(path):
            if path == locked:
                raise PermissionError(13, "Permission denied", str(path))
            return real_iterdir(path)

        index = self.history()
        with patch.object(Path, "iterdir", iterdir):
            self.assertEqual(self.scan(index), {"codex:mine", "codex:other"})
        self.assertEqual(index.coverage["unreadable"], 1)

    def test_claude_folder_names_match_in_any_case(self):
        self.claude("upper", r"G:\work\demo", "G--WORK-DEMO")
        self.assertEqual(self.scan(self.history()), {"claude:upper"})

    def test_a_profile_that_is_no_longer_discovered_leaves_the_cache(self):
        second = self.windows / "Users/second"
        self.codex("mine", r"G:\work\demo")
        self.codex("theirs", r"G:\work\demo", home=second)
        self.assertEqual(self.scan(self.history()), {"codex:mine", "codex:theirs"})
        shutil.rmtree(second / ".codex")
        self.assertEqual(self.scan(self.history()), {"codex:mine"})

    def test_configuration_accepts_windows_paths(self):
        folder = self.repo / "vizzer"
        folder.mkdir()
        (folder / "vizzer.toml").write_text(
            "[session_history]\nenabled = true\n"
            'homes = ["C:/Users/second"]\ncheckout_roots = ["G:\\\\work\\\\old"]\n')
        loaded = config.Config.load(self.repo)
        self.assertEqual(loaded.get("session_history.homes"), ["C:/Users/second"])
        roots = self.history(
            checkout_roots=loaded.get("session_history.checkout_roots")).checkout_roots
        self.assertEqual(roots, (self.drive / "work/old",))
        (folder / "vizzer.toml").write_text('[session_history]\nhomes = ["relative"]\n')
        with self.assertRaises(config.ConfigError):
            config.Config.load(self.repo)


class DrivePathTest(unittest.TestCase):
    MOUNTS = (
        "C:\\134 /mnt/c 9p rw,aname=drvfs;path=C:\\;uid=0 0 0\n"
        "G:\\134 /win\\040drives/g drvfs rw 0 0\n"
        "C:\\134Program\\040Files\\134Docker /Docker/host 9p rw 0 0\n"
        "/dev/sdc / ext4 rw 0 0\n")

    def test_drive_table_comes_from_the_mounts(self):
        table = wsl.parse_mounts(self.MOUNTS)
        self.assertEqual(table, {"c": Path("/mnt/c"), "g": Path("/win drives/g")})

    def test_nothing_changes_outside_wsl(self):
        with patch.object(wsl, "active", lambda: False):
            self.assertEqual(wsl.local_path(r"G:\work\demo"), r"G:\work\demo")
            self.assertEqual(wsl.windows_homes(), [])
            raw = scratch(self)
            index = h.History(raw, cache=raw / "cache")
            self.assertEqual(index.homes, (Path.home(),))

    def test_drive_paths_stay_on_their_drive(self):
        with patch.object(wsl, "active", lambda: True), \
                patch.object(wsl, "drive_mounts", lambda: {"g": Path("/mnt/g")}):
            self.assertEqual(Path(wsl.local_path("G:\\..\\c\\work")), Path("/mnt/g/c/work"))
            self.assertEqual(Path(wsl.local_path("G:\\work\\.\\x\\..\\demo\\")),
                             Path("/mnt/g/work/demo"))
            self.assertEqual(Path(wsl.local_path("G:\\")), Path("/mnt/g"))
            # Drive-relative and unmounted paths are not translated.
            self.assertEqual(wsl.local_path("G:"), "G:")
            self.assertEqual(wsl.local_path("G:work"), "G:work")
            self.assertEqual(wsl.local_path("Z:\\work"), "Z:\\work")

    def test_the_mount_table_is_read_once_for_many_paths(self):
        reads = []

        def read():
            reads.append(1)
            return "G:\\134 /mnt/g drvfs rw 0 0\n"

        with patch.object(wsl, "active", lambda: True), \
                patch.object(wsl, "_read_mounts", read), \
                patch.object(wsl, "_mounts", None):
            for _ in range(100):
                self.assertEqual(Path(wsl.local_path("g:/work")), Path("/mnt/g/work"))
        self.assertEqual(len(reads), 1)

    def test_posix_paths_are_left_alone(self):
        with patch.object(wsl, "active", lambda: True), \
                patch.object(wsl, "drive_mounts", lambda: {"g": Path("/mnt/g")}):
            self.assertEqual(wsl.local_path("/home/alex/repo"), "/home/alex/repo")
            self.assertEqual(Path(wsl.local_path("g:/work/x")), Path("/mnt/g/work/x"))


def test_installed_config_names_the_homes_key_and_loads(tmp_path):
    from vizzer.install import _config_text, detect

    folder = tmp_path / "vizzer"
    folder.mkdir()
    text = _config_text(tmp_path, detect(tmp_path))
    section = text.split("[session_history]\n", 1)[1].split("\n[", 1)[0]
    assert "enabled = false" in section
    assert "homes = []" in section
    assert "runs under WSL, the Windows homes on drive C" in section
    (folder / "vizzer.toml").write_text(text, encoding="utf-8")
    loaded = config.Config.load(tmp_path)
    assert loaded.get("session_history.enabled") is False
    assert loaded.get("session_history.homes") == []


if __name__ == "__main__":
    unittest.main()
