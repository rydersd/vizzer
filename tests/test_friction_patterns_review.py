"""PR #67 review round 1: product-spec/stories/friction-patterns-overlay.md.

Pattern evidence is ordered by a UTC stamp, a ruling covers the evidence it
saw, patterns that dissolve are retired, file patterns see this refresh's
merges, and a ledger that carries patterns says so in its schema.
"""
from __future__ import annotations

import json

import pytest

from test_friction import _cfg, _graph, _stamp
from test_friction_patterns import _signals
from vizzer import cli
from vizzer.feedback import (latest_patterns, ledger_path, patterns_awaiting_ruling, proposals, read_ledger,
                             rule_feedback, union_feedback_ledgers)
from vizzer.friction_patterns import friction_patterns, record_patterns
from vizzer.render.constellation import _friction_patterns
from vizzer.velocity import Merge
from constellation_scripts import map_script


def _pair_graph(**groups):
    return _graph({story: {"status": "building", **({"group": group} if group else {})}
                   for story, group in groups.items()}, {})


def _record(cfg, root, graph, at, **signals):
    patterns = friction_patterns(graph, cfg, root, _signals(**signals))
    return patterns, record_patterns(cfg, root, patterns, at=at)


def test_same_day_evidence_orders_by_time_not_content(tmp_path):
    cfg, graph = _cfg(), _pair_graph(**{"story:a": None, "story:b": None})
    [split], _ = _record(cfg, tmp_path, graph, "2026-12-20T09:00:00Z",
                         **{"story:a": ["dwell"], "story:b": ["dwell"]})
    [spike], _ = _record(cfg, tmp_path, graph, "2026-12-20T15:00:00Z",
                         **{"story:a": ["loops"], "story:b": ["rework"]})
    assert split["proposes"] == "split" and spike["proposes"] == "spike"
    latest = latest_patterns(read_ledger(cfg, tmp_path))[split["id"]]
    assert latest["proposes"] == "spike"
    assert latest["recorded"] == "2026-12-20T15:00:00Z"


def test_ruling_covers_the_evidence_it_saw(tmp_path):
    cfg, graph = _cfg(), _pair_graph(**{"story:a": None, "story:b": None})
    [pattern], _ = _record(cfg, tmp_path, graph, "2026-12-20T09:00:00Z",
                           **{"story:a": ["dwell"], "story:b": ["dwell"]})
    rule_feedback(cfg, tmp_path, by="lead", accept=[pattern["id"]], today="2026-12-21")
    assert patterns_awaiting_ruling(read_ledger(cfg, tmp_path)) == []
    _record(cfg, tmp_path, graph, "2026-12-22T10:00:00Z",
            **{"story:a": ["loops"], "story:b": ["rework"]})
    [proposal] = proposals(cfg, tmp_path)
    assert proposal["kind"] == "split"
    assert "dwell" in proposal["summary"] and "loops" not in proposal["summary"]
    # the changed evidence waits for its own ruling
    [waiting] = patterns_awaiting_ruling(read_ledger(cfg, tmp_path))
    assert waiting["id"] == pattern["id"] and waiting["proposes"] == "spike"


def test_dissolved_pattern_is_retired(tmp_path):
    cfg, graph = _cfg(), _pair_graph(**{"story:a": None, "story:b": None})
    [pattern], _ = _record(cfg, tmp_path, graph, "2026-12-20T09:00:00Z",
                           **{"story:a": ["dwell"], "story:b": ["dwell"]})
    assert [p["id"] for p in _friction_patterns(cfg, tmp_path)] == [pattern["id"]]
    # story:b no longer has friction: the pattern dissolves
    remaining, retired = _record(cfg, tmp_path, graph, "2026-12-21T09:00:00Z",
                                 **{"story:a": ["dwell"]})
    assert remaining == [] and retired == [pattern["id"]]
    latest = latest_patterns(read_ledger(cfg, tmp_path))[pattern["id"]]
    assert latest["active"] is False
    assert _friction_patterns(cfg, tmp_path) == []
    assert patterns_awaiting_ruling(read_ledger(cfg, tmp_path)) == []
    with pytest.raises(ValueError, match="retired"):
        rule_feedback(cfg, tmp_path, by="lead", accept=[pattern["id"]], today="2026-12-22")
    # retiring again records nothing
    assert record_patterns(cfg, tmp_path, [], at="2026-12-22T09:00:00Z") == []


def test_file_patterns_read_merges_staged_this_refresh(tmp_path):
    from vizzer.render.velocity import _STAGED_MERGES_ATTR
    from vizzer.model import Group
    graph = _pair_graph(**{"story:a": "epic:ink", "story:x": "epic:other"})
    graph.groups.append(Group(id="capability:export", kind="capability", title="Export"))
    graph.groups.append(Group(id="epic:other", kind="epic", title="Other",
                              parent="capability:export"))
    # no committed merge ledger: only this refresh has seen the merges
    setattr(graph, _STAGED_MERGES_ATTR, ([
        Merge(1, _stamp(2), True, None, ("src/canvas.py",), ("story:a",)),
        Merge(2, _stamp(3), True, None, ("src/canvas.py",), ("story:x",)),
    ], "main"))
    patterns = friction_patterns(graph, _cfg(), tmp_path,
                                 _signals(**{"story:a": ["rework"], "story:x": ["rework"]}))
    assert [p["key"] for p in patterns if p["basis"] == "files"] == ["src/canvas.py"]


def test_refresh_records_patterns_after_staging_merges(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(cli, "stage_merge_ledger",
                        lambda graph, cfg, root: calls.append("stage") or None)
    monkeypatch.setattr(cli, "friction_signals",
                        lambda graph, cfg, root: {"state": {}, "gaps": {}, "stories": {}})
    monkeypatch.setattr(cli, "friction_patterns",
                        lambda graph, cfg, root, signals: calls.append("patterns") or [])
    monkeypatch.setattr(cli, "record_patterns",
                        lambda cfg, root, patterns, unavailable=(): [])
    monkeypatch.setattr(cli, "render_all", lambda graph, cfg, root: calls.append("render") or {})
    cfg = _cfg()
    graph = _pair_graph(**{"story:a": None})
    progress = type("P", (), {"path": None, "content": None})()
    monkeypatch.setattr(cli, "_output_dir", lambda cfg, root, verb: tmp_path / "out")
    assert cli._refresh_entries(tmp_path, cfg, graph, progress) is not None
    assert calls == ["stage", "patterns", "render"]


def test_ledger_with_patterns_declares_schema_two(tmp_path):
    cfg, graph = _cfg(), _pair_graph(**{"story:a": None, "story:b": None})
    _record(cfg, tmp_path, graph, "2026-12-20T09:00:00Z",
            **{"story:a": ["dwell"], "story:b": ["dwell"]})
    path = ledger_path(cfg, tmp_path)
    written = json.loads(path.read_text())
    assert written["schema"] == 2
    # schema 1 stays readable and is not allowed to carry patterns
    plain = {"schema": 1, "entries": []}
    assert json.loads(union_feedback_ledgers(json.dumps(plain), json.dumps(plain)))["schema"] == 1
    smuggled = dict(written, schema=1)
    with pytest.raises(ValueError, match="schema"):
        union_feedback_ledgers(json.dumps(smuggled), json.dumps(plain))
    merged = json.loads(union_feedback_ledgers(json.dumps(written), json.dumps(plain)))
    assert merged["schema"] == 2 and merged["patterns"] == written["patterns"]


# Review round 2


def test_same_second_evidence_after_a_ruling_still_waits(tmp_path):
    cfg, graph = _cfg(), _pair_graph(**{"story:a": None, "story:b": None})
    [pattern], _ = _record(cfg, tmp_path, graph, "2026-12-20T09:00:00Z",
                           **{"story:a": ["dwell"], "story:b": ["dwell"]})
    # rule_feedback stamps 2026-12-21T00:00:00Z; new evidence lands in that same second
    rule_feedback(cfg, tmp_path, by="lead", accept=[pattern["id"]], today="2026-12-21")
    _record(cfg, tmp_path, graph, "2026-12-21T00:00:00Z",
            **{"story:a": ["loops"], "story:b": ["rework"]})
    [proposal] = proposals(cfg, tmp_path)
    assert proposal["kind"] == "split" and "dwell" in proposal["summary"]
    [waiting] = patterns_awaiting_ruling(read_ledger(cfg, tmp_path))
    assert waiting["proposes"] == "spike"


def test_unavailable_signal_does_not_retire_its_pattern(tmp_path):
    from vizzer.friction_patterns import unavailable_signals
    cfg, graph = _cfg(), _pair_graph(**{"story:a": None, "story:b": None})
    [pattern], _ = _record(cfg, tmp_path, graph, "2026-12-20T09:00:00Z",
                           **{"story:a": ["loops"], "story:b": ["loops"]})
    # the session-touch input is missing this refresh: loops cannot be computed
    signals = {"state": {"loops": "unavailable", "dwell": "ok", "rework": "ok",
                         "waiting": "ok", "attempts": "not enough history"},
               "gaps": {}, "stories": {}}
    assert unavailable_signals(signals) == {"loops", "attempts"}
    assert record_patterns(cfg, tmp_path, friction_patterns(graph, cfg, tmp_path, signals),
                           at="2026-12-21T09:00:00Z",
                           unavailable=unavailable_signals(signals)) == []
    assert latest_patterns(read_ledger(cfg, tmp_path))[pattern["id"]]["active"] is True
    # once loops is computable again and the friction is gone, it retires
    signals["state"]["loops"] = "ok"
    assert record_patterns(cfg, tmp_path, [], at="2026-12-22T09:00:00Z",
                           unavailable=unavailable_signals(signals)) == [pattern["id"]]


# CI: the toggle must not add a header row when there is nothing to show


def test_friction_toggle_shows_only_with_patterns():
    import shutil
    import subprocess
    from pathlib import Path
    root = Path(__file__).parents[1] / "src/vizzer/render/constellation"
    shell = (root / "shell.html").read_text()
    toggle = shell.split('id="frictiontoggle"', 1)[1].split(">", 1)[0]
    assert " hidden" in toggle
    css = "".join(path.read_text() for path in root.glob("*.css"))
    assert "#frictiontoggle" in css  # styled like its neighbours, not a bare button
    if not shutil.which("node"):
        pytest.skip("node not installed")
    script = map_script("friction.js") + """
const assert=require('assert');
const button={hidden:true};
syncFrictionToggle(button,{});
assert.strictEqual(button.hidden,true);
syncFrictionToggle(button,{friction:{patterns:[{basis:'files',key:'a.py',stories:['story:a','story:b']}]}});
assert.strictEqual(button.hidden,false);
"""
    subprocess.run(["node", "-e", script], check=True)
