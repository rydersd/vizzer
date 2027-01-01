"""Synthetic records only; even the Git and GitHub answers are fixtures."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import threading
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

    def size(self, effort, fingerprint="a" * 64):
        (self.root / "vizzer" / "story-sizes.json").write_text(json.dumps({"schema": 1, "usage": {}, "failed": {}, "items": {
            "story:one": {"effort": effort, "complexity": 4, "risk": 2, "sha256": fingerprint, "canTell": True,
                          "reason": "private-size-explanation", "open": [], "model": "model-size", "date": "2026-01-01"}}}))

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
    def lines(stream, offset, stop):
        offsets.append(offset)
        yield from original_lines(stream, offset, stop)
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
            {"type": "session_meta", "timestamp": at(0), "payload": {"cwd": str(f.root), "git": {"branch": "feature"}}},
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
    meta = {"type": "session_meta", "timestamp": at(0), "payload": {"cwd": str(f.root), "git": {"branch": "feature"}}}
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
    def meta(minute):
        return {"type": "session_meta", "timestamp": at(minute), "payload": {"cwd": str(f.root), "id": "private-codex-id", "git": {"branch": "feature"}}}
    def context(minute):
        return {"type": "turn_context", "timestamp": at(minute), "payload": {"cwd": str(f.root), "model": "model-c"}}
    def event(minute, kind, **payload):
        return {"type": "response_item", "timestamp": at(minute), "payload": {"type": kind, **payload}}
    f.codex("parent.jsonl", meta(0), context(0), event(10, "message"))
    f.codex("fork.jsonl", meta(20), context(0), event(10, "message"), context(20),
            event(20, "function_call", name="exec_command", call_id="x", arguments=json.dumps({"cmd": "make"})),
            event(40, "function_call_output", call_id="x"))
    f.collect()
    assert f.story()["agent_minutes"] == 30
    assert f.story()["models"] == {"model-c": 30}
    assert f.story()["work_minutes"] == 30


def test_waiting_for_another_agent_is_not_running_command_work(tmp_path):
    f = Fixture(tmp_path)
    for index, content in enumerate((call("Agent"), call("Task"), call("Bash", "codex exec task"),
                                     call("Bash", "cd /example && claude -p task"))):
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
    assert f.story()["agent_minutes"] == 20
    assert f.story()["models"] == {"model-c": 20}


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
    # A second registered root has separate cursors in the shared store.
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
