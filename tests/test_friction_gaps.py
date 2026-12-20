"""Friction signal gaps closed: product-spec/stories/friction-signals.md (Gaps closed).

Owner, 2026-12-20: "close gaps now".

- loops: refresh copies story touches from the machine-local session history
  cache into a project ledger (`friction.sessions_path`, default
  `vizzer/session-touches.json`). Session ids are stored hashed; ledgers from
  several machines union. Loops fire when three or more sessions touched a
  Story that is not done after its last lifecycle change. No ledger yet: the
  signal is unavailable, never zero.
- waiting: an owner question's asked time is its `raisedAt` in the activity
  feed, else the commit that introduced it (question_aging); its answered time
  is the answer ledger's `answeredAt`. The project's median answer time needs
  four answered questions. Blocked work carries an optional `blockedSince` in
  the activity feed.
- reverted merges: the merge ledger records, per merge, the Stories whose files
  it changed and the PR a revert merge reverted.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from test_friction import _cfg, _graph, _lifecycle, _signals, _stamp
from vizzer import question_answers, velocity
from vizzer.activity import load_active_work
from vizzer.cli import _build, main
from vizzer.config import Config
from vizzer.friction import friction_signals
from vizzer.model import ActiveWork
from vizzer.question_answers import append_answer, owner_question_fingerprint
from vizzer.session_history import History
from vizzer.session_touches import local_session_touches, merge_session_touches


def _touches_ledger(root: Path, stories: dict[str, dict[str, str]]) -> None:
    path = root / "vizzer" / "session-touches.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"schema": 1, "stories": stories}))


# ---- loops ----

def test_loops_signal_from_session_ledger(tmp_path):
    stories = {"story:spinning": {"status": "building"},
               "story:moving": {"status": "in-flight"},
               "story:done": {"status": "shipped"}}
    history = {"story:spinning": _lifecycle((1, "ready → building")),
               # its status last changed on day 5
               "story:moving": _lifecycle((1, "ready → building"), (5, "building → in-flight")),
               "story:done": _lifecycle((1, "ready → building"), (2, "building → shipped"))}
    late = {f"s{n}": _stamp(5 + n) for n in range(3)}
    _touches_ledger(tmp_path, {
        "story:spinning": late,
        # three sessions, but two of them before its last status change
        "story:moving": {"s0": _stamp(2), "s1": _stamp(3), "s2": _stamp(6)},
        "story:done": late,
    })
    result = friction_signals(_graph(stories, history), _cfg(), tmp_path)
    assert result["state"]["loops"] == "ok"
    assert "loops" not in result["gaps"]
    assert "loops" in _signals(result, "story:spinning")
    entry = next(e for e in result["stories"]["story:spinning"] if e["signal"] == "loops")
    assert entry["value"] == 3 and "3 sessions" in entry["detail"]
    assert "loops" not in _signals(result, "story:moving")
    assert "loops" not in _signals(result, "story:done")


def test_loops_unavailable_without_a_session_ledger(tmp_path):
    stories = {"story:a": {"status": "building"}}
    result = friction_signals(_graph(stories, {"story:a": _lifecycle((1, "ready → building"))}),
                              _cfg(), tmp_path)
    assert result["state"]["loops"] == "unavailable"
    assert "loops" not in _signals(result, "story:a")


def test_session_touches_are_hashed_and_union_across_machines(tmp_path):
    cfg = _cfg()
    merge_session_touches(cfg, tmp_path, [
        ("raw-session-1", "story:a", "2026-11-05T10:00:00Z"),
        ("raw-session-1", "story:a", "2026-11-04T10:00:00Z"),
    ])
    # another machine's ledger already holds a different session for the Story
    merge_session_touches(cfg, tmp_path, [("raw-session-2", "story:a", "2026-11-06T10:00:00Z")])
    text = (tmp_path / "vizzer" / "session-touches.json").read_text()
    assert "raw-session" not in text
    ledger = json.loads(text)
    touches = ledger["stories"]["story:a"]
    first = hashlib.sha256(b"raw-session-1").hexdigest()[:16]
    assert len(touches) == 2 and touches[first] == "2026-11-04T10:00:00Z"


def test_refresh_records_touches_from_the_local_history_cache(tmp_path, make_repo,
                                                              monkeypatch):
    repo = make_repo(tmp_path, "mixed_proj")
    home = tmp_path / "home"
    monkeypatch.setenv("HOME", str(home))
    history = History(repo, home=home)
    with history.connect() as db:
        for n in range(3):
            db.execute("INSERT INTO sessions(id,provider,title,cwd,branch,model,source) "
                       "VALUES (?,?,?,?,?,?,?)", (f"sid-{n}", "Codex", "t", str(repo), "", "", ""))
            db.execute("INSERT INTO events(id,session,timestamp,kind,text,tool,line) "
                       "VALUES (?,?,?,?,?,?,?)",
                       (f"e{n}", f"sid-{n}", 1764000000 + n, "user", "story:canvas-core", "", n))
            db.execute("INSERT INTO event_story_refs(event,story) VALUES (?,?)",
                       (f"e{n}", "story:canvas-core"))
    assert sorted(local_session_touches(history)) == sorted(
        (f"sid-{n}", "story:canvas-core",
         datetime.fromtimestamp(1764000000 + n, timezone.utc).isoformat()
         .replace("+00:00", "Z")) for n in range(3))
    assert main(["refresh", "--root", str(repo)]) == 0
    ledger = json.loads((repo / "vizzer" / "session-touches.json").read_text())
    assert len(ledger["stories"]["story:canvas-core"]) == 3


def test_refresh_never_creates_a_history_cache(tmp_path, make_repo, monkeypatch):
    repo = make_repo(tmp_path, "mixed_proj")
    home = tmp_path / "home"
    monkeypatch.setenv("HOME", str(home))
    assert main(["refresh", "--root", str(repo)]) == 0
    assert not (home / ".cache").exists()
    assert not (repo / "vizzer" / "session-touches.json").exists()


# ---- waiting ----

QUESTION = {
    "owner": "Owner", "prompt": "Which route?",
    "options": [{"id": "one", "label": "One", "tradeoff": "Simple."},
                {"id": "two", "label": "Two", "tradeoff": "Flexible."}],
    "recommendation": {"optionId": "one", "rationale": "Simple."},
    "falsifier": "It breaks.", "evidence": ["spec/story.md:1"],
}


def _waiting_repo(tmp_path, make_repo, answered: int):
    repo = make_repo(tmp_path, "mixed_proj")
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text() + '\n[activity]\npath = "vizzer/active-work.json"\n'
                      '\n[questions]\nanswers_path = "vizzer/question-answers.json"\n')
    questions = [dict(QUESTION, id=f"question:q{n}", storyId="story:canvas-core",
                      raisedAt=_stamp(1 + n)) for n in range(answered)]
    questions.append(dict(QUESTION, id="question:open", storyId="story:snap-to-grid",
                          raisedAt=_stamp(10)))
    (repo / "vizzer" / "active-work.json").write_text(json.dumps(
        {"schema": 1, "work": [], "questions": questions}))
    assert main(["refresh", "--root", str(repo)]) == 0
    return repo


def _answer_all(repo, monkeypatch, answered: int, hours: int = 6):
    for n in range(answered):
        cfg = Config.load(repo)
        graph = _build(cfg, repo)
        question = next(q for q in graph.owner_questions if q.id == f"question:q{n}")
        monkeypatch.setattr(question_answers, "_now", lambda n=n: _stamp(1 + n, 10 + hours))
        append_answer(graph, cfg, repo, question.id, expected_revision=n,
                      expected_fingerprint=owner_question_fingerprint(question),
                      kind="option", option_id="one")


def test_waiting_signal_from_question_times(tmp_path, make_repo, monkeypatch):
    repo = _waiting_repo(tmp_path, make_repo, answered=4)
    _answer_all(repo, monkeypatch, answered=4)
    cfg = Config.load(repo)
    graph = _build(cfg, repo)
    # "now" is the newest persisted evidence; a lifecycle event on day 20
    graph.progress_history = {"schema": 1, "items": {
        "story:canvas-core": {"events": _lifecycle((20, "ready → building"))}}}
    result = friction_signals(graph, cfg, repo)
    assert result["state"]["waiting"] == "ok"
    assert "waiting" not in result["gaps"]
    entry = next(e for e in result["stories"]["story:snap-to-grid"] if e["signal"] == "waiting")
    assert "question:open" in entry["detail"]
    assert entry["baseline"] == 6  # median hours to an answer


def test_waiting_needs_four_answered_questions(tmp_path, make_repo, monkeypatch):
    repo = _waiting_repo(tmp_path, make_repo, answered=3)
    _answer_all(repo, monkeypatch, answered=3)
    cfg = Config.load(repo)
    result = friction_signals(_build(cfg, repo), cfg, repo)
    assert result["state"]["waiting"] == "not enough history"
    assert "waiting" not in _signals(result, "story:snap-to-grid")


def test_blocked_since_is_read_from_the_activity_feed(tmp_path):
    from vizzer.config import DEFAULTS, deep_merge
    from vizzer.model import Graph, Item
    feed = tmp_path / "vizzer" / "active-work.json"
    feed.parent.mkdir(parents=True)
    feed.write_text(json.dumps({"schema": 1, "work": [{
        "storyId": "story:a", "agent": "Agent", "task": "Wait", "state": "active",
        "checkpoints": {"completed": 0, "total": 1}, "updatedAt": "2026-11-20T10:00:00Z",
        "blockedBy": ["story:b"], "blockedSince": "2026-11-02T10:00:00Z",
    }]}))
    cfg = Config(data=deep_merge(DEFAULTS, {"activity": {"path": "vizzer/active-work.json"}}))
    graph = Graph(items=[Item(id="story:a", title="A"), Item(id="story:b", title="B")])
    load_active_work(graph, cfg, tmp_path)
    assert graph.active_work[0].blocked_since == "2026-11-02T10:00:00Z"


def test_blocked_work_older_than_median_answer_time_fires(tmp_path, make_repo, monkeypatch):
    repo = _waiting_repo(tmp_path, make_repo, answered=4)
    _answer_all(repo, monkeypatch, answered=4)
    cfg = Config.load(repo)
    graph = _build(cfg, repo)
    graph.owner_questions = []
    graph.active_work = [ActiveWork(
        story_id="story:canvas-core", agent="Agent", task="Wait", state="active",
        completed=0, total=1, updated_at=_stamp(20), stale_at=_stamp(21),
        blocked_by=["story:snap-to-grid"], blocked_since=_stamp(15))]
    graph.progress_history = {"schema": 1, "items": {
        "story:canvas-core": {"events": _lifecycle((20, "ready → building"))}}}
    result = friction_signals(graph, cfg, repo)
    entry = next(e for e in result["stories"]["story:canvas-core"] if e["signal"] == "waiting")
    assert "story:snap-to-grid" in entry["detail"]


# ---- reverted merges ----

def test_merge_log_records_reverts_and_paths():
    log = ("M\t1764000000\tMerge pull request #5 from owner/feature\n\n"
           "spec/drawing/epics/tools/stories/canvas-core.md\nsrc/app.py\n"
           "M\t1764003600\tMerge pull request #7 from owner/revert-5-feature\n\n"
           "spec/drawing/epics/tools/stories/canvas-core.md\n"
           "M\t1764007200\tRevert \"Add snapping (#8)\" (#9)\n\nsrc/snap.py\n")
    merges = {merge.number: merge for merge in velocity.parse_merge_log(log)}
    assert merges[7].reverts == 5 and merges[9].reverts == 8 and merges[5].reverts is None
    assert "spec/drawing/epics/tools/stories/canvas-core.md" in merges[5].paths


def test_rework_fires_for_a_story_whose_merge_was_reverted(tmp_path):
    ledger = tmp_path / "vizzer" / "velocity-merges.json"
    ledger.parent.mkdir(parents=True)
    ledger.write_text(json.dumps({"schema": 1, "ref": "main", "merges": [
        {"pr": 5, "at": _stamp(3), "visible": True, "stories": ["story:a"]},
        {"pr": 7, "at": _stamp(4), "visible": True, "reverts": 5},
    ]}))
    stories = {"story:a": {"status": "building"}, "story:b": {"status": "building"}}
    history = {"story:a": _lifecycle((1, "ready → building"))}
    result = friction_signals(_graph(stories, history), _cfg(), tmp_path)
    entry = next(e for e in result["stories"]["story:a"] if e["signal"] == "rework")
    assert "reverted merge #5" in entry["detail"]
    assert "rework" not in result["gaps"]
    assert "rework" not in _signals(result, "story:b")
