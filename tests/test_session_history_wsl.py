"""Vizzer's session history when the engine runs under WSL on a Windows checkout.

Claude and Codex run on Windows: they keep their transcripts in the Windows home
and record working directories such as ``g:\\work\\demo``. The engine needs Unix
file locks, so it runs under WSL, where the same checkout is ``/mnt/g/work/demo``.

The fixtures build a made-up drive G in a temp folder and stand in for the WSL
drive table, so these tests run on any system. No real transcript is read.
"""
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


class WslHistoryTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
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
        records = [
            {"type": "session_meta", "payload": {"id": name, "cwd": cwd}},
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
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as raw:
                index = h.History(raw, cache=Path(raw) / "cache")
                self.assertEqual(index.homes, (Path.home(),))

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
