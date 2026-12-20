"""Friction signals: product-spec/stories/friction-signals.md.

`vizzer.friction.friction_signals(graph, cfg, root)` returns, per signal, its
state (`ok`, `not enough history`, `unavailable` or `gap`) and, per Story, the
signals that fire. Everything comes from persisted project inputs: lifecycle
events in progress history, review run ledgers, and an attempts log named by
`friction.attempts_path`. "Now" is the newest persisted lifecycle event, never
the wall clock.

The spike (story Gaps section) found no project-level source for loops (sessions
live in a machine-local cache) or waiting (owner questions record no asked
time), nor for reverted merges. Those are reported as gaps, never as zero.
"""
from __future__ import annotations

import json
from pathlib import Path

from test_review_service import _event, _prepare
from vizzer.cli import main
from vizzer.config import DEFAULTS, Config, deep_merge
from vizzer.friction import friction_signals
from vizzer.model import Graph, Group, Item

DAY = 24 * 3600


def _cfg(**extra) -> Config:
    data = deep_merge(DEFAULTS, extra)
    cfg = Config(data=data)
    cfg.validate()
    return cfg


def _stamp(day: int, hour: int = 10) -> str:
    return f"2026-11-{day:02d}T{hour:02d}:00:00Z"


def _lifecycle(*steps: tuple[int, str]) -> list[dict]:
    """(day, "from → to") pairs as progress-history lifecycle events."""
    return [{"kind": "lifecycle", "at": _stamp(day), "source": "test", "detail": detail}
            for day, detail in steps]


def _graph(stories: dict[str, dict], history: dict[str, list[dict]]) -> Graph:
    vocab = Config(data=DEFAULTS).vocab
    groups = [Group(id="capability:drawing", kind="capability", title="Drawing"),
              Group(id="epic:ink", kind="epic", title="Ink", parent="capability:drawing"),
              Group(id="epic:paint", kind="epic", title="Paint", parent="capability:drawing")]
    items = [Item(id=story_id, title=story_id, status=fields["status"],
                  group=fields.get("group", "epic:ink"))
             for story_id, fields in stories.items()]
    graph = Graph(items=items, groups=groups, vocab=vocab)
    graph.progress_history = {
        "schema": 1, "updatedAt": _stamp(30),
        "items": {story_id: {"status": stories[story_id]["status"], "events": events}
                  for story_id, events in history.items()},
    }
    return graph


def _built(start: int, end: int) -> list[dict]:
    return _lifecycle((start, "ready → building"), (end, "building → shipped"))


def _signals(result, story):
    return {entry["signal"] for entry in result["stories"].get(story, [])}


def test_dwell_signal():
    # Three finished peers in epic:ink spent 2, 2 and 3 days building: median 2.
    stories = {f"story:done-{n}": {"status": "shipped"} for n in range(3)}
    stories["story:stuck"] = {"status": "building"}
    stories["story:quick"] = {"status": "building"}
    history = {"story:done-0": _built(1, 3), "story:done-1": _built(4, 6),
               "story:done-2": _built(7, 10),
               "story:stuck": _lifecycle((20, "ready → building")),
               "story:quick": _lifecycle((29, "ready → building")),
               # the newest persisted event is "now": day 30
               "story:other": _lifecycle((30, "ready → building"))}
    stories["story:other"] = {"status": "building", "group": "epic:paint"}
    result = friction_signals(_graph(stories, history), _cfg(), Path("."))
    assert result["state"]["dwell"] == "ok"
    assert "dwell" in _signals(result, "story:stuck")       # 10 days > 2 x 2
    assert "dwell" not in _signals(result, "story:quick")   # 1 day
    entry = next(e for e in result["stories"]["story:stuck"] if e["signal"] == "dwell")
    assert entry["value"] == 10 and entry["baseline"] == 2


def test_rework_signal(tmp_path, make_repo, capsys):
    # Two agent review rounds on one Story's row.
    repo, plan = _prepare(tmp_path, make_repo)
    for revision, event_id in enumerate(("agent-run-1", "agent-run-2")):
        event_file = repo / f"{event_id}.json"
        event_file.write_text(json.dumps(_event(plan, event_id=event_id)))
        assert main(["review", "record", "--root", str(repo), "--plan", plan["id"],
                     "--file", str(event_file), "--expected-revision", str(revision)]) == 0
    capsys.readouterr()
    cfg = Config.load(repo)
    stories = {"story:status-review": {"status": "building"},
               "story:reopened": {"status": "building"},
               "story:clean": {"status": "shipped"}}
    history = {"story:reopened": _lifecycle((1, "ready → building"),
                                            (3, "building → shipped"),
                                            (5, "shipped → building")),
               "story:clean": _built(1, 2)}
    result = friction_signals(_graph(stories, history), cfg, repo)
    assert "rework" in _signals(result, "story:status-review")
    assert "rework" in _signals(result, "story:reopened")
    assert "rework" not in _signals(result, "story:clean")
    rounds = next(e for e in result["stories"]["story:status-review"]
                  if e["signal"] == "rework")
    assert "2 review rounds" in rounds["detail"]
    # reverted merges have no source: named as a gap inside the rework state
    assert "reverted merges" in result["gaps"]["rework"]


def test_missing_attempts_adapter_shows_unavailable():
    stories = {"story:a": {"status": "building"}}
    result = friction_signals(_graph(stories, {"story:a": _lifecycle((1, "ready → building"))}),
                              _cfg(), Path("."))
    assert result["state"]["attempts"] == "unavailable"
    assert "attempts" not in _signals(result, "story:a")


def test_attempts_signal_from_configured_log(tmp_path):
    log = tmp_path / "attempts.jsonl"
    rows = []
    # four Stories with failed attempts: 1, 1, 2 and 6 failures; median 1.5
    for story, failures in (("story:a", 1), ("story:b", 1), ("story:c", 2), ("story:d", 6)):
        for n in range(failures):
            rows.append({"story": story, "at": _stamp(1 + n), "kind": "test", "outcome": "fail"})
        rows.append({"story": story, "at": _stamp(20), "kind": "test", "outcome": "pass"})
    log.write_text("".join(json.dumps(row) + "\n" for row in rows))
    stories = {story: {"status": "building"} for story in ("story:a", "story:b", "story:c", "story:d")}
    graph = _graph(stories, {"story:a": _lifecycle((1, "ready → building"))})
    result = friction_signals(graph, _cfg(friction={"attempts_path": "attempts.jsonl"}), tmp_path)
    assert result["state"]["attempts"] == "ok"
    assert "attempts" in _signals(result, "story:d")
    assert "attempts" not in _signals(result, "story:c")


def test_loops_signal():
    """Spike: no project-level session source. Reported as a gap, never as zero."""
    stories = {"story:a": {"status": "building"}}
    result = friction_signals(_graph(stories, {"story:a": _lifecycle((1, "ready → building"))}),
                              _cfg(), Path("."))
    assert result["state"]["loops"] == "gap"
    assert "machine-local" in result["gaps"]["loops"]
    assert "loops" not in _signals(result, "story:a")


def test_waiting_signal():
    """Spike: owner questions record no asked time. Reported as a gap."""
    stories = {"story:a": {"status": "building"}}
    result = friction_signals(_graph(stories, {"story:a": _lifecycle((1, "ready → building"))}),
                              _cfg(), Path("."))
    assert result["state"]["waiting"] == "gap"
    assert "asked" in result["gaps"]["waiting"]


def test_insufficient_history_not_zero(tmp_path):
    # Only two finished peers in the epic: no dwell baseline yet.
    stories = {"story:done-0": {"status": "shipped"}, "story:done-1": {"status": "shipped"},
               "story:stuck": {"status": "building"}}
    history = {"story:done-0": _built(1, 2), "story:done-1": _built(3, 4),
               "story:stuck": _lifecycle((5, "ready → building"), )}
    history["story:later"] = _lifecycle((30, "ready → building"))
    result = friction_signals(_graph(stories, history), _cfg(), Path("."))
    assert result["state"]["dwell"] == "not enough history"
    assert "dwell" not in _signals(result, "story:stuck")
    # Attempts: a log with fewer than four Stories gives no baseline either.
    log = tmp_path / "attempts.jsonl"
    log.write_text(json.dumps({"story": "story:stuck", "at": _stamp(5), "kind": "build",
                               "outcome": "fail"}) + "\n")
    result = friction_signals(_graph(stories, history),
                              _cfg(friction={"attempts_path": "attempts.jsonl"}), tmp_path)
    assert result["state"]["attempts"] == "not enough history"
