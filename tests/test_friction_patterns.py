"""Friction patterns and overlay: product-spec/stories/friction-patterns-overlay.md.

Stories with friction signals that share a capability, changed files or a
failure class group into one pattern naming its signals and Stories. Patterns
are recorded in the feedback ledger as evidence and wait for a ruling; an
accepted pattern becomes a spike or split proposal. vizzer files nothing on its
own. The constellation's friction overlay is off by default.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from test_friction import _cfg, _graph, _lifecycle, _stamp
from vizzer.feedback import proposals, read_ledger, rule_feedback
from vizzer.friction_patterns import friction_patterns, record_patterns
from constellation_scripts import map_script

ROOT = Path(__file__).parents[1] / "src/vizzer/render/constellation"


def _signals(**stories):
    """friction_signals-shaped output: story -> list of signal names."""
    return {"state": {}, "gaps": {},
            "stories": {story: [{"signal": name, "value": 1, "baseline": 1, "detail": name}
                                for name in names] for story, names in stories.items()}}


def _by_basis(patterns, basis):
    return [pattern for pattern in patterns if pattern["basis"] == basis]


def test_shared_capability_groups_one_pattern(tmp_path):
    stories = {"story:a": {"status": "building", "group": "epic:ink"},
               "story:b": {"status": "building", "group": "epic:paint"},
               "story:calm": {"status": "building", "group": "epic:ink"}}
    graph = _graph(stories, {})
    patterns = friction_patterns(graph, _cfg(), tmp_path,
                                 _signals(**{"story:a": ["dwell"], "story:b": ["loops", "rework"]}))
    [pattern] = _by_basis(patterns, "capability")
    assert pattern["key"] == "capability:drawing"
    assert pattern["stories"] == ["story:a", "story:b"]
    assert pattern["signals"] == ["dwell", "loops", "rework"]
    assert pattern["id"].startswith("friction:")
    # one Story alone is not a pattern
    lone = friction_patterns(graph, _cfg(), tmp_path, _signals(**{"story:a": ["dwell"]}))
    assert lone == []


def test_shared_files_or_failure_class_groups_one_pattern(tmp_path):
    # two capabilities, so only the files and failure-class bases can group them
    stories = {"story:a": {"status": "building", "group": "epic:ink"},
               "story:x": {"status": "building", "group": "epic:other"}}
    graph = _graph(stories, {})
    from vizzer.model import Group
    graph.groups.append(Group(id="capability:export", kind="capability", title="Export"))
    graph.groups.append(Group(id="epic:other", kind="epic", title="Other", parent="capability:export"))
    ledger = tmp_path / "vizzer" / "velocity-merges.json"
    ledger.parent.mkdir(parents=True)
    ledger.write_text(json.dumps({"schema": 1, "ref": "main", "merges": [
        {"pr": 1, "at": _stamp(2), "visible": True, "stories": ["story:a"],
         "paths": ["src/canvas.py", "spec/a.md"]},
        {"pr": 2, "at": _stamp(3), "visible": True, "stories": ["story:x"],
         "paths": ["src/canvas.py", "spec/x.md"]},
    ]}))
    attempts = tmp_path / "attempts.jsonl"
    attempts.write_text("".join(json.dumps(row) + "\n" for row in [
        {"story": "story:a", "at": _stamp(4), "kind": "test", "outcome": "fail",
         "class": "snapshot-mismatch"},
        {"story": "story:x", "at": _stamp(5), "kind": "test", "outcome": "fail",
         "class": "snapshot-mismatch"},
    ]))
    cfg = _cfg(friction={"attempts_path": "attempts.jsonl"})
    patterns = friction_patterns(graph, cfg, tmp_path,
                                 _signals(**{"story:a": ["attempts"], "story:x": ["rework"]}))
    assert _by_basis(patterns, "capability") == []
    [files] = _by_basis(patterns, "files")
    assert files["key"] == "src/canvas.py" and files["stories"] == ["story:a", "story:x"]
    [failure] = _by_basis(patterns, "failure")
    assert failure["key"] == "snapshot-mismatch"
    assert failure["stories"] == ["story:a", "story:x"]


def test_pattern_waits_for_ruling(tmp_path):
    stories = {"story:a": {"status": "building"}, "story:b": {"status": "building"}}
    graph = _graph(stories, {})
    cfg = _cfg()
    patterns = friction_patterns(graph, cfg, tmp_path,
                                 _signals(**{"story:a": ["dwell"], "story:b": ["dwell"]}))
    recorded = record_patterns(cfg, tmp_path, patterns, today="2026-12-20")
    assert recorded == [patterns[0]["id"]]
    # recording again is idempotent
    assert record_patterns(cfg, tmp_path, patterns, today="2026-12-20") == []
    ledger = read_ledger(cfg, tmp_path)
    assert [p["id"] for p in ledger["patterns"]] == [patterns[0]["id"]]
    # nothing is filed until a ruling accepts it
    assert proposals(cfg, tmp_path) == []
    assert not (tmp_path / "product-spec").exists()
    [ruling] = rule_feedback(cfg, tmp_path, by="lead", accept=[patterns[0]["id"]],
                             today="2026-12-21")
    assert ruling["kind"] == "split"  # dwell across the pattern proposes a split
    [proposal] = proposals(cfg, tmp_path)
    assert proposal["kind"] == "split" and proposal["items"] == [patterns[0]["id"]]


def test_overlay_off_by_default():
    shell = (ROOT / "shell.html").read_text()
    assert 'id="frictiontoggle"' in shell
    toggle = shell.split('id="frictiontoggle"', 1)[1].split(">", 1)[0]
    assert 'aria-pressed="false"' in toggle
    if not shutil.which("node"):
        pytest.skip("node not installed")
    source = map_script("friction.js")
    script = source + """
const assert=require('assert');
const data={friction:{patterns:[{id:'friction:1',basis:'capability',key:'capability:drawing',
  stories:['story:a','story:b'],signals:['dwell']}]}};
assert.deepEqual(frictionMarks(data,false),[]);
assert.deepEqual(frictionMarks(data,true).sort(),['capability:drawing','story:a','story:b']);
assert.deepEqual(frictionMarks({},true),[]);
"""
    subprocess.run(["node", "-e", script], check=True)
