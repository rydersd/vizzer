"""PR #64 review round 1 (Codex sol): one failing test per confirmed finding.

Spec: product-spec/stories/friction-signals.md.
"""
from __future__ import annotations

import json
import os
import stat
import threading
import time
from datetime import datetime, timezone

import pytest

from test_friction import _cfg, _graph, _lifecycle, _signals, _stamp
from test_friction_gaps import _answer_all, _waiting_repo
from vizzer import session_touches, velocity
from vizzer.cli import _build
from vizzer.config import Config
from vizzer.friction import friction_signals
from vizzer.session_touches import (
    local_session_touches, merge_session_touches, read_session_touches,
)


def test_sessions_ledger_refuses_a_symlinked_parent(tmp_path):
    root, outside = tmp_path / "proj", tmp_path / "outside"
    root.mkdir()
    outside.mkdir()
    (root / "vizzer").symlink_to(outside, target_is_directory=True)
    with pytest.raises(ValueError):
        merge_session_touches(_cfg(), root, [("s", "story:a", "2026-11-05T10:00:00Z")])
    assert list(outside.iterdir()) == []
    (outside / "session-touches.json").write_text(json.dumps({"schema": 1, "stories": {}}))
    assert read_session_touches(_cfg(), root) is None


def test_concurrent_merges_keep_both_sessions(tmp_path, monkeypatch):
    real_read = session_touches._read_ledger
    first_read = threading.Event()

    def slow_read(*args):
        result = real_read(*args)
        if threading.current_thread().name == "first":
            first_read.set()
            time.sleep(0.4)
        return result

    monkeypatch.setattr(session_touches, "_read_ledger", slow_read)
    errors = []

    def run(session):
        try:
            merge_session_touches(_cfg(), tmp_path, [(session, "story:a", "2026-11-05T10:00:00Z")])
        except BaseException as exc:  # surfaced below
            errors.append(exc)

    first = threading.Thread(target=run, args=("one",), name="first")
    first.start()
    assert first_read.wait(5)
    second = threading.Thread(target=run, args=("two",), name="second")
    second.start()
    first.join(10)
    second.join(10)
    assert errors == []
    ledger = json.loads((tmp_path / "vizzer" / "session-touches.json").read_text())
    assert len(ledger["stories"]["story:a"]) == 2


def test_ledger_write_fsyncs_its_folder(tmp_path, monkeypatch):
    synced = []
    real_fsync = os.fsync

    def recording_fsync(fd):
        synced.append(stat.S_ISDIR(os.fstat(fd).st_mode))
        return real_fsync(fd)

    monkeypatch.setattr(os, "fsync", recording_fsync)
    merge_session_touches(_cfg(), tmp_path, [("s", "story:a", "2026-11-05T10:00:00Z")])
    assert True in synced


def test_reading_a_vanished_history_cache_never_creates_it(tmp_path):
    database = tmp_path / "history-v3.sqlite3"
    with pytest.raises(Exception):
        local_session_touches(database)
    assert not database.exists()


def test_waiting_now_includes_the_history_updated_at(tmp_path, make_repo, monkeypatch):
    repo = _waiting_repo(tmp_path, make_repo, answered=4)
    _answer_all(repo, monkeypatch, answered=4)
    cfg = Config.load(repo)
    graph = _build(cfg, repo)
    # no lifecycle event after the open question; the history was last updated on day 20
    graph.progress_history = {"schema": 1, "updatedAt": _stamp(20), "items": {}}
    result = friction_signals(graph, cfg, repo)
    assert "waiting" in _signals(result, "story:snap-to-grid")


def test_recorded_merges_gain_missing_revert_and_story_metadata():
    at = datetime(2026, 11, 5, tzinfo=timezone.utc)
    recorded = [velocity.Merge(5, at, True), velocity.Merge(7, at, False)]
    observed = [velocity.Merge(5, at, True, None, ("spec/a.md",), ("story:a",)),
                velocity.Merge(7, at, True, 5, ("spec/a.md",), ())]
    merges = {m.number: m for m in velocity.union_merges(recorded, observed, keep_days=30)}
    assert merges[5].stories == ("story:a",) and merges[5].paths == ("spec/a.md",)
    assert merges[7].reverts == 5
    assert merges[7].visible is False  # recorded history is never rewritten


def _attempts(tmp_path, rows):
    log = tmp_path / "attempts.jsonl"
    log.write_text("".join(json.dumps(row) + "\n" for row in rows))
    stories = {story: {"status": "building"} for story in ("story:a", "story:b", "story:c", "story:d")}
    graph = _graph(stories, {"story:a": _lifecycle((1, "ready → building"))})
    return friction_signals(graph, _cfg(friction={"attempts_path": "attempts.jsonl"}), tmp_path)


def test_attempts_baseline_counts_stories_with_only_passing_attempts(tmp_path):
    rows = [{"story": s, "at": _stamp(2), "kind": "test", "outcome": "pass"}
            for s in ("story:a", "story:b", "story:c")]
    rows += [{"story": "story:d", "at": _stamp(1 + n), "kind": "build", "outcome": "fail"}
             for n in range(6)]
    result = _attempts(tmp_path, rows)
    assert result["state"]["attempts"] == "ok"
    assert "attempts" in _signals(result, "story:d")


def test_attempts_count_only_test_and_build_failures(tmp_path):
    rows = [{"story": s, "at": _stamp(1 + n), "kind": "deploy", "outcome": "fail"}
            for s in ("story:a", "story:b", "story:c", "story:d") for n in range(3)]
    result = _attempts(tmp_path, rows)
    assert result["state"]["attempts"] == "not enough history"


# ---- review round 2 ----

def _hash(session):
    import hashlib
    return hashlib.sha256(session.encode()).hexdigest()[:16]


def test_merge_reads_and_writes_the_same_opened_folder(tmp_path, monkeypatch):
    folder = tmp_path / "vizzer"
    folder.mkdir()
    (folder / "session-touches.json").write_text(json.dumps(
        {"schema": 1, "stories": {"story:a": {_hash("one"): "2026-11-04T10:00:00Z"}}}))
    real_open = session_touches._open_log_folder

    def open_then_swap(root, parts):
        fd = real_open(root, parts)
        folder.rename(tmp_path / "vizzer-moved")
        folder.mkdir()
        (folder / "session-touches.json").write_text(json.dumps(
            {"schema": 1, "stories": {"story:decoy": {"x": "2026-11-01T10:00:00Z"}}}))
        return fd

    monkeypatch.setattr(session_touches, "_open_log_folder", open_then_swap)
    merge_session_touches(_cfg(), tmp_path, [("two", "story:a", "2026-11-05T10:00:00Z")])
    ledger = json.loads((tmp_path / "vizzer-moved" / "session-touches.json").read_text())
    assert set(ledger["stories"]) == {"story:a"}
    assert set(ledger["stories"]["story:a"]) == {_hash("one"), _hash("two")}


def test_a_failed_unlock_still_releases_the_lock(tmp_path, monkeypatch):
    import fcntl as real_fcntl

    class FailingUnlock:
        LOCK_EX, LOCK_UN, LOCK_NB = real_fcntl.LOCK_EX, real_fcntl.LOCK_UN, real_fcntl.LOCK_NB

        @staticmethod
        def flock(fd, operation):
            if operation == real_fcntl.LOCK_UN:
                raise OSError("unlock failed")
            return real_fcntl.flock(fd, operation)

    monkeypatch.setattr(session_touches, "fcntl", FailingUnlock)
    try:
        merge_session_touches(_cfg(), tmp_path, [("s", "story:a", "2026-11-05T10:00:00Z")])
    except OSError:
        pass
    fd = os.open(tmp_path / "vizzer" / ".session-touches.lock", os.O_RDWR)
    try:
        real_fcntl.flock(fd, real_fcntl.LOCK_EX | real_fcntl.LOCK_NB)  # raises if still held
    finally:
        os.close(fd)


def test_refresh_says_when_session_touches_cannot_be_recorded(tmp_path, make_repo, monkeypatch,
                                                              capsys):
    from vizzer.cli import main
    from vizzer.session_history import History
    repo = make_repo(tmp_path, "mixed_proj")
    home = tmp_path / "home"
    monkeypatch.setenv("HOME", str(home))
    with History(repo, home=home).connect() as db:
        db.execute("INSERT INTO sessions(id,provider,title,cwd,branch,model,source) "
                   "VALUES (?,?,?,?,?,?,?)", ("sid", "Codex", "t", str(repo), "", "", ""))
        db.execute("INSERT INTO events(id,session,timestamp,kind,text,tool,line) "
                   "VALUES (?,?,?,?,?,?,?)", ("e", "sid", 1764000000, "user", "x", "", 0))
        db.execute("INSERT INTO event_story_refs(event,story) VALUES (?,?)", ("e", "story:canvas-core"))
    monkeypatch.setattr(session_touches, "fcntl", None)
    capsys.readouterr()
    assert main(["refresh", "--root", str(repo)]) == 0
    out = capsys.readouterr()
    assert "session touches not recorded" in out.out + out.err


def test_attempts_skip_rows_with_non_string_fields(tmp_path):
    rows = [{"story": ["story:a"], "at": _stamp(1), "kind": "test", "outcome": "fail"},
            {"story": "story:b", "at": _stamp(1), "kind": {"x": 1}, "outcome": "fail"},
            {"story": "story:c", "at": _stamp(1), "kind": "test", "outcome": ["fail"]},
            {"story": "story:d", "at": ["x"], "kind": "test", "outcome": "fail"}]
    result = _attempts(tmp_path, rows)
    assert result["state"]["attempts"] == "not enough history"
