"""Open unshipped prerequisites at the focused view's edge.

The closure rules live in a dependency-free frontend helper so the same
selection semantics are exercised before the canvas adds its presentation.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).parents[1]
HELPER = ROOT / "src/vizzer/render/constellation/dependency_periphery.js"
STATE = ROOT / "src/vizzer/render/constellation/state.js"
DOSSIER = ROOT / "src/vizzer/render/constellation/dossier.js"
CANVAS = ROOT / "src/vizzer/render/constellation/canvas.js"


def _pull(nodes, edges, groups, roots, group_id):
    node = shutil.which("node")
    assert node is not None, "Node is required for the frontend dependency helper"
    request = json.dumps({"nodes": nodes, "edges": edges, "groups": groups,
                          "roots": roots, "groupId": group_id})
    runner = """
const fs=require('fs'),vm=require('vm');
const request=JSON.parse(process.argv[1]);
const context={globalThis:{}};context.globalThis=context;
vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8'),context,
  {filename:'dependency_periphery.js'});
process.stdout.write(JSON.stringify(context.collectOpenDependencyPeriphery(request)));
"""
    result = subprocess.run(
        [node, "-e", runner, request, str(HELPER)],
        text=True, capture_output=True, check=False, timeout=10,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


GROUPS = [
    {"id": "capability:focus", "kind": "capability"},
    {"id": "epic:focus", "kind": "epic", "parent": "capability:focus"},
    {"id": "epic:elsewhere", "kind": "epic"},
]


def test_story_click_pulls_open_prerequisites_from_other_groups():
    result = _pull(
        [
            {"id": "story:focus", "group": "epic:focus", "g": "ready", "st": "ready"},
            {"id": "story:same", "group": "epic:focus", "g": "ready", "st": "ready"},
            {"id": "story:outside", "group": "epic:elsewhere", "g": "active", "st": "building"},
            {"id": "story:ancestor", "group": "epic:elsewhere", "g": "specced", "st": "specced"},
            {"id": "story:shipped", "group": "epic:elsewhere", "g": "shipped", "st": "shipped"},
        ],
        [[1, 0], [2, 0], [3, 2], [4, 0]], GROUPS, [0], "epic:focus",
    )
    assert result["pulled"] == [2, 3]
    assert result["edges"] == [[2, 0], [3, 2]]


def test_capability_and_epic_pull_member_prerequisites_outside_them():
    nodes = [
        {"id": "story:epic-member", "group": "epic:focus", "g": "ready", "st": "ready"},
        {"id": "story:cap-member", "group": "capability:focus", "g": "ready", "st": "ready"},
        {"id": "story:outside", "group": "epic:elsewhere", "g": "active", "st": "building"},
    ]
    epic = _pull(nodes, [[2, 0]], GROUPS, [0], "epic:focus")
    capability = _pull(nodes, [[2, 0], [2, 1]], GROUPS, [0, 1], "capability:focus")
    assert epic["pulled"] == [2]
    assert capability["pulled"] == [2]


def test_pulled_prerequisite_states_why_it_is_open():
    result = _pull(
        [
            {"id": "story:focus", "group": "epic:focus", "g": "ready", "st": "ready"},
            {"id": "story:outside", "group": "epic:elsewhere", "g": "active", "st": "building",
             "oq": [0], "questions": ["Choose export format"]},
            {"id": "story:input", "t": "input", "group": "epic:elsewhere", "g": "specced", "st": "specced"},
        ],
        [[1, 0], [2, 1]], GROUPS, [0], "epic:focus",
    )
    assert result["why"]["1"] == "building · 1 open owner question · open prerequisite: input"
    assert "Story waits for / dependency" in CANVAS.read_text(encoding="utf-8")


def test_closing_returns_pulled_nodes():
    source = STATE.read_text(encoding="utf-8")
    assert "clearDependencyPeriphery" in source
    assert "clearDependencyPeriphery({restoreCamera:true})" in DOSSIER.read_text(encoding="utf-8")


def test_shipped_prerequisites_not_pulled_and_filter_hidden_prerequisite_is_still_collected():
    result = _pull(
        [
            {"id": "story:focus", "group": "epic:focus", "g": "ready", "st": "ready"},
            {"id": "story:hidden", "group": "epic:elsewhere", "g": "specced", "st": "specced"},
            {"id": "story:shipped", "group": "epic:elsewhere", "g": "shipped", "st": "shipped"},
        ],
        [[1, 0], [2, 0]], GROUPS, [0], "epic:focus",
    )
    assert result["pulled"] == [1]


def test_escape_returns_pulled_nodes():
    source = DOSSIER.read_text(encoding="utf-8")
    assert "event.key==='Escape'" in source
    assert "clearDependencyPeriphery({restoreCamera:true})" in source
