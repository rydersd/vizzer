"""Synthetic records only; even the Git and GitHub answers are fixtures."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import threading
import time
from types import SimpleNamespace

import pytest

from vizzer import agent_time, hub_agent_time

ORIGIN = datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp()
COMMIT = "1234567890abcdef1234567890abcdef12345678"


def at(minutes):
    return agent_time.iso(ORIGIN + minutes * 60)


def append(path, *rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("ab") as stream:
        for row in rows:
            stream.write(json.dumps(row).encode() + b"\n")
    return path


class Fixture:
    def __init__(self, tmp):
        self.root = tmp / "project"
        self.root.mkdir()
        (self.root / "vizzer").mkdir()
        self.home = tmp / "home"
        self.registry = tmp / "registry" / "hub.json"
        self.folder = self.registry.parent / "agent-time"
        self.trees = {self.root: "feature"}
        self.reflogs = {}
        self.prs = [self.pr(1, "feature", "one")]
        self.branch_files = {}
        self.now = ORIGIN + 20 * 60
        self.gh_calls = 0
        self.counter = 0

    def pr(self, number, branch, story, opened=0, merged=None, head=COMMIT, closed=None):
        return {"number": number, "headRefName": branch, "headRefOid": head,
                "baseRefName": "main", "createdAt": at(opened),
                "mergedAt": at(merged) if merged is not None else None,
                "closedAt": at(closed) if closed is not None else None,
                "body": f"Spec: `product-spec/stories/{story}.md`\nprivate-pr-prose" if story else "private-pr-prose",
                "mergeCommit": None}

    def git(self, root, *args):
        if args == ("worktree", "list", "--porcelain"):
            return "\n\n".join(f"worktree {path}\nHEAD {COMMIT}\nbranch refs/heads/{branch}" for path, branch in self.trees.items())
        if args[0] == "reflog":
            return self.reflogs.get(root, "")
        if args[0] == "merge-base":
            return "a" * 40 if args[-1] in self.branch_files or args[-1] == COMMIT else None
        if args[0] == "diff":
            return self.branch_files.get(args[3], "")
        if args[0] == "rev-list":
            return COMMIT
        return None

    def gh(self, root, args, deadline):
        assert root == self.root
        assert "commits" not in args[-1].split(",") and "files" not in args[-1].split(",")
        self.gh_calls += 1
        return self.prs

    def event(self, minute, *, branch="feature", cwd=None, model="model-a", content=None, uuid=None, kind="assistant"):
        self.counter += 1
        return {"type": kind, "timestamp": at(minute), "uuid": uuid or f"event-{self.counter}",
                "sessionId": "private-session-identity", "cwd": str(cwd or self.root), "gitBranch": branch,
                "isSidechain": False, "message": {"model": model, "content": content if content is not None else [
                    {"type": "text", "text": "private-conversation-text"}]}}

    def claude(self, filename, *rows):
        return append(self.home / ".claude" / "projects" / "directory" / filename, *rows)

    def codex(self, filename, *rows):
        return append(self.home / ".codex" / "sessions" / "2026" / "01" / "01" / filename, *rows)

    def collect(self, **kwargs):
        return agent_time.collect([self.root], home=self.home, registry=self.registry, run_git=self.git,
                                  gh=self.gh, clock=lambda: self.now, **kwargs)

    def show(self):
        return agent_time.show(self.root, registry=self.registry)

    def story(self, story="one"):
        return self.show()["stories"]["story:" + story]

    def size(self, effort, fingerprint="a" * 64, date="2026-01-01"):
        (self.root / "vizzer" / "story-sizes.json").write_text(json.dumps({"schema": 1, "usage": {}, "failed": {}, "items": {
            "story:one": {"effort": effort, "complexity": 4, "risk": 2, "sha256": fingerprint, "canTell": True,
                          "reason": "private-size-explanation", "open": [], "model": "model-size", "date": date}}}))

    def run(self, minute, *, commit=COMMIT[:8], build=0, test=0, outcome="pass", cause="", project=None):
        append(self.home / ".claude" / "test-run-log.jsonl", {"date": at(minute), "project": project or self.root.name,
            "commit": commit, "build_s": build, "test_s": test, "outcome": outcome, "void_cause": cause,
            "note": "private-test-note"})


def call(tool, command=None, key="call-id", **args):
    if command is not None:
        args["command"] = command
    return [{"type": "tool_use", "name": tool, "id": key, "input": args}]


def returned(key="call-id"):
    return [{"type": "tool_result", "tool_use_id": key, "content": "private-tool-output"}]


REPOSITORY = "https://example.invalid/team/sample.git"


def real_git(root, *args):
    return subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True, text=True).stdout.strip()


def real_repository(root, remote=REPOSITORY):
    real_git(root, "init", "-b", "main")
    real_git(root, "config", "user.name", "Example")
    real_git(root, "config", "user.email", "example@example.invalid")
    (root / "sample.txt").write_text("sample\n")
    real_git(root, "add", "sample.txt")
    real_git(root, "commit", "-m", "initial")
    if remote:
        real_git(root, "remote", "add", "origin", remote)


def real_fixture(tmp_path):
    f = Fixture(tmp_path)
    real_repository(f.root)
    f.git = agent_time.git
    return f


def clone(f, path, remote):
    real_git(f.root, "clone", "--no-local", str(f.root), str(path))
    real_git(path, "remote", "set-url", "origin", remote)
    return path


def deleted_worktree(f, path, branch):
    real_git(f.root, "worktree", "add", "-b", branch, str(path))
    real_git(f.root, "worktree", "remove", str(path))
    real_git(f.root, "branch", "-D", branch)
    return path


def codex_place(f, filename, identity, cwd, branch, repository, start=0, end=10):
    f.codex(filename, {"type": "session_meta", "timestamp": at(start), "payload": {
        "id": identity, "cwd": str(cwd), "git": {"branch": branch, "repository_url": repository}}},
        {"type": "turn_context", "timestamp": at(start), "payload": {"cwd": str(cwd), "model": "model-c"}},
        {"type": "turn_context", "timestamp": at(end), "payload": {"cwd": str(cwd), "model": "model-c"}})


def test_work_in_a_second_clone_and_its_worktrees_counts(tmp_path):
    f = real_fixture(tmp_path)
    second = clone(f, tmp_path / "other checkout", "ssh://git@EXAMPLE.INVALID/Team/Sample/")
    real_git(second, "checkout", "-b", "feature")
    linked = tmp_path / "linked checkout"
    real_git(second, "worktree", "add", "-b", "second", str(linked))
    f.prs.append(f.pr(2, "second", "two"))
    f.claude("clone.jsonl", f.event(0, cwd=second), f.event(10, cwd=second))
    f.claude("tree.jsonl", f.event(0, cwd=linked, branch="second"), f.event(10, cwd=linked, branch="second"))
    outside = tmp_path / "outside"
    outside.mkdir()
    f.claude("command.jsonl", f.event(0, cwd=outside, branch="main"),
             f.event(5, cwd=outside, branch="main", content=call("Bash", f'cd "{linked}" && make')),
             f.event(10, cwd=outside, branch="main", content=returned()))
    calls = []
    def git(root, *args):
        if args == ("remote", "get-url", "origin"):
            calls.append(root)
        return agent_time.git(root, *args)
    f.git = git
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.story("two")["agent_minutes"] == 20
    assert f.show()["not_tied"]["agent_minutes"] == 0
    assert set(calls) <= {f.root.resolve(), second.resolve(), linked.resolve()}
    assert len(calls) == len(set(calls)) == 2


def test_a_clone_of_another_repository_does_not_count(tmp_path):
    f = real_fixture(tmp_path)
    foreign = clone(f, tmp_path / "sample", "git@example.invalid:other/sample.git")
    real_git(foreign, "checkout", "-b", "feature")
    nested = f.root / "nested"
    nested.mkdir()
    real_repository(nested, "https://elsewhere.invalid/team/sample.git")
    f.claude("foreign.jsonl", f.event(0, cwd=foreign), f.event(10, cwd=foreign))
    f.claude("nested.jsonl", f.event(0, cwd=nested), f.event(10, cwd=nested))
    codex_place(f, "foreign-codex.jsonl", "foreign-session", foreign, "feature", REPOSITORY)
    f.collect()
    assert f.story()["agent_minutes"] == 0
    assert f.show()["not_tied"]["agent_minutes"] == 0


def test_codex_work_in_a_deleted_folder_counts_by_repository_and_branch(tmp_path):
    f = real_fixture(tmp_path)
    gone = deleted_worktree(f, tmp_path / "deleted checkout", "feature")
    codex_place(f, "a.jsonl", "session-a", gone, "feature", "git@EXAMPLE.INVALID:Team/Sample.git/")
    codex_place(f, "b.jsonl", "session-b", gone, "feature", "https://example.invalid/other/sample.git")
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.story()["models"] == {"model-c": 10}
    assert f.show()["not_tied"]["agent_minutes"] == 0


def test_claude_work_in_a_deleted_folder_counts_by_its_pull_request_branch(tmp_path):
    f = real_fixture(tmp_path)
    gone = deleted_worktree(f, tmp_path / "deleted checkout", "feature")
    f.claude("a.jsonl", f.event(0, cwd=gone), f.event(10, cwd=gone))
    f.claude("main.jsonl", f.event(0, cwd=tmp_path / "unknown", branch="main"),
             f.event(10, cwd=tmp_path / "unknown", branch="main"))
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 0


def test_a_branch_known_to_two_projects_ties_nothing(tmp_path):
    f = real_fixture(tmp_path)
    other = tmp_path / "another"
    other.mkdir()
    real_repository(other, "https://example.invalid/team/other.git")
    gone = deleted_worktree(f, tmp_path / "deleted checkout", "feature")
    f.claude("a.jsonl", f.event(0, cwd=gone), f.event(10, cwd=gone))
    def gh(root, args, deadline):
        return f.prs if root == f.root.resolve() else [f.pr(2, "feature", "two")]
    agent_time.collect([f.root, other], home=f.home, registry=f.registry, run_git=agent_time.git,
                       gh=gh, clock=lambda: f.now)
    assert f.story()["agent_minutes"] == 0
    report = agent_time.show(other, registry=f.registry)
    assert report["stories"]["story:two"]["agent_minutes"] == 0
    assert report["not_tied"]["agent_minutes"] == f.show()["not_tied"]["agent_minutes"] == 0


@pytest.mark.parametrize("style", ["absolute", "relative", "-C", "&&", ";", "newline", "branch", "home", "nested"])
def test_a_recorded_worktree_add_names_a_deleted_folder(tmp_path, style):
    f = real_fixture(tmp_path)
    gone = tmp_path / "gone checkout" if style != "home" else f.home / "gone checkout"
    if style == "nested":
        gone = f.root / "gone checkout"
    outside = tmp_path / "outside"
    outside.mkdir()
    commands = {
        "absolute": f'git worktree add -b feature "{gone}"',
        "relative": 'git worktree add -B feature "../gone checkout"',
        "-C": f'git -C "{f.root}" worktree add -b feature "../gone checkout"',
        "&&": f'cd "{f.root}" && echo ready && git worktree add -b feature "{gone}"',
        ";": f'cd "{f.root}"; git worktree add -b feature "{gone}"',
        "newline": f'cd "{f.root}"\ngit worktree add -b feature "{gone}"',
        "branch": f'git worktree add "{gone}" feature',
        "home": 'git worktree add -b feature "~/gone checkout"',
        "nested": 'git worktree add -b feature "gone checkout"',
    }
    cwd = outside if style in ("-C", "&&", ";", "newline") else f.root
    f.claude("creator.jsonl", f.event(0, cwd=cwd, branch="main", content=call("Bash", commands[style])))
    f.claude("worker.jsonl", f.event(5, cwd=outside, branch="main", content=call("Bash", f'cd "{gone}" && make')),
             f.event(15, cwd=outside, branch="main", content=returned()))
    f.claude("editor.jsonl", f.event(5, cwd=outside, branch="main"),
             f.event(10, cwd=outside, branch="main", content=call("Edit", file_path=str(gone / "sub" / "file.txt"))),
             f.event(15, cwd=outside, branch="main", content=returned()))
    f.collect()
    assert f.story()["agent_minutes"] == 20
    assert f.story()["peak_agents"] == 2
    assert f.show()["not_tied"]["agent_minutes"] == 0


@pytest.mark.parametrize("word", ["$TREE", "`pwd`", "*", "?", "[ab]", "~someone", "$(pwd)", "{a,b}"])
def test_shell_expansion_in_a_worktree_command_is_ignored(tmp_path, word):
    f = real_fixture(tmp_path)
    gone = tmp_path / word
    other = tmp_path / "gone checkout"
    f.claude("creator.jsonl", f.event(0, branch="main", content=call("Bash", f'git worktree add -b feature "{gone}"')),
             f.event(0, branch="main", content=call("Bash", f'git worktree add -b "{word}" "{other}"', key="other")))
    for filename, cwd in (("worker.jsonl", gone), ("other.jsonl", other)):
        f.claude(filename, f.event(5, cwd=cwd, branch="main"), f.event(15, cwd=cwd, branch="main"))
    f.collect()
    assert f.story()["agent_minutes"] == 0
    assert f.show()["not_tied"]["agent_minutes"] == 0


@pytest.mark.parametrize("live", [False, True])
def test_a_reused_folder_counts_for_the_branch_of_its_time(tmp_path, live):
    f = real_fixture(tmp_path)
    f.prs.append(f.pr(2, "second", "two"))
    gone = tmp_path / "reused checkout"
    if live:
        real_git(f.root, "worktree", "add", "-b", "second", str(gone))
    f.claude("creator.jsonl", f.event(0, branch="main", content=call("Bash", f'git worktree add -b feature "{gone}"')),
             f.event(20, branch="main", content=call("Bash", f'git worktree add -b second "{gone}"')),
             f.event(40, branch="main", content=call("Bash", f'git worktree add -b second "{gone}"')),
             f.event(40, branch="main", content=call("Bash", f'git worktree add -b feature "{gone}"')))
    for filename, start in (("early.jsonl", 5), ("late.jsonl", 25), ("conflict.jsonl", 45)):
        f.claude(filename, f.event(start, cwd=gone, branch="main"), f.event(start + 10, cwd=gone, branch="main"))
    f.collect()
    assert f.story()["agent_minutes"] == f.story("two")["agent_minutes"] == 10
    assert f.show()["not_tied"]["branches"][""]["agent_minutes"] == 10


def test_the_order_of_files_does_not_matter(tmp_path, monkeypatch):
    def records(root, creator_first, later=False):
        root.mkdir()
        f = real_fixture(root)
        gone = root / "gone checkout"
        work = "z-work.jsonl" if creator_first else "a-work.jsonl"
        creator = "a-create.jsonl" if creator_first else "z-create.jsonl"
        f.claude(work, f.event(5, cwd=gone, branch="main"), f.event(15, cwd=gone, branch="main"))
        if later:
            f.collect()
            assert f.story()["agent_minutes"] == 0
        f.claude(creator, f.event(0, branch="main", content=call("Bash", f'git worktree add -b feature "{gone}"')))
        decoded = []
        original = agent_time._record
        def record(line, provider):
            decoded.append(line)
            return original(line, provider)
        with monkeypatch.context() as patch:
            patch.setattr(agent_time, "_record", record)
            f.collect()
        if later:
            assert len(decoded) == 1
        assert f.story()["agent_minutes"] == 10
        return f.show()
    assert records(tmp_path / "first", True) == records(tmp_path / "second", False) == records(tmp_path / "later", False, True)


def test_the_store_holds_no_path_or_address(tmp_path):
    f = real_fixture(tmp_path)
    gone = tmp_path / "private-checkout-path"
    f.collect()
    with agent_time.store(f.folder) as reader:
        reader.execute("SELECT count(*) FROM work").fetchone()
        codex_place(f, "private-session.jsonl", "session-a", gone, "feature", REPOSITORY)
        f.claude("creator.jsonl", f.event(0, branch="main", content=call("Bash", f'git worktree add --detach "{gone}"')))
        unknown = tmp_path / "private-unknown-location"
        f.claude("unknown.jsonl", f.event(0, cwd=unknown, branch="unknown"), f.event(10, cwd=unknown, branch="unknown"))
        f.collect()
        database = f.folder / "work.sqlite3"
        wal = f.folder / "work.sqlite3-wal"
        assert wal.exists()
        for stored in (database, wal):
            data = stored.read_bytes()
            for secret in (str(tmp_path), REPOSITORY, "example.invalid", gone.name, unknown.name, "git worktree add"):
                assert secret.encode() not in data


def test_a_repository_without_an_origin_does_not_identify_another_checkout(tmp_path):
    f = real_fixture(tmp_path)
    real_git(f.root, "remote", "remove", "origin")
    other = clone(f, tmp_path / "other checkout", REPOSITORY)
    real_git(other, "remote", "remove", "origin")
    f.claude("other.jsonl", f.event(0, cwd=other), f.event(10, cwd=other))
    f.collect()
    assert f.story()["agent_minutes"] == f.show()["not_tied"]["agent_minutes"] == 0


def test_detached_worktrees_count_as_untied_and_do_not_claim_earlier_work(tmp_path):
    f = real_fixture(tmp_path)
    commit = real_git(f.root, "rev-parse", "HEAD")
    for index, option in enumerate(("--detach", "")):
        gone = tmp_path / f"checkout-{index}"
        f.claude(f"creator-{index}.jsonl", f.event(10, branch="main",
                 content=call("Bash", f'git worktree add {option} "{gone}" {commit}')))
        f.claude(f"before-{index}.jsonl", f.event(0, cwd=gone, branch="main"), f.event(5, cwd=gone, branch="main"))
        f.claude(f"after-{index}.jsonl", f.event(15, cwd=gone, branch="main"), f.event(25, cwd=gone, branch="main"))
    f.collect()
    assert f.story()["agent_minutes"] == 0
    assert f.show()["not_tied"]["branches"][""]["agent_minutes"] == 20
    assert f.show()["not_tied"]["agent_minutes"] == 20


def test_a_later_codex_session_identifies_earlier_work_in_a_deleted_folder(tmp_path, monkeypatch):
    f = real_fixture(tmp_path)
    gone = deleted_worktree(f, tmp_path / "gone checkout", "feature")
    f.claude("work.jsonl", f.event(5, cwd=gone, branch="main"), f.event(15, cwd=gone, branch="main"))
    f.collect()
    assert f.story()["agent_minutes"] == 0
    codex_place(f, "meta.jsonl", "session-a", gone, "feature", REPOSITORY, start=0, end=0)
    original = agent_time._record
    def record(line, provider):
        assert provider == "codex"
        return original(line, provider)
    monkeypatch.setattr(agent_time, "_record", record)
    f.collect()
    assert f.story()["agent_minutes"] == 10


def test_unknown_work_expires_but_later_identified_work_survives(tmp_path):
    f = real_fixture(tmp_path)
    unknown = tmp_path / "unknown checkout"
    known = tmp_path / "known checkout"
    f.claude("unknown.jsonl", f.event(0, cwd=unknown, branch="unrelated"), f.event(10, cwd=unknown, branch="unrelated"))
    f.claude("known.jsonl", f.event(0, cwd=known, branch="main"), f.event(10, cwd=known, branch="main"))
    f.collect()
    codex_place(f, "meta.jsonl", "session-a", known, "feature", REPOSITORY, start=0, end=0)
    f.collect()
    assert f.story()["agent_minutes"] == 10
    f.now += 91 * 86400
    f.collect()
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM work").fetchone()[0] == 1
        assert db.execute("SELECT count(DISTINCT place) FROM work").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM places WHERE branch='unrelated'").fetchone()[0] == 0
    assert f.story()["agent_minutes"] == 10


def test_relative_worktree_command_can_resume_from_a_private_subdirectory(tmp_path):
    f = real_fixture(tmp_path)
    subdirectory = f.root / "subdirectory"
    subdirectory.mkdir()
    f.codex("creator.jsonl", codex_meta(f), {"type": "turn_context", "timestamp": at(0),
                                             "payload": {"cwd": str(subdirectory), "model": "model-c"}})
    f.collect()
    f.codex("creator.jsonl", codex_event(0, "function_call", name="exec_command", call_id="create",
            arguments=json.dumps({"cmd": 'git worktree add -b feature "../../gone checkout"'})))
    gone = tmp_path / "gone checkout"
    f.claude("worker.jsonl", f.event(5, cwd=gone, branch="main"), f.event(15, cwd=gone, branch="main"))
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 0


def test_two_agents_at_once_count_twice_as_work_and_once_as_time(tmp_path):
    f = Fixture(tmp_path)
    f.claude("main.jsonl", f.event(0), f.event(5), f.event(10))
    f.claude("main/subagents/child.jsonl", f.event(0, model="model-b"), f.event(10, model="model-b"))
    f.collect()
    row = f.story()
    assert row["agent_minutes"] == 20
    assert row["work_minutes"] == 10
    assert row["peak_agents"] == 2
    assert row["models"] == {"model-a": 10, "model-b": 10}
    assert row["first_work"] == at(0)
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM work").fetchone()[0] == 2


def test_a_long_pause_is_waiting_and_a_running_command_is_work(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", "one", merged=70)]
    f.claude("a.jsonl", f.event(0), f.event(30, content=call("Bash", "make")),
             f.event(60, kind="user", content=returned()))
    f.collect()
    row = f.story()
    assert row["agent_minutes"] == row["work_minutes"] == 40
    assert row["waiting_minutes"]["review"] == 30
    assert row["pull_requests"] == [{"number": 1, "opened": at(0), "merged": at(70), "closed": None}]


def test_work_from_another_folder_counts_for_the_story_it_changed(tmp_path):
    f = Fixture(tmp_path)
    other = tmp_path / "outside"
    other.mkdir()
    tree = tmp_path / "linked"
    tree.mkdir()
    f.trees[tree] = "later"
    f.reflogs[tree] = f"HEAD@{{{at(20)}}}\x00checkout: moving from feature to later"
    f.claude("a.jsonl", f.event(0, cwd=other, branch="unrelated"),
             f.event(5, cwd=other, branch="unrelated", content=call("Write", file_path=str(tree / "secret-file.txt"))),
             f.event(10, cwd=other, branch="unrelated", kind="user", content=returned()))
    f.claude("b.jsonl", f.event(0, cwd=other), f.event(10, cwd=other))
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 0
    del f.trees[tree]
    tree.rmdir()
    f.claude("removed.jsonl", f.event(10, cwd=tree, branch="feature"), f.event(15, cwd=tree, branch="feature"))
    f.collect()
    assert f.story()["agent_minutes"] == 15


def test_work_without_a_story_is_shown_and_never_spread(tmp_path):
    f = Fixture(tmp_path)
    f.prs.append(f.pr(2, "multiple", "one"))
    f.prs[-1]["body"] += "\nSpec: product-spec/stories/two.md"
    f.claude("one.jsonl", f.event(0), f.event(10))
    for branch in ("main", "none", "multiple"):
        tree = tmp_path / branch
        tree.mkdir()
        f.trees[tree] = branch
        f.claude(branch + ".jsonl", f.event(0, cwd=tree, branch=branch), f.event(10, cwd=tree, branch=branch))
    f.collect()
    result = f.show()
    assert f.story()["agent_minutes"] == 10
    assert result["not_tied"]["agent_minutes"] == 30
    assert result["not_tied"]["share"] == .75
    assert set(result["not_tied"]["branches"]) == {"main", "none", "multiple"}
    assert "story:two" not in result["stories"]


def test_records_survive_deleted_sessions_and_hold_no_conversation(tmp_path):
    f = Fixture(tmp_path)
    f.size(2)
    path = f.claude("private-session-filename.jsonl", f.event(0),
                    f.event(5, content=call("Write", file_path=str(f.root / "private-tool-filename"))),
                    f.event(6, content=call("Bash", "private-shell-command")),
                    f.event(10, content=returned()))
    f.run(5, build=60, test=120)
    f.collect()
    before = f.show()
    path.unlink()
    f.collect()
    assert f.show() == before
    assert before["stories"]["story:one"]["build_minutes"] == 1
    if os.name != "nt":
        assert f.folder.stat().st_mode & 0o777 == 0o700
    for stored in f.folder.iterdir():
        if os.name != "nt":
            assert stored.stat().st_mode & 0o777 == 0o600
        data = stored.read_bytes()
        for secret in (b"private-session", b"private-conversation", b"private-tool", b"private-shell",
                       b"private-size", b"private-test", b"private-pr", str(tmp_path).encode(), b"event-1", b"call-id"):
            assert secret not in data


def test_the_size_before_work_began_is_kept(tmp_path):
    f = Fixture(tmp_path)
    f.size(2)
    f.claude("a.jsonl", f.event(0), f.event(10))
    f.collect()
    assert f.story()["size_at_start"] == {"size": 3, "effort": 2, "complexity": 4, "risk": 2, "sha256": "a" * 64}
    assert f.story()["size_kept_at"] == at(20)
    f.size(4, "b" * 64)
    f.claude("a.jsonl", f.event(15))
    f.collect()
    assert f.story()["size_at_start"]["effort"] == 2
    assert f.story()["size_at_start"]["sha256"] == "a" * 64
    assert f.story()["agent_minutes"] == 15


def test_historical_size_is_unknown(tmp_path):
    f = Fixture(tmp_path)
    f.size(2)
    f.now = ORIGIN + 25 * 3600
    f.claude("a.jsonl", f.event(0), f.event(10))
    f.collect()
    assert f.story()["size_at_start"] is None


def test_only_appended_lines_are_decoded(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    path = f.claude("a.jsonl", f.event(0), f.event(5))
    size = path.stat().st_size
    f.collect()
    seen, offsets = [], []
    original = agent_time._record
    original_lines = agent_time._lines
    def record(line, provider):
        seen.append(line)
        return original(line, provider)
    def lines(stream, offset, stop, limit):
        offsets.append(offset)
        yield from original_lines(stream, offset, stop, limit)
    monkeypatch.setattr(agent_time, "_record", record)
    monkeypatch.setattr(agent_time, "_lines", lines)
    f.collect()
    assert seen == offsets == []
    f.claude("a.jsonl", f.event(10))
    f.collect()
    assert len(seen) == 1
    assert offsets == [size]
    assert f.story()["agent_minutes"] == 10


def test_replaced_file_replays_without_counting_twice(tmp_path):
    f = Fixture(tmp_path)
    first, second, third = f.event(0), f.event(10), f.event(20)
    path = f.claude("a.jsonl", first, second)
    f.collect()
    replacement = f.claude("replacement", first, second, third)
    os.replace(replacement, path)
    f.collect()
    assert f.story()["agent_minutes"] == 20
    assert f.story()["peak_agents"] == 1
    # A same-inode truncation also replay-protects prior events.
    path.write_bytes((json.dumps(first) + "\n" + json.dumps(second) + "\n").encode())
    f.collect()
    assert f.story()["agent_minutes"] == 20


def test_unfinished_line_waits_and_bad_line_is_skipped(tmp_path):
    f = Fixture(tmp_path)
    path = f.claude("a.jsonl", f.event(0), f.event(5))
    raw = json.dumps(f.event(10)).encode()
    with path.open("ab") as stream:
        stream.write(b"malformed\n" + raw[:20])
    f.collect()
    assert f.story()["agent_minutes"] == 5
    with path.open("ab") as stream:
        stream.write(raw[20:] + b"\n")
    f.collect()
    assert f.story()["agent_minutes"] == 10


def test_repeated_claude_uuids_count_once_across_files(tmp_path):
    f = Fixture(tmp_path)
    first, second = f.event(0), f.event(10)
    f.claude("a.jsonl", first, second)
    f.claude("b.jsonl", first, second, f.event(20))
    f.collect()
    assert f.story()["agent_minutes"] == 20
    assert f.story()["peak_agents"] == 1


def test_only_claude_uuids_have_compact_replay_entries_which_expire(tmp_path):
    f = Fixture(tmp_path)
    first, second, third = f.event(0), f.event(5), f.event(10)
    path = f.claude("a.jsonl", first, second, third)
    f.codex("a.jsonl",
            {"type": "session_meta", "timestamp": at(0), "payload": {"id": "session-a", "cwd": str(f.root), "git": {"branch": "feature"}}},
            {"type": "turn_context", "timestamp": at(10), "payload": {"cwd": str(f.root), "model": "model-c"}})
    f.collect()
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        schema = db.execute("SELECT sql FROM sqlite_master WHERE name='seen'").fetchone()[0]
        assert "WITHOUT ROWID" in schema.upper()
        assert db.execute("SELECT count(*), min(typeof(event)), min(day), max(day) FROM seen").fetchone() == (
            2, "integer", int(f.now // 86400), int(f.now // 86400))
        assert len(db.execute("PRAGMA table_info(seen)").fetchall()) == 2
    before = f.show()
    f.now += 90 * 86400
    f.collect()
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM seen").fetchone()[0] == 2
    f.now += 86400
    f.collect()
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM seen").fetchone()[0] == 0
    assert f.show() == before
    replacement = f.claude("replacement", first, second, third)
    os.replace(replacement, path)
    f.collect()
    assert f.show() == before


def test_replaced_codex_file_merges_replayed_and_overlapping_work(tmp_path):
    f = Fixture(tmp_path)
    meta = {"type": "session_meta", "timestamp": at(0), "payload": {"id": "session-a", "cwd": str(f.root), "git": {"branch": "feature"}}}
    def context(minute, model):
        return {"type": "turn_context", "timestamp": at(minute), "payload": {"cwd": str(f.root), "model": model}}
    path = f.codex("a.jsonl", meta, context(0, "model-a"), context(10, "model-a"))
    f.collect()
    # A replacement can replay old events, change old metadata, and extend the session.
    replacement = f.codex("replacement", meta, context(0, "model-b"), context(5, "model-b"),
                          context(10, "model-b"), context(20, "model-b"))
    os.replace(replacement, path)
    f.collect()
    assert f.story()["agent_minutes"] == f.story()["work_minutes"] == 20
    assert f.story()["models"] == {"model-a": 10, "model-b": 10}
    assert f.story()["peak_agents"] == 1
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM seen").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM work").fetchone()[0] == 2


def test_forked_codex_session_ignores_parent_events(tmp_path):
    f = Fixture(tmp_path)
    def meta(minute, identity):
        return {"type": "session_meta", "timestamp": at(minute), "payload": {"cwd": str(f.root), "id": identity, "git": {"branch": "feature"}}}
    def context(minute):
        return {"type": "turn_context", "timestamp": at(minute), "payload": {"cwd": str(f.root), "model": "model-c"}}
    def event(minute, kind, **payload):
        return {"type": "response_item", "timestamp": at(minute), "payload": {"type": kind, **payload}}
    f.codex("parent.jsonl", meta(0, "parent"), context(0), event(10, "message"))
    f.codex("fork.jsonl", meta(20, "fork"), context(0), event(10, "message"), context(20),
            event(20, "function_call", name="exec_command", call_id="x", arguments=json.dumps({"cmd": "make"})),
            event(40, "function_call_output", call_id="x"))
    f.collect()
    assert f.story()["agent_minutes"] == 30
    assert f.story()["models"] == {"model-c": 30}
    assert f.story()["work_minutes"] == 30


def test_waiting_for_another_agent_is_not_running_command_work(tmp_path):
    f = Fixture(tmp_path)
    for index, content in enumerate((call("Agent"), call("Task"), call("Bash", "codex exec task"),
                                     call("Bash", f"cd {f.root} && claude -p task"))):
        f.claude(f"{index}.jsonl", f.event(0, content=content), f.event(30, content=returned()))
    f.collect()
    assert f.story()["agent_minutes"] == 40
    assert f.story()["work_minutes"] == 10
    assert f.story()["peak_agents"] == 4


def test_branch_name_used_twice_and_later_pr_attributes_earlier_work(tmp_path):
    f = Fixture(tmp_path)
    f.prs = []
    f.claude("a.jsonl", f.event(0), f.event(10))
    f.collect()
    assert f.show()["not_tied"]["agent_minutes"] == 10
    f.prs = [f.pr(1, "feature", "one", opened=5, merged=15)]
    f.claude("b.jsonl", f.event(20), f.event(30))
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 10
    f.prs.append(f.pr(2, "feature", "two", opened=25, merged=35, head="b" * 40))
    f.collect()
    assert f.story("one")["agent_minutes"] == 10
    assert f.story("two")["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 0
    assert f.gh_calls == 3


def test_closed_pull_request_ends_work_and_review_at_closing(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", "one", closed=35)]
    original_gh = f.gh
    def gh(root, args, deadline):
        assert "closedAt" in args[-1].split(",")
        return original_gh(root, args, deadline)
    f.gh = gh
    f.claude("a.jsonl", f.event(0), f.event(30), f.event(40))
    f.collect()
    assert f.story()["agent_minutes"] == 15
    assert f.story()["waiting_minutes"]["review"] == 20
    assert f.story()["pull_requests"] == [{"number": 1, "opened": at(0), "merged": None, "closed": at(35)}]
    assert f.show()["not_tied"]["agent_minutes"] == 5
    f.prs += [f.pr(2, "feature", "two", opened=45, merged=60, head="b" * 40),
              f.pr(3, "other", "one", opened=50, merged=70, head="c" * 40)]
    f.collect()
    assert f.story()["agent_minutes"] == 15
    assert f.story("two")["agent_minutes"] == 5
    assert f.show()["not_tied"]["agent_minutes"] == 0
    assert f.story()["waiting_minutes"]["review"] == 40
    assert f.story()["waiting_minutes"]["unknown"] == 15


def test_waiting_reasons_and_test_totals(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", "one", opened=60, merged=100)]
    f.claude("a.jsonl", *(f.event(i) for i in (0, 30, 60, 90)))
    # Gaps: 10..30, 40..60, 70..90. Questions outrank voids, then review.
    f.run(15, cause="Physical DEVICE disconnected", outcome="void")
    f.run(45, cause="Timed out waiting for the build queue", outcome="void")
    f.run(9, build=60, test=120, outcome="fail")
    monkeypatch.setattr(agent_time.question_answers, "read_answers", lambda *a, **kw: ({"answers": [
        {"questionId": "question:one", "question": {"story_id": "story:one"}, "answeredAt": at(20)}]}, []))
    monkeypatch.setattr(agent_time.question_aging, "raised_at_overrides", lambda *a: {"question:one": at(12)})
    f.collect()
    row = f.story()
    assert row["waiting_minutes"] == {"question": 8, "device": 12, "build queue": 20, "review": 30, "unknown": 0}
    assert row["build_minutes"] == 1 and row["test_minutes"] == 2
    assert row["test_runs"] == 3 and row["failed_runs"] == 1
    assert row["work_minutes"] == 30


@pytest.mark.parametrize("cause,expected", [
    ("No device available", "device"), ("DEVICE: disconnected", "device"),
    ("device_unavailable", "device"),
    ("build_queue_timeout", "build queue"), (" LOCK ", "build queue"),
    ("deviceless setup", "unknown"),
])
def test_free_text_void_reason_labels_the_waiting_gap(tmp_path, cause, expected):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", "one", opened=30, merged=30)]
    f.claude("a.jsonl", f.event(0), f.event(30))
    f.run(15, cause=cause, outcome="void")
    f.collect()
    assert f.story()["waiting_minutes"][expected] == 20


def test_unknown_wait_and_ambiguous_commit(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", "one", opened=30, merged=40),
             f.pr(2, "other", "two", head=COMMIT[:8] + "b" * 32)]
    f.claude("a.jsonl", f.event(0), f.event(30))
    f.run(5, test=120, outcome="fail")
    f.collect()
    assert f.story()["waiting_minutes"]["unknown"] == 20
    assert f.story()["test_runs"] == f.story("two")["test_runs"] == 0


def test_branch_without_pull_request_uses_changed_story_files(tmp_path):
    f = Fixture(tmp_path)
    f.prs = []
    f.branch_files["refs/heads/feature"] = "product-spec/stories/one.md\nsrc/example.py"
    f.claude("a.jsonl", f.event(0), f.event(10))
    f.collect()
    assert f.story()["agent_minutes"] == 10


def test_enabled_false_never_reads_sessions(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    (f.root / "vizzer" / "vizzer.toml").write_text("[agent_time]\nenabled = false\n")
    f.claude("a.jsonl", f.event(0), f.event(10))
    def forbidden(*args, **kwargs):
        raise AssertionError("disabled project read")
    monkeypatch.setattr(agent_time, "_paths", forbidden)
    assert not f.collect()
    assert f.gh_calls == 0 and not f.folder.exists()


def test_hub_thread_survives_an_error_and_stops_promptly(caplog):
    stop = threading.Event()
    completed = threading.Event()
    rounds = []
    def collector(roots, *, stop, throttle, on_config_error):
        rounds.append((roots, throttle))
        if len(rounds) == 1:
            raise ValueError("private-detail")
        completed.set()
        stop.set()
    thread = threading.Thread(target=hub_agent_time.run, args=(stop, lambda: [SimpleNamespace(root=Path("project"))], collector),
                              kwargs={"first_delay": 0, "interval": .001}, daemon=True)
    thread.start()
    try:
        assert completed.wait(2)
        thread.join(1)
        assert not thread.is_alive()
        assert rounds == [([Path("project")], True)] * 2
        assert "collection failed" in caplog.text and "private-detail" not in caplog.text
    finally:
        stop.set()
        thread.join(1)


def test_the_hub_collects_in_a_process_of_its_own(tmp_path, monkeypatch, caplog):
    good, broken = tmp_path / "good", tmp_path / "broken"
    for root in (good, broken):
        (root / "vizzer").mkdir(parents=True)
        (root / "vizzer/vizzer.toml").write_text("")
    (broken / "vizzer/vizzer.toml").write_text("private-config-detail = {")
    home = tmp_path / "home"
    (home / ".vizzer").mkdir(parents=True)
    (home / ".vizzer/hub.json").write_text(json.dumps({"schema": 1, "projects": [
        {"id": root.name, "root": str(root), "name": root.name} for root in (good, broken)]}))
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv("VIZZER_HOME", raising=False)
    monkeypatch.setattr(agent_time, "collect", lambda *a, **kw: pytest.fail("collected inside the hub"))
    stop = threading.Event()
    def one_round(roots, **kwargs):
        try:
            hub_agent_time.collect_apart(roots, **kwargs)
        finally:
            stop.set()
    hub_agent_time.run(stop, lambda: [], collector=one_round, first_delay=0)
    assert (home / ".vizzer/agent-time/work.sqlite3").is_file()
    assert "skipping project broken" in caplog.text and "collection failed" not in caplog.text
    assert "private-config-detail" not in caplog.text


def test_stopping_the_hub_stops_the_collector(tmp_path, monkeypatch):
    slow = tmp_path / "python"
    slow.write_text("#!/bin/sh\necho $$ > '%s'\nsleep 60\n" % (tmp_path / "pid"))
    slow.chmod(0o755)
    monkeypatch.setattr(hub_agent_time.sys, "executable", str(slow))
    stop = threading.Event()
    thread = threading.Thread(target=hub_agent_time.run, args=(stop, lambda: []), kwargs={"first_delay": 0}, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not ((tmp_path / "pid").exists() and (tmp_path / "pid").read_text().strip()) and time.monotonic() < deadline:
        time.sleep(.01)
    pid = int((tmp_path / "pid").read_text())
    stop.set()
    thread.join(10)
    assert not thread.is_alive()
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)


def test_newer_schema_is_refused_without_changing_store(tmp_path):
    f = Fixture(tmp_path)
    f.folder.mkdir(parents=True)
    path = f.folder / "work.sqlite3"
    with sqlite3.connect(path) as db:
        db.execute("PRAGMA user_version = 999")
    before = path.read_bytes()
    with pytest.raises(ValueError, match="schema"):
        f.collect()
    assert path.read_bytes() == before


def test_negative_clock_jumps_do_not_add_work(tmp_path):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(10), f.event(5), f.event(15))
    f.collect()
    assert f.story()["agent_minutes"] == 15


def test_codex_patch_changes_another_worktree_and_delegate_wait_is_capped(tmp_path):
    f = Fixture(tmp_path)
    outside = tmp_path / "outside"
    outside.mkdir()
    tree = tmp_path / "tree"
    tree.mkdir()
    f.trees[tree] = "feature"
    f.codex("a.jsonl",
            {"type": "session_meta", "timestamp": at(0), "payload": {"cwd": str(outside), "id": "private-session"}},
            {"type": "turn_context", "timestamp": at(0), "payload": {"cwd": str(outside), "model": "model-c"}},
            {"type": "response_item", "timestamp": at(5), "payload": {"type": "custom_tool_call", "name": "apply_patch",
                "input": f"*** Begin Patch\n*** Update File: {tree / 'private-name'}\n*** End Patch", "call_id": "patch"}},
            {"type": "response_item", "timestamp": at(10), "payload": {"type": "custom_tool_call_output", "call_id": "patch"}},
            {"type": "response_item", "timestamp": at(10), "payload": {"type": "function_call", "name": "exec_command",
                "arguments": json.dumps({"cmd": "codex exec task"}), "call_id": "delegate"}},
            {"type": "response_item", "timestamp": at(40), "payload": {"type": "function_call_output", "call_id": "delegate"}})
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.story()["models"] == {"model-c": 10}
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT sum(end-start) FROM work").fetchone()[0] == 1200


def test_oversized_complete_line_is_skipped_without_losing_next_record(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    monkeypatch.setattr(agent_time, "MAX_LINE", 1024)
    path = f.claude("a.jsonl", f.event(0))
    with path.open("ab") as stream:
        stream.write(b'{"timestamp":"' + b'x' * 5000 + b'"}\n')
    f.claude("a.jsonl", f.event(10))
    f.collect()
    assert f.story()["agent_minutes"] == 10


def test_offline_collection_keeps_previous_pull_requests(tmp_path):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5))
    f.collect()
    def offline(*args):
        raise agent_time.checks.GithubProblem("offline")
    f.gh = offline
    f.claude("a.jsonl", f.event(10))
    f.collect()
    assert f.story()["agent_minutes"] == 10
    assert f.story()["pull_requests"][0]["number"] == 1


def test_pull_request_files_fallback_uses_local_git(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", None)]
    f.branch_files[COMMIT] = "product-spec/stories/one.md\nsrc/example.py"
    f.claude("a.jsonl", f.event(0), f.event(5))
    f.collect()
    assert f.story()["agent_minutes"] == 5


def test_second_collector_leaves_quietly(tmp_path):
    f = Fixture(tmp_path)
    f.folder.mkdir(parents=True)
    with agent_time.exclusive_file_lock(f.folder / "collect.lock"):
        assert f.collect() is False
    assert f.gh_calls == 0
    assert not (f.folder / "work.sqlite3").exists()


def test_selecting_one_project_does_not_advance_another_projects_cursor(tmp_path):
    f = Fixture(tmp_path)
    other = tmp_path / "other"
    other.mkdir()
    f.claude("a.jsonl", f.event(0, cwd=other), f.event(10, cwd=other))
    f.collect()
    # Selecting another root resolves the earlier work in the shared store.
    def other_git(root, *args):
        if args == ("worktree", "list", "--porcelain"):
            return f"worktree {other}\nHEAD {COMMIT}\nbranch refs/heads/feature"
        return None
    agent_time.collect([other], home=f.home, registry=f.registry, run_git=other_git,
                       gh=lambda *args: [f.pr(2, "feature", "two")], clock=lambda: f.now)
    assert agent_time.show(other, registry=f.registry)["stories"]["story:two"]["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 0


def test_cli_collect_and_show_use_the_registered_root(tmp_path, monkeypatch, capsys):
    from vizzer import cli
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(10))
    registered = [SimpleNamespace(root=f.root)]
    monkeypatch.setattr(agent_time.hub_registry, "load", lambda: registered)
    original_show = agent_time.show
    monkeypatch.setattr(agent_time, "show", lambda root: original_show(root, registry=f.registry))
    original_collect = agent_time.collect
    def collect(roots, **kwargs):
        assert roots == [f.root]
        return original_collect(roots, home=f.home, registry=f.registry, run_git=f.git, gh=f.gh, clock=lambda: f.now, **kwargs)
    monkeypatch.setattr(agent_time, "collect", collect)
    assert cli.main(["agent-time", "collect", "--all"]) == 0
    assert cli.main(["agent-time", "show", "--root", str(f.root), "--json"]) == 0
    report = json.loads(capsys.readouterr().out)
    assert report["stories"]["story:one"]["agent_minutes"] == 10


def test_hub_stop_interrupts_initial_delay():
    stop = threading.Event()
    calls = []
    thread = threading.Thread(target=hub_agent_time.run, args=(stop, lambda: [], lambda *a, **kw: calls.append(a)), daemon=True)
    thread.start()
    stop.set()
    thread.join(1)
    assert not thread.is_alive()
    assert calls == []


def test_test_log_can_be_configured_and_uses_only_matching_project(tmp_path):
    f = Fixture(tmp_path)
    (f.root / "vizzer" / "vizzer.toml").write_text('[agent_time]\ntest_log = "runs.jsonl"\n')
    append(f.root / "runs.jsonl",
           {"date": at(5), "project": f.root.name, "commit": COMMIT[:7], "build_s": 30, "test_s": 90, "outcome": "pass"},
           {"date": at(10), "project": "another-project", "commit": "b" * 40, "build_s": 120, "test_s": 120, "outcome": "fail"},
           {"date": at(15), "project": "another-project", "commit": COMMIT, "build_s": 60, "test_s": 120, "outcome": "fail"})
    f.run(5, build=600, test=600)
    f.claude("a.jsonl", f.event(0), f.event(10))
    f.collect()
    row = f.story()
    assert (row["build_minutes"], row["test_minutes"], row["test_runs"], row["failed_runs"]) == (1.5, 3.5, 2, 1)
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM runs").fetchone()[0] == 2


@pytest.mark.parametrize("remote", [
    "git@example.com:org/Sample.git", "https://example.com/org/Sample.git",
    "git@example.com:Sample.git",
])
def test_run_aliases_and_pr_commits_match_without_git_for_unrelated_lines(tmp_path, remote):
    f = Fixture(tmp_path)
    renamed = tmp_path / "sample-serve-current"
    f.root.rename(renamed)
    f.root, f.trees = renamed, {renamed: "feature"}
    (f.root / "vizzer" / "vizzer.toml").write_text('[project]\nname = "Sample Long Title"\n')
    f.registry.parent.mkdir()
    f.registry.write_text(json.dumps({"schema": 1, "projects": [
        {"id": "sample", "name": "Sample Hub", "root": str(f.root)}]}))
    original_git = f.git
    looked_up = []
    def git(root, *args):
        if args == ("remote", "get-url", "origin"):
            return remote
        if args[0] == "rev-parse" and args[1].startswith("--disambiguate="):
            looked_up.append(args[1].split("=", 1)[1])
        return original_git(root, *args)
    f.git = git
    # Aliases must match even commits not yet attached to a PR.
    for minute, alias in enumerate(("SAMPLE-SERVE-CURRENT", "sample long title", "SAMPLE HUB", "sAmPlE", str(f.root))):
        f.run(minute, project=alias, commit="b" * 40)
    f.run(5, project="renamed elsewhere", commit=COMMIT[:8], test=60)
    for minute in range(6, 106):
        f.run(minute, project="unrelated", commit=f"{minute:040x}")
    f.collect()
    assert f.story()["test_runs"] == 1
    assert f.story()["test_minutes"] == 1
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM runs").fetchone()[0] == 6
    assert set(looked_up) <= {"b" * 40, COMMIT[:8]}
    assert len(looked_up) <= 2


def test_runs_skipped_before_pr_discovery_are_recovered_once(tmp_path):
    f = Fixture(tmp_path)
    f.prs = []
    f.run(5, project="another label", commit=COMMIT, test=60)
    f.run(10, commit=COMMIT, test=60)
    f.collect()
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM runs").fetchone()[0] == 1
    f.prs = [f.pr(1, "feature", "one")]
    f.collect()
    assert f.story()["test_runs"] == 2
    f.collect()
    assert f.story()["test_runs"] == 2


def test_bad_project_config_is_skipped_and_reported_by_command_and_hub(tmp_path, monkeypatch, capsys, caplog):
    f = Fixture(tmp_path)
    broken = tmp_path / "broken"
    (broken / "vizzer").mkdir(parents=True)
    (broken / "vizzer" / "vizzer.toml").write_text("unsupported = private-config-detail\n")
    registered = [SimpleNamespace(root=broken, name="Broken Project"), SimpleNamespace(root=f.root, name="Good Project")]
    f.registry.parent.mkdir()
    f.registry.write_text(json.dumps({"schema": 1, "projects": [
        {"id": str(i), "root": str(project.root), "name": project.name} for i, project in enumerate(registered)]}))
    f.claude("a.jsonl", f.event(0), f.event(10))
    original_collect = agent_time.collect
    def collect(roots, **kwargs):
        return original_collect(roots, home=f.home, registry=f.registry, run_git=f.git, gh=f.gh,
                                clock=lambda: f.now, **kwargs)
    monkeypatch.setattr(agent_time, "collect", collect)
    monkeypatch.setattr(agent_time.hub_registry, "load", lambda: registered)
    assert agent_time.command(SimpleNamespace(root=None, all=True, agent_time_action="collect")) == 0
    output = capsys.readouterr().out
    assert "Broken Project" in output and "unsupported value" in output
    assert f.story()["agent_minutes"] == 10
    f.claude("a.jsonl", f.event(15))
    stop = threading.Event()
    def one_round(roots, **kwargs):
        try:
            collect(roots, **kwargs)
        finally:
            stop.set()
    hub_agent_time.run(stop, lambda: registered, collector=one_round, first_delay=0)
    assert f.story()["agent_minutes"] == 15
    assert "Broken Project" in caplog.text
    assert "private-config-detail" not in caplog.text and str(broken) not in caplog.text


def test_merged_single_commit_prs_are_cached_and_committed_in_batches(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(i, "feature", "one", merged=10, head=f"{i:040x}") for i in range(1, 53)]
    for row in f.prs:
        row["mergeCommit"] = {"oid": row["headRefOid"]}
    stop = threading.Event()
    original_git = f.git
    worked = []
    def git(root, *args):
        if args[0] == "rev-parse" and args[1].endswith("^1"):
            worked.append(args[1][:-2])
            if len(worked) == 51:
                with sqlite3.connect(f.folder / "work.sqlite3") as reader:
                    assert reader.execute("SELECT count(*) FROM prs").fetchone()[0] == 50
                stop.set()
            return "a" * 40
        return original_git(root, *args)
    f.git = git
    assert not f.collect(stop=stop)
    assert len(worked) == 51
    with sqlite3.connect(f.folder / "work.sqlite3") as reader:
        assert reader.execute("SELECT count(*) FROM prs").fetchone()[0] == 51
    stop.clear()
    assert f.collect(stop=stop)
    assert worked == [row["headRefOid"] for row in f.prs]
    assert f.collect()
    assert len(worked) == 52


def test_merged_pr_with_unavailable_git_data_is_retried_until_complete(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", None, merged=10)]
    f.prs[0]["mergeCommit"] = {"oid": COMMIT}
    original_git = f.git
    attempts = []
    def git(root, *args):
        if args == ("rev-parse", COMMIT + "^1"):
            attempts.append(1)
            return "a" * 40 if len(attempts) > 1 else None
        return original_git(root, *args)
    f.git = git
    f.branch_files[COMMIT] = "product-spec/stories/one.md"
    f.collect()
    f.collect()
    assert f.story()["pull_requests"][0]["number"] == 1
    f.collect()
    assert len(attempts) == 2


def test_reflog_checkout_splits_a_running_interval(tmp_path):
    f = Fixture(tmp_path)
    f.trees[f.root] = "second"
    f.reflogs[f.root] = f"HEAD@{{{at(10)}}}\x00checkout: moving from feature to second"
    f.prs.append(f.pr(2, "second", "two"))
    f.claude("a.jsonl", f.event(0, content=call("Bash", "make")),
             f.event(20, branch="second", content=returned()))
    f.collect()
    assert f.story("one")["agent_minutes"] == 10
    assert f.story("two")["agent_minutes"] == 10


def test_unfinished_command_does_not_extend_past_last_event(tmp_path):
    f = Fixture(tmp_path)
    f.now = ORIGIN + 24 * 3600
    f.claude("a.jsonl", f.event(0), f.event(5, content=call("Bash", "make")))
    f.collect()
    assert f.story()["agent_minutes"] == 5
    f.now += 3600
    f.collect()
    assert f.story()["agent_minutes"] == 5


def codex_meta(f, identity="session-a"):
    return {"type": "session_meta", "timestamp": at(0),
            "payload": {"id": identity, "cwd": str(f.root), "git": {"branch": "feature"}}}


def codex_event(minute, kind, **payload):
    return {"type": "response_item", "timestamp": at(minute), "payload": {"type": kind, **payload}}


def test_only_matching_results_extend_a_gap_and_person_clears_old_calls(tmp_path):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0, content=call("Bash", "make", key="old")),
             f.event(1440), f.event(1500, kind="user", content=returned("other")),
             f.event(1560, kind="user", content="continue"),
             f.event(1620, kind="user", content=returned("old")),
             f.event(1620, content=call("Bash", "make", key="new")),
             f.event(1800, kind="user", content=returned("new")))
    f.collect()
    assert f.story()["agent_minutes"] == 4 * 10 + 120


@pytest.mark.parametrize("tool", ["request_user_input", "wait", "wait_agent", "await_agent", "spawn_agent"])
def test_codex_question_and_wait_results_do_not_extend_gaps(tmp_path, tool):
    f = Fixture(tmp_path)
    f.codex("a.jsonl", codex_meta(f),
            codex_event(0, "function_call", name=tool, call_id="wait", arguments="{}"),
            codex_event(60, "function_call_output", call_id="wait"))
    f.collect()
    assert f.story()["agent_minutes"] == 10


@pytest.mark.parametrize("person", [
    {"type": "event_msg", "payload": {"type": "user_message"}},
    {"type": "response_item", "payload": {"type": "message", "role": "user"}},
])
def test_codex_person_clears_older_calls(tmp_path, person):
    f = Fixture(tmp_path)
    f.codex("a.jsonl", codex_meta(f),
            codex_event(0, "function_call", name="exec_command", call_id="old", arguments='{"cmd":"make"}'),
            {**person, "timestamp": at(60)},
            codex_event(120, "function_call_output", call_id="old"))
    f.collect()
    assert f.story()["agent_minutes"] == 20


def test_overlapping_prs_are_ambiguous_then_closed_branch_uses_its_files(tmp_path):
    f = Fixture(tmp_path)
    f.prs = [f.pr(1, "feature", "one", merged=20),
             f.pr(2, "feature", "two", opened=10, closed=30, head="b" * 40)]
    f.branch_files["refs/heads/feature"] = "product-spec/stories/three.md"
    f.claude("a.jsonl", *(f.event(i) for i in (0, 10, 20, 30, 40)))
    f.collect()
    assert f.story("one")["agent_minutes"] == 10
    assert f.story("two")["agent_minutes"] == 10
    assert f.story("three")["agent_minutes"] == 10
    assert f.show()["not_tied"]["agent_minutes"] == 10
    # A stale branch mapping must not claim work after the last PR when the
    # branch no longer exists.
    del f.branch_files["refs/heads/feature"]
    f.trees[f.root] = "main"
    f.collect()
    assert "story:three" not in f.show()["stories"]
    assert f.show()["not_tied"]["agent_minutes"] == 20


def test_reflog_uses_record_before_history_and_git_order_at_equal_times(tmp_path):
    f = Fixture(tmp_path)
    f.trees[f.root] = "z"
    f.reflogs[f.root] = "\n".join([
        f"HEAD@{{{at(10)}}}\x00checkout: moving from a to z",
        f"HEAD@{{{at(10)}}}\x00checkout: moving from y to a",
    ])
    f.prs = [f.pr(i, branch, branch) for i, branch in enumerate(("recorded", "z", "y", "a"), 1)]
    f.claude("a.jsonl", f.event(0, branch="recorded", content=call("Bash", "make")),
             f.event(20, branch="z", kind="user", content=returned()))
    f.collect()
    assert f.story("recorded")["agent_minutes"] == 10
    assert f.story("z")["agent_minutes"] == 10
    assert f.story("y")["agent_minutes"] == f.story("a")["agent_minutes"] == 0


@pytest.mark.parametrize("provider,style", [
    ("codex", "workdir"), ("codex", "&&"), ("claude", "&&"),
    ("claude", ";"), ("codex", "\n"),
])
def test_command_location_is_used_until_its_result_even_across_collection(tmp_path, provider, style):
    f = Fixture(tmp_path)
    tree = tmp_path / "linked checkout"
    tree.mkdir()
    f.trees[tree] = "second"
    f.prs.append(f.pr(2, "second", "two"))
    command = f'cd "{tree}"{style}make' if style != "workdir" else "make"
    if provider == "claude":
        f.claude("a.jsonl", f.event(0), f.event(5, content=call("Bash", command)))
    else:
        args = {"cmd": command}
        if style == "workdir":
            args["workdir"] = str(tree)
        f.codex("a.jsonl", codex_meta(f), codex_event(
            5, "function_call", name="exec_command", call_id="call-id", arguments=json.dumps(args)))
    f.collect()
    assert f.story("two")["agent_minutes"] == 5
    if provider == "claude":
        f.claude("a.jsonl", f.event(35, kind="user", content=returned()), f.event(40))
    else:
        f.codex("a.jsonl", codex_event(35, "function_call_output", call_id="call-id"),
                codex_event(40, "message", role="assistant"))
    f.collect()
    assert f.story("two")["agent_minutes"] == 40
    assert f.story("one")["agent_minutes"] == 0
    for stored in f.folder.iterdir():
        assert str(tree).encode() not in stored.read_bytes()


@pytest.mark.parametrize("command", ["cd ~/linked && make", "cd /$TREE && make", "echo cd /linked; make"])
def test_command_cwd_requires_literal_leading_absolute_cd(command):
    assert agent_time._command_dir(command) is None


def test_edit_path_wins_over_command_location(tmp_path):
    f = Fixture(tmp_path)
    tree = tmp_path / "linked"
    tree.mkdir()
    f.trees[tree] = "second"
    f.prs.append(f.pr(2, "second", "two"))
    f.claude("a.jsonl", f.event(0),
             f.event(5, content=call("Bash", f"cd '{tree}' && make") +
                     call("Edit", key="edit", file_path=str(f.root / "file.txt"))),
             f.event(15, kind="user", content=returned()))
    f.collect()
    assert f.story("one")["agent_minutes"] == 5
    assert f.story("two")["agent_minutes"] == 10


def test_codex_session_id_and_offset_survive_file_rename(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    source = f.codex("a.jsonl", codex_meta(f), codex_event(10, "message"))
    f.collect()
    size = source.stat().st_size
    moved = source.with_name("moved.jsonl")
    source.rename(moved)
    append(moved, codex_event(20, "message"))
    offsets = []
    original = agent_time._lines

    def lines(stream, offset, stop, *args):
        offsets.append(offset)
        yield from original(stream, offset, stop, *args)

    monkeypatch.setattr(agent_time, "_lines", lines)
    f.collect()
    assert offsets == [size]
    assert f.story()["agent_minutes"] == f.story()["work_minutes"] == 20
    assert f.story()["peak_agents"] == 1
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        salt = db.execute("SELECT salt FROM secret").fetchone()[0]
        agent = agent_time._digest(salt, "codex:session-a")
        assert db.execute("SELECT agent FROM work").fetchall() == [(agent,)]
        assert db.execute("SELECT file,offset FROM cursors").fetchall() == [(agent, moved.stat().st_size)]


def test_pr_limit_retries_once_and_shrinks_after_complete_round(tmp_path):
    f = Fixture(tmp_path)
    limits = []
    failures = iter(["GitHub answer unreadable", "GitHub timed out", "GitHub timed out",
                     None, "GitHub answer unreadable", None, None])

    def gh(root, args, deadline):
        limits.append(int(args[args.index("--limit") + 1]))
        failure = next(failures)
        if failure:
            raise agent_time.checks.GithubProblem(failure)
        return []

    f.gh = gh
    for _ in range(4):
        f.collect()
    assert limits == [1000, 250, 1000, 250, 200, 50, 200]


def test_size_dated_after_start_day_is_unknown_even_within_24_hours(tmp_path):
    f = Fixture(tmp_path)
    f.size(2, date="2026-01-02")
    f.now = ORIGIN + 1450 * 60
    f.claude("a.jsonl", f.event(1435), f.event(1445))
    f.collect()
    assert f.story()["size_at_start"] is None


def test_session_read_stops_at_open_size_when_records_are_appended(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    path = f.claude("a.jsonl", f.event(0), f.event(5))
    size = path.stat().st_size
    original = agent_time._record

    def record(line, provider):
        if path.stat().st_size == size:
            append(path, f.event(10))
        return original(line, provider)

    monkeypatch.setattr(agent_time, "_record", record)
    f.collect()
    assert f.story()["agent_minutes"] == 5
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT size,offset FROM cursors").fetchone() == (size, size)
    f.collect()
    assert f.story()["agent_minutes"] == 10


def test_long_read_commits_work_and_position_before_the_next_batch(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    path = f.claude("a.jsonl", f.event(0), f.event(5))
    size = path.stat().st_size
    monkeypatch.setattr(agent_time, "READ_BATCH", size, raising=False)
    append(path, f.event(10), f.event(15))
    original = agent_time._event
    checked = []

    def event(db, project, agent, provider, row, state, day):
        if row["timestamp"] == at(10):
            # Open a second, read-only connection during the collection.
            assert f.story()["agent_minutes"] == 5
            with agent_time.store(f.folder) as reader:
                assert reader.execute("SELECT offset FROM cursors").fetchone()[0] == size
                assert reader.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
            checked.append(True)
        original(db, project, agent, provider, row, state, day)

    monkeypatch.setattr(agent_time, "_event", event)
    f.collect()
    assert checked == [True]
    assert f.story()["agent_minutes"] == 15


def test_readonly_show_can_hold_snapshot_while_writer_commits(tmp_path):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5))
    f.collect()
    with agent_time.store(f.folder, write=True) as writer, agent_time.store(f.folder) as reader:
        writer.execute("PRAGMA busy_timeout=1")
        assert reader.execute("SELECT max(end) FROM work").fetchone()[0] == ORIGIN + 5 * 60
        writer.execute("UPDATE work SET end=?", (ORIGIN + 10 * 60,))
        assert f.story()["agent_minutes"] == 5
        writer.commit()
        assert reader.execute("SELECT max(end) FROM work").fetchone()[0] == ORIGIN + 5 * 60
        assert f.story()["agent_minutes"] == 10


def test_work_lookups_use_project_agent_end_index_and_touching_ranges(tmp_path):
    f = Fixture(tmp_path)
    f.collect()
    with agent_time.store(f.folder, write=True) as db:
        queries = []
        db.set_trace_callback(queries.append)
        agent_time._add_work(db, "agent", 1, 1, "branch", "", "model", 0, 10)
        agent_time._add_work(db, "agent", 1, 1, "branch", "", "model", 20, 30)
        agent_time._add_work(db, "agent", 1, 1, "branch", "", "model", 8, 15)
        db.set_trace_callback(None)
        assert [tuple(row) for row in db.execute("SELECT start,end FROM work ORDER BY start")] == [(0, 15), (20, 30)]
        indexes = [row[1] for row in db.execute("PRAGMA index_list(work)")]
        matching = {index for index in indexes if [row[2] for row in db.execute(
            f"PRAGMA index_info({index})")] == ["agent", "end"]}
        assert matching
        for query in queries:
            if query.startswith(("SELECT", "DELETE")):
                plan = " ".join(row[3] for row in db.execute("EXPLAIN QUERY PLAN " + query))
                assert any(index in plan for index in matching)
                assert "end>" in plan


def test_tree_store_keeps_only_hashes_and_no_folder_names(tmp_path):
    f = Fixture(tmp_path)
    tree = tmp_path / "synthetic-checkout-name"
    tree.mkdir()
    f.trees[tree] = "feature"
    f.collect()
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert [row[1] for row in db.execute("PRAGMA table_info(trees)")] == ["project", "tree"]
        assert db.execute("SELECT count(*) FROM trees").fetchone()[0] == 2
    for stored in f.folder.iterdir():
        assert tree.name.encode() not in stored.read_bytes()


def test_later_discovery_of_earlier_work_invalidates_size_from_next_day(tmp_path):
    f = Fixture(tmp_path)
    f.size(2, date="2026-01-02")
    f.now = ORIGIN + 1450 * 60
    f.claude("a.jsonl", f.event(1440), f.event(1445))
    f.collect()
    assert f.story()["size_at_start"]["effort"] == 2
    f.claude("b.jsonl", f.event(1435), f.event(1440))
    f.collect()
    assert f.story()["size_at_start"] is None


def test_throttled_reader_yields_only_after_committing(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5))
    original = agent_time.store
    writer = []
    waits = []
    ticks = iter(range(100))

    from contextlib import contextmanager

    @contextmanager
    def store(folder, *, write=False):
        with original(folder, write=write) as db:
            if write:
                writer.append(db)
            yield db

    class Stop(threading.Event):
        def wait(self, timeout=None):
            waits.append(timeout)
            assert not writer[0].in_transaction
            return self.is_set()

    monkeypatch.setattr(agent_time, "store", store)
    monkeypatch.setattr(agent_time.time, "thread_time", lambda: next(ticks))
    f.collect(throttle=True, stop=Stop())
    assert waits and f.story()["agent_minutes"] == 5


def test_run_log_read_also_stops_at_open_size_and_checkpoints(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    f.run(5, test=60)
    path = f.home / ".claude" / "test-run-log.jsonl"
    first_size = path.stat().st_size
    f.run(10, test=120, commit=COMMIT)
    open_size = path.stat().st_size
    monkeypatch.setattr(agent_time, "READ_BATCH", first_size, raising=False)
    original = f.git
    resolved = []

    def git(root, *args):
        if args[0] == "rev-parse" and args[1].startswith("--disambiguate="):
            if not resolved:
                f.run(15, test=180)
            else:
                assert f.story()["test_runs"] == 1
                with agent_time.store(f.folder) as reader:
                    assert reader.execute("SELECT offset FROM run_cursors").fetchone()[0] == first_size
            resolved.append(args[1])
        return original(root, *args)

    f.git = git
    f.collect()
    assert len(resolved) == 2 and f.story()["test_runs"] == 2
    with agent_time.store(f.folder) as reader:
        assert tuple(reader.execute("SELECT size,offset FROM run_cursors").fetchone()) == (open_size, open_size)
    f.git = original
    f.collect()
    assert f.story()["test_runs"] == 3


def _linked_fixture(tmp_path):
    f = Fixture(tmp_path)
    tree = tmp_path / "linked"
    tree.mkdir()
    f.trees[tree] = "second"
    f.prs.append(f.pr(2, "second", "two"))
    return f, tree


def _command_records(f, provider, minute, command, key):
    if provider == "claude":
        return (f.event(minute, content=call("Bash", command, key=key)),
                f.event(minute + 5, kind="user", content=returned(key)), f.event(minute + 10))
    return (codex_event(minute, "function_call", name="exec_command", call_id=key,
                        arguments=json.dumps({"cmd": command})),
            codex_event(minute + 5, "function_call_output", call_id=key),
            codex_event(minute + 10, "message", role="assistant"))


@pytest.mark.parametrize("provider", ["claude", "codex"])
def test_thinking_between_commands_counts_where_the_commands_ran(tmp_path, provider):
    f, tree = _linked_fixture(tmp_path)
    write = getattr(f, provider)
    write("a.jsonl", f.event(0) if provider == "claude" else codex_meta(f),
          *_command_records(f, provider, 5, f'cd "{tree}" && make', "first"))
    f.collect()
    write("a.jsonl", *_command_records(f, provider, 20, f'cd "{tree}" && make', "second"))
    f.collect()
    assert f.story("two")["agent_minutes"] == 30
    assert f.story("one")["agent_minutes"] == 0


@pytest.mark.parametrize("provider", ["claude", "codex"])
def test_a_command_without_a_folder_returns_to_the_sessions_own(tmp_path, provider):
    f, tree = _linked_fixture(tmp_path)
    write = getattr(f, provider)
    write("a.jsonl", f.event(0) if provider == "claude" else codex_meta(f),
          *_command_records(f, provider, 5, f'cd "{tree}" && make', "first"),
          *_command_records(f, provider, 20, "make", "second"))
    f.collect()
    assert f.story("two")["agent_minutes"] == 15
    assert f.story("one")["agent_minutes"] == 15


@pytest.mark.parametrize("provider,reason", [
    ("claude", "end_turn"), ("claude", "stop_sequence"),
    ("codex", "task_complete"), ("codex", "turn_aborted"),
])
def test_waiting_after_a_finished_turn_is_not_work(tmp_path, provider, reason):
    f = Fixture(tmp_path)
    if provider == "claude":
        first, second = f.event(0), f.event(5)
        first["message"]["stop_reason"] = second["message"]["stop_reason"] = reason
        f.claude("a.jsonl", first, second)
    else:
        f.codex("a.jsonl", codex_meta(f), codex_event(5, "message", role="assistant"),
                {"type": "event_msg", "timestamp": at(5), "payload": {"type": reason}})
    f.collect()
    assert f.story()["agent_minutes"] == 5
    if provider == "claude":
        f.claude("a.jsonl", f.event(15, kind="user"), f.event(20))
    else:
        f.codex("a.jsonl", {"type": "event_msg", "timestamp": at(15), "payload": {"type": "user_message"}},
                codex_event(20, "message", role="assistant"))
    f.collect()
    assert f.story()["agent_minutes"] == 10


def _another_project(f, tmp_path):
    directory = tmp_path / "another"
    directory.mkdir()
    other = Fixture(directory)
    other.home, other.registry, other.folder = f.home, f.registry, f.folder
    return other


def _collect_both(f, other):
    def git(root, *args):
        return (f if root == f.root else other).git(root, *args)

    def gh(root, *args):
        return (f if root == f.root else other).gh(root, *args)

    return agent_time.collect([f.root, other.root], home=f.home, registry=f.registry,
                              run_git=git, gh=gh, clock=lambda: f.now)


def test_a_session_file_has_one_cursor_for_all_projects(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    other = _another_project(f, tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5), f.event(10, cwd=other.root))
    original = agent_time._event
    calls = []

    def event(*args):
        calls.append(args[4]["timestamp"])
        return original(*args)

    monkeypatch.setattr(agent_time, "_event", event)
    assert _collect_both(f, other)
    assert calls == [at(0), at(5), at(10)]
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM cursors").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM seen").fetchone()[0] == 2
    assert f.story()["agent_minutes"] == other.story()["agent_minutes"] == 5


def test_work_in_an_unknown_folder_is_stored_once(tmp_path):
    f = Fixture(tmp_path)
    other = _another_project(f, tmp_path)
    unknown = tmp_path / "unknown"
    f.claude("a.jsonl", f.event(0, cwd=unknown, branch="unrelated"),
             f.event(5, cwd=unknown, branch="unrelated"), f.event(10, cwd=unknown, branch="unrelated"))
    assert _collect_both(f, other)
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*),sum(end-start) FROM work").fetchone() == (1, 600)
        assert db.execute("SELECT count(*) FROM locations").fetchone()[0] == 1
    assert f.story()["agent_minutes"] == other.story()["agent_minutes"] == 0


def test_a_project_registered_later_gets_earlier_work_without_reading_again(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    other = _another_project(f, tmp_path)
    f.claude("a.jsonl", f.event(0, cwd=other.root), f.event(10, cwd=other.root))
    assert f.collect()
    assert f.story()["agent_minutes"] == 0

    def forbidden(*args):
        raise AssertionError("session was read again")

    monkeypatch.setattr(agent_time, "_lines", forbidden)
    assert other.collect()
    assert other.story()["agent_minutes"] == 10
    assert f.story()["agent_minutes"] == 0
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM cursors").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM work").fetchone()[0] == 1


def test_work_stays_known_after_its_folder_and_session_are_deleted(tmp_path):
    f, tree = _linked_fixture(tmp_path)
    f.reflogs[tree] = f"HEAD@{{{at(10)}}}\x00checkout: moving from feature to second"
    outside = tmp_path / "outside"
    outside.mkdir()
    path = f.claude("a.jsonl", f.event(0, cwd=outside, branch="main", content=call("Bash", f'cd "{tree}" && make')),
                    f.event(20, cwd=outside, branch="main", kind="user", content=returned()))
    f.collect()
    before = f.show()
    assert f.story("one")["agent_minutes"] == f.story("two")["agent_minutes"] == 10
    path.unlink()
    tree.rmdir()
    del f.trees[tree], f.reflogs[tree]
    f.now += 91 * 86400
    f.collect()
    assert f.show() == before


def test_many_pieces_of_work_are_shown_quickly(tmp_path, monkeypatch):
    from contextlib import contextmanager

    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(1))
    f.collect()
    with agent_time.store(f.folder, write=True) as db:
        evidence = tuple(db.execute("SELECT agent,place,cwd,branch,repository,model,day FROM work").fetchone())
        db.executemany("INSERT INTO work VALUES (?,?,?,?,?,?,?,?,?,1)", (
            (*evidence[:6], ORIGIN + 120 + i * 2, ORIGIN + 121 + i * 2, evidence[6]) for i in range(100000)))
        db.commit()
    queries, resolutions = [], []
    original_store, original_destination = agent_time.store, agent_time.Places._destination

    @contextmanager
    def store(folder, *, write=False):
        with original_store(folder, write=write) as db:
            db.set_trace_callback(queries.append)
            yield db

    def destination(self, *args):
        resolutions.append(args)
        return original_destination(self, *args)

    monkeypatch.setattr(agent_time, "store", store)
    monkeypatch.setattr(agent_time.Places, "_destination", destination)
    assert f.story()["agent_minutes"] == pytest.approx(1 + 100000 / 60)
    assert len(queries) < 25
    assert len(resolutions) < 10


def test_a_person_message_keeps_the_place_and_a_changed_cwd_names_another(tmp_path):
    f, tree = _linked_fixture(tmp_path)
    third = tmp_path / "third"
    third.mkdir()
    f.trees[third] = "third"
    f.prs.append(f.pr(3, "third", "three"))
    f.claude("a.jsonl", f.event(0), f.event(5, content=call("Bash", f'cd "{tree}" && make')),
             f.event(10, kind="user", content=returned()), f.event(15, kind="user"), f.event(20),
             f.event(25, cwd=third, branch="third"), f.event(30, cwd=third, branch="third"))
    f.collect()
    assert f.story("one")["agent_minutes"] == 0
    assert f.story("two")["agent_minutes"] == 20
    assert f.story("three")["agent_minutes"] == 10


def test_a_nested_registered_repository_owns_its_work(tmp_path):
    f = real_fixture(tmp_path)
    nested = f.root / "nested"
    nested.mkdir()
    (nested / "vizzer").mkdir()
    real_repository(nested, "https://example.invalid/team/nested.git")
    f.claude("a.jsonl", f.event(0), f.event(5, content=call("Edit", file_path=str(nested / "sample.txt"))), f.event(10))

    def gh(root, *args):
        return f.prs if root == f.root else [f.pr(2, "main", "two")]

    agent_time.collect([f.root, nested], home=f.home, registry=f.registry,
                       run_git=agent_time.git, gh=gh, clock=lambda: f.now)
    assert f.story()["agent_minutes"] == f.show()["not_tied"]["agent_minutes"] == 0
    assert agent_time.show(nested, registry=f.registry)["not_tied"]["branches"]["main"]["agent_minutes"] == 10


def test_a_missing_nested_worktree_does_not_count_for_its_parent_before_creation(tmp_path):
    f = Fixture(tmp_path)
    gone = f.root / "gone"
    f.prs.append(f.pr(2, "second", "two"))
    f.claude("before.jsonl", f.event(0, content=call("Bash", f'cd "{gone}" && make')),
             f.event(5, kind="user", content=returned()))
    f.claude("create.jsonl", f.event(10, content=call("Bash", f'git worktree add -b second "{gone}"')))
    f.claude("after.jsonl", f.event(15, content=call("Bash", f'cd "{gone}" && make')),
             f.event(25, kind="user", content=returned()))
    f.collect()
    assert f.story("one")["agent_minutes"] == f.show()["not_tied"]["agent_minutes"] == 0
    assert f.story("two")["agent_minutes"] == 10


def test_a_foreign_address_does_not_override_a_live_checkouts_branch(tmp_path):
    f = Fixture(tmp_path)
    subdirectory = f.root / "subdirectory"
    subdirectory.mkdir()
    original = f.git
    f.git = lambda root, *args: REPOSITORY if args == ("remote", "get-url", "origin") else original(root, *args)
    f.prs.append(f.pr(2, "other", "two"))
    codex_place(f, "a.jsonl", "session-a", subdirectory, "other", "https://example.invalid/other/sample.git")
    f.collect()
    assert f.story("one")["agent_minutes"] == 10
    assert f.story("two")["agent_minutes"] == 0


def test_a_record_rewritten_in_place_is_read_again(tmp_path):
    f = Fixture(tmp_path)
    path = f.claude("a.jsonl", f.event(0), f.event(5))
    f.collect()
    rows = b"".join(json.dumps(row).encode() + b"\n" for row in (f.event(6), f.event(10), f.event(15), f.event(20)))
    with path.open("r+b") as stream:  # the same file, longer, with other entries
        stream.write(rows)
        stream.truncate()
    f.collect()
    assert f.story()["agent_minutes"] == 5 + 14


@pytest.mark.parametrize("copy_first", [True, False])
def test_a_copied_entry_without_counted_time_hides_nothing(tmp_path, copy_first):
    f = Fixture(tmp_path)
    shared = f.event(10, content=call("Bash", "make"))
    f.claude("b.jsonl" if copy_first else "a.jsonl", f.event(0), shared)
    f.claude("a.jsonl" if copy_first else "b.jsonl", shared)
    f.collect()
    assert f.story()["agent_minutes"] == 10


def test_bookkeeping_after_a_finished_turn_is_still_waiting(tmp_path):
    f = Fixture(tmp_path)
    def note(minute, kind):
        return {"type": "event_msg", "timestamp": at(minute), "payload": {"type": kind}}
    f.codex("a.jsonl", codex_meta(f), note(5, "task_complete"), note(6, "token_count"), note(36, "task_started"), note(40, "token_count"))
    f.collect()
    assert f.story()["agent_minutes"] == 5 + 4


@pytest.mark.parametrize("provider", ["claude", "codex"])
def test_a_running_command_counts_across_other_entries(tmp_path, provider):
    f = Fixture(tmp_path)
    if provider == "claude":
        f.claude("a.jsonl", f.event(0, content=call("Bash", "make")), f.event(20), f.event(40, kind="user", content=returned()))
    else:
        f.codex("a.jsonl", codex_meta(f), codex_event(0, "function_call", name="exec_command", call_id="c", arguments='{"cmd": "make"}'),
                {"type": "event_msg", "timestamp": at(20), "payload": {"type": "token_count"}},
                codex_event(40, "function_call_output", call_id="c"))
    f.collect()
    assert f.story()["agent_minutes"] == 40


def test_a_run_that_names_another_project_is_not_counted_here(tmp_path):
    f = Fixture(tmp_path)
    other = _another_project(f, tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5))
    f.run(5, test=60, project=str(other.root.resolve()))
    f.run(6, test=60, project="a name nobody has")
    _collect_both(f, other)
    assert f.story()["test_runs"] == 1


def test_a_cut_list_of_pull_requests_is_asked_for_again(tmp_path):
    f = Fixture(tmp_path)
    asked = []
    def gh(root, args, deadline):
        count = int(args[args.index("--limit") + 1])
        asked.append(count)
        if count == 1000 and len(asked) < 3:
            raise agent_time.checks.GithubProblem("GitHub answer unreadable")
        return [f.pr(n, f"branch-{n}", "one") for n in range(1, 301)][-count:]
    f.gh = gh
    f.collect()
    f.collect()
    f.collect()
    assert asked == [1000, 250, 1000, 200]
    with sqlite3.connect(f.folder / "work.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM prs").fetchone()[0] == 300


def test_an_unchanged_branch_is_compared_once(tmp_path):
    f = Fixture(tmp_path)
    f.prs, f.trees[f.root] = [], "main"
    f.branch_files = {"refs/heads/feature": "product-spec/stories/one.md"}
    heads = {"feature": "b" * 40}
    compared, plain = [], f.git
    def git(root, *args):
        if args[:2] == ("for-each-ref", "--format=%(objectname) %(refname)"):
            return "\n".join(f"{commit} refs/heads/{branch}" for branch, commit in heads.items())
        if args[0] in ("merge-base", "diff"):
            compared.append(args)
        return plain(root, *args)
    f.git = git
    f.claude("a.jsonl", f.event(0), f.event(5), f.event(6, branch="deleted"), f.event(9, branch="deleted"))
    f.collect()
    assert f.story()["agent_minutes"] >= 5 and len(compared) == 2  # the deleted branch is not looked for
    f.collect()
    assert len(compared) == 2
    heads["feature"] = "c" * 40
    f.branch_files = {"refs/heads/feature": "product-spec/stories/two.md"}
    f.collect()
    assert len(compared) == 4 and f.story("two")["agent_minutes"] >= 5


def test_an_open_story_shows_its_waiting_so_far(tmp_path):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5), f.event(35), f.event(40))
    f.collect()
    assert sum(f.story()["waiting_minutes"].values()) == 20


@pytest.mark.parametrize("model,kept", [("/Users/private/folder", "unknown"), ("person@example.invalid", "unknown"),
                                        ("claude-opus-5-6", "claude-opus-5-6"), ("model-a[1m]", "model-a[1m]")])
def test_a_path_or_address_is_no_model_name(tmp_path, model, kept):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0, model=model), f.event(5, model=model))
    f.collect()
    assert list(f.story()["models"]) == [kept]


@pytest.mark.skipif(not hasattr(os, "mkfifo"), reason="needs named pipes")
def test_a_pipe_in_place_of_a_record_does_not_block(tmp_path, monkeypatch):
    f = Fixture(tmp_path)
    f.claude("a.jsonl", f.event(0), f.event(5))
    pipe = tmp_path / "pipe"
    os.mkfifo(pipe)
    paths = agent_time._paths
    monkeypatch.setattr(agent_time, "_paths", lambda home: [("claude", pipe), *paths(home)])
    assert f.collect()
    assert f.story()["agent_minutes"] == 5
