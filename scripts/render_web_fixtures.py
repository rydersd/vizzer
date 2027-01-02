#!/usr/bin/env python3
"""Render deterministic legacy and React browser fixtures."""
from __future__ import annotations

import argparse
import copy
import json
import os
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import subprocess
import sys
import tempfile


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from vizzer.config import Config, DEFAULTS  # noqa: E402
from vizzer.model import ActiveWork, Graph, Group, Item  # noqa: E402
from vizzer import radar as radar_engine  # noqa: E402
from vizzer.hub_page import render_page  # noqa: E402
from vizzer.release_guide import record_staged  # noqa: E402
from vizzer.render.radar import render as render_radar, render_legacy as render_radar_legacy  # noqa: E402
from vizzer.render.release_guide import render as render_release_guide  # noqa: E402
from vizzer.render.testing import collect as collect_testing, render as render_testing
from vizzer.test_results import RECORD as TEST_RECORD
from vizzer import process_render_id
from vizzer.review_contract import plan_fingerprint
from vizzer.review_service import append_review_event, review_state
from vizzer.velocity import Merge  # noqa: E402
from vizzer.render.type_scale import scale_page  # noqa: E402
from vizzer.render.release_guide import render_legacy as render_release_guide_legacy  # noqa: E402
from vizzer.render.story_map import render as render_story_map  # noqa: E402
from vizzer.render.story_map import render_legacy as render_story_map_legacy  # noqa: E402
from vizzer.render.agent_ops import render as render_agent_ops, render_legacy as render_agent_ops_legacy  # noqa: E402
from vizzer.render.developer_flow import render as render_developer_flow  # noqa: E402
from vizzer.render.developer_flow import render_legacy as render_developer_flow_legacy  # noqa: E402
from vizzer.render.feedback import render as render_feedback, render_legacy as render_feedback_legacy  # noqa: E402
from vizzer.render.vision import render, render_legacy  # noqa: E402


VISION_FIXTURE = """# Project vision

## Intent

Make project state legible without flattening the awkward parts.

## Users and workflows

- Maintainers compare delivery state with source evidence.
- Owners review consequential choices before agents proceed.

## Pillars

- `portable` Open every generated view from disk.
- `safe-json` Treat </script> and <!-- as ordinary authored content.

## Anti-patterns

- `invented-state` Never promote a guess into lifecycle truth.

## Non-goals

- `editor` The vision view is read-only.
"""


def fixture_config() -> Config:
    data = copy.deepcopy(DEFAULTS)
    data["vision"]["path"] = "VISION.md"
    data["project"]["name"] = "fixture"
    data["agent_ops"] = {"enabled": True, "ledger_path": "ops/lanes.jsonl"}
    data["feedback_source"] = [{"id": "notes", "adapter": "manual"}]
    data["sources"]["spec_tree"]["glob"] = "spec/stories/*.md"
    return Config(data=data)


def testing_fixture(root: Path) -> tuple[str, str, str, str, str, dict]:
    """A large finished project, with one area large enough to stress expansion."""
    root.mkdir()
    subprocess.run(["git", "init", "-q", str(root)], check=True, capture_output=True)
    (root / "tests").mkdir()
    data = copy.deepcopy(DEFAULTS)
    data["reviews"]["enabled"] = True
    (root / data["reviews"]["plans_dir"]).mkdir(parents=True)
    cfg = Config(data=data)
    items = []
    records = []
    for i in range(1300):
        path = f"story-{i:04}.md"
        name = "test_missing" if i == 0 else "test_line"
        relative = f"tests/test_draw_{i:04}.py" if i >= 14 else "tests/test_draw.py"
        if i == 0:
            (root / relative).write_text("def test_line(): pass\n", encoding="utf-8")
        text = "## Tests\n" if 1 <= i <= 13 else f"## Tests\n`{relative}`\n"
        if i == 0:
            text = f"## Tests\n`{relative}::{name}`\n"
        if i >= 14:
            # Exactly 20,000 entries distributed among the named files.
            count = 16 if i < 723 else 15
            raw = "".join(f"def test_line_{j}(): pass\n" for j in range(count)).encode()
            (root / relative).write_bytes(raw)
            blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
            for j in range(count):
                records.append({"file": relative, "name": f"test_line_{j}", "target": "mac",
                                "result": "passed", "blob": blob, "at": "2026-12-30T12:00:00+00:00",
                                "seconds": 0.25})
        if i == 14:
            text += "\n## Definition of Done\nA line is drawn.\n"
        (root / path).write_text(text, encoding="utf-8")
        items.append(Item(id=f"story:draw-{i:04}", title=f"Draw {i:04}", status="shipped",
                          group="capability:drawing", source={"path": path}))
    # One result on a second target demonstrates independent counts and details.
    records.append({**records[0], "target": "linux", "result": "failed"})
    assert len(records) == 20_000
    subprocess.run(["git", "-C", str(root), "add", "tests"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(root), "-c", "user.name=Fixture", "-c", "user.email=fixture@example.com",
                    "commit", "-qm", "fixtures (#1)"], check=True, capture_output=True,
                   env={**os.environ, "GIT_AUTHOR_DATE": "2026-12-01T12:00:00Z",
                        "GIT_COMMITTER_DATE": "2026-12-01T12:00:00Z"})
    sha = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], check=True,
                         capture_output=True, text=True).stdout.strip()
    graph = Graph(items=items, groups=[Group("capability:drawing", "capability", "Drawing")])
    graph._velocity_staged_merges = ([Merge(1, datetime(2026, 12, 1, tzinfo=timezone.utc), False)], "HEAD")
    row = {"id": "line", "title": "Review a line",
           "source": {"itemId": "story:draw-0014"},
           "definitionOfDone": ["A line is drawn."],
           "steps": [{"id": "draw", "instruction": "Draw a line.", "expected": "A line is visible.", "mode": "manual"}],
           "evidenceRequirements": [], "tests": ["tests/test_draw_0014.py::test_line_0"], "minutes": 3}
    plan = {"schema": 1, "id": "jobs", "title": "Main jobs", "mainJobs": True,
            "rows": [{**row, "id": "earlier", "title": "An earlier row"}, row]}
    (root / data["reviews"]["plans_dir"] / "jobs.json").write_text(json.dumps(plan), encoding="utf-8")
    fingerprint = plan_fingerprint(plan)
    for revision, (target, build) in enumerate([("mac", 42), ("linux", 99)]):
        append_review_event(cfg, root, "jobs", {
            "eventId": f"agent-{target}", "recordedAt": "2026-12-30T13:00:00Z",
            "actor": {"kind": "agent", "id": "fixture"}, "planId": "jobs",
            "rowId": "line", "planFingerprint": fingerprint, "stepResults": [{"stepId": "draw", "outcome": "pass"}],
            "evidence": [], "verdict": "pass", "target": target, "build": build, "commit": sha,
        }, expected_revision=revision, allow_owner=False)
    context = {**review_state(cfg, root), "renderId": process_render_id(), "csrfToken": "fixture"}
    empty = render_testing(graph, cfg, root)["testing.html"]
    record = root / TEST_RECORD
    record.parent.mkdir(parents=True, exist_ok=True)
    record.write_text(json.dumps({"schema": 1, "results": [{**entry, "commit": sha} for entry in records]}))
    recorded = render_testing(graph, cfg, root)["testing.html"]
    hub_props, _ = collect_testing(graph, cfg, root, refresh=False, from_hub=True)
    hub_page = render_testing(graph, cfg, root, props=hub_props)["testing.html"]
    disabled_data = copy.deepcopy(data)
    disabled_data["reviews"]["enabled"] = False
    disabled = render_testing(graph, Config(data=disabled_data), root)["testing.html"]
    (root / data["reviews"]["runs_dir"] / "jobs" / f"{fingerprint}.json").write_text("{broken", encoding="utf-8")
    unreadable = render_testing(graph, cfg, root)["testing.html"]
    return recorded, empty, unreadable, disabled, hub_page, context


# The map page before any of it moved to React (story: react-migration-constellation).
# Move this forward when the look of the old page is changed on purpose.
MAP_BASELINE_COMMIT = "39b97df453133f10aa5a7a24ab1aacc6aff15422"


# The engine is a bundle, so its names are private. The browser tests call it by
# name, as they call the old page's, through the bundle's test driver.
PAGE_GLOBALS = """<script>
for(const name of Object.keys(VizzerTestDriver.scope))
  Object.defineProperty(window,name,{configurable:true,get:()=>VizzerTestDriver.scope[name]});
</script>
"""


def name_page_globals(page: Path) -> None:
    text = page.read_text(encoding="utf-8")
    start = text.find("<script data-vizzer-engine>")
    if start < 0:
        return
    end = text.index("</script>", start) + len("</script>\n")
    page.write_text(text[:end] + PAGE_GLOBALS + text[end:], encoding="utf-8")


def render_map_pages(output_dir: Path) -> None:
    """Render the same sample projects with today's engine and the baseline one."""
    def render_with(source: Path, target: Path) -> None:
        subprocess.run([sys.executable, str(REPO_ROOT / "scripts/map_fixtures.py"), str(target)],
                       check=True, env={**os.environ, "PYTHONPATH": str(source)})

    render_with(REPO_ROOT / "src", output_dir)
    for page in output_dir.glob("*.html"):
        name_page_globals(page)
    with tempfile.TemporaryDirectory(prefix="vizzer-map-baseline-") as temporary:
        archive = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "archive", MAP_BASELINE_COMMIT, "src/vizzer"],
            check=True, stdout=subprocess.PIPE).stdout
        subprocess.run(["tar", "-x", "-C", temporary], input=archive, check=True)
        render_with(Path(temporary) / "src", output_dir / "legacy")
    # The map page links these beside itself. Without them its start-up error box
    # can stay on screen, depending on which failed request answers last.
    third_party = REPO_ROOT / "src/vizzer/render/constellation/third-party"
    for folder in (output_dir, output_dir / "legacy"):
        for name in ("milkdown.css", "milkdown.js"):
            (folder / name).write_bytes((third_party / name).read_bytes())
        (folder / "local").mkdir(exist_ok=True)
        (folder / "local/themes.js").write_text("", encoding="utf-8")


def release_guide_fixture() -> tuple[Graph, Config]:
    data = copy.deepcopy(DEFAULTS)
    data["render"]["releases"] = ["R1", "R2"]
    data["release"] = [
        {"id": "R1", "target": "2027-02-01", "state": "committed"},
        {"id": "R2", "target": "2027-03-01"},
    ]
    data["stage"] = [
        {"id": "sketch", "title": "Sketch",
         "exit": ["A user can rough out a drawing -> pencil-sketch"]},
        {"id": "ink", "title": "Ink",
         "exit": ["A user can ink over a sketch -> ink-pass, ink-smoothing"]},
        {"id": "colour", "title": "Colour",
         "exit": ["A user can fill colour -> story:colour-fill"]},
    ]
    graph = Graph(
        groups=[
            Group(id="capability:drawing", kind="capability", title="Drawing"),
            Group(id="capability:colour", kind="capability", title="Colour"),
        ],
        items=[
            Item(id="story:pencil-sketch", title="Pencil sketch", status="shipped",
                 release="R1", group="capability:drawing", facets={"stage": ["sketch"]},
                 source={"adapter": "spec_tree"}),
            Item(id="story:ink-pass", title="Ink pass", status="building", release="R1",
                 group="capability:drawing", facets={"stage": ["ink"]},
                 source={"adapter": "spec_tree", "path": "stories/ink-pass.md"}),
            Item(id="story:ink-smoothing", title="Ink smoothing", status="specced", release="R1",
                 group="capability:drawing", deps=["story:ink-pass"],
                 facets={"stage": ["ink"]}, source={"adapter": "spec_tree"}),
            Item(id="story:colour-fill", title="Colour fill", status="building", release="R2",
                 group="capability:colour", facets={"stage": ["colour"]},
                 source={"adapter": "spec_tree"}),
            Item(id="story:palette", title="Palette", status="shipped", release="R2",
                 group="capability:colour", facets={"stage": ["colour"]},
                 source={"adapter": "spec_tree"}),
        ],
    )
    return graph, Config(data=data)


def radar_fixture_config() -> Config:
    data = copy.deepcopy(DEFAULTS)
    data["radar"]["enabled"] = True
    data["project"]["name"] = "fixture"
    return Config(data=data)


def git(root: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)


def render_radar_fixture() -> tuple[str, str]:
    with tempfile.TemporaryDirectory(prefix="vizzer-radar-fixture-") as temporary:
        temporary_root = Path(temporary)
        root = temporary_root / "upstream"
        downstream = temporary_root / "fixture"
        for project in (root, downstream):
            project.mkdir()
            git(project, "init", "-q")
            git(project, "config", "user.name", "Fixture")
            git(project, "config", "user.email", "fixture@example.invalid")
        engine = root / "src/vizzer"
        installed = downstream / "vizzer/engine/vizzer"
        engine.mkdir(parents=True)
        installed.mkdir(parents=True)
        baseline = "line 0\nline 1\n"
        for path in (engine / "canvas.js", installed / "canvas.js"):
            path.write_text(baseline, encoding="utf-8")
        for project in (root, downstream):
            git(project, "add", ".")
            git(project, "commit", "-qm", "baseline")
        radar_engine.register(root, "fixture", downstream, "vizzer/engine/vizzer", "HEAD")
        (engine / "canvas.js").write_text("line 0\nrepaired 1\n", encoding="utf-8")
        radar_engine.scan(root)
        graph = Graph()
        cfg = radar_fixture_config()
        return (
            render_radar_legacy(graph, cfg, root)["radar.html"],
            render_radar(graph, cfg, root)["radar.html"],
        )
def story_map_fixture() -> tuple[Graph, Config]:
    data = copy.deepcopy(DEFAULTS)
    data["render"]["releases"] = ["R0", "R1"]
    data["stage"] = [
        {"id": "sketch", "title": "Sketch", "exit": [
            "A user can rough out a drawing -> pencil-sketch",
        ]},
        {"id": "ink", "title": "Ink", "exit": [
            "A user can ink over a sketch -> ink-pass, ink-smoothing",
        ]},
        {"id": "colour", "title": "Colour"},
    ]
    graph = Graph(items=[
        Item(id="story:pencil-sketch", title="Pencil Sketch", status="shipped", release="R0",
             source={"adapter": "spec_tree"}, facets={"stage": ["sketch"]}),
        Item(id="story:ink-pass", title="Ink Pass", status="shipped", release="R1",
             source={"adapter": "spec_tree"}, facets={"stage": ["ink"]}),
        Item(id="story:ink-smoothing", title="Ink Smoothing", status="specced", release="R1",
             source={"adapter": "spec_tree"}, facets={"stage": ["ink"]}),
    ])
    return graph, Config(data=data)


def developer_flow_fixture() -> tuple[Graph, Config]:
    """Exercise nested, empty, active, blocked, ready, and shipped graph states."""
    data = copy.deepcopy(DEFAULTS)
    data["project"]["name"] = "Developer Flow fixture"
    data["render"]["title"] = "Fixture architecture"
    data["developer_flow"] = {
        "enabled": True,
        "materialization_cap": 300,
        "direction": "RIGHT",
    }
    graph = Graph(
        groups=[
            Group(id="capability:search", kind="capability", title="Search"),
            Group(id="module:search-index", kind="module", title="Search index",
                  parent="capability:search"),
            Group(id="capability:export", kind="capability", title="Export"),
            Group(id="capability:empty", kind="capability", title="Empty capability"),
        ],
        items=[
            Item(id="service:query", title="Query service", status="building",
                 one_liner="Answers bounded searches.", group="module:search-index",
                 deps=["database:index"],
                 source={"adapter": "spec_tree", "path": "stories/query.md"}),
            Item(id="database:index", title="Search index", status="shipped",
                 one_liner="Stores searchable records.", group="module:search-index"),
            Item(id="service:export", title="Export service", status="ready",
                 one_liner="Exports reviewed results.", group="capability:export",
                 deps=["service:query"]),
            Item(id="story:format", title="Format selection", status="specced",
                 one_liner="Chooses an export format.", group="capability:export"),
            Item(id="task:blocked", title="Repair failed probe", status="blocked",
                 one_liner="Restores the query probe.", group="capability:search"),
        ],
        active_work=[ActiveWork(
            story_id="service:query", agent="fixture-runner", task="Verify query",
            state="failed", completed=0, total=1,
            updated_at="2026-12-21T12:10:00Z", stale_at="2026-12-21T14:10:00Z",
            checkpoint="Probe failed with a fixture response.",
        )],
    )
    return graph, Config(data=data)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    legacy_dir = output_dir / "legacy"
    legacy_dir.mkdir(parents=True, exist_ok=True)

    graph = Graph()
    cfg = fixture_config()
    story_graph, story_cfg = story_map_fixture()
    with tempfile.TemporaryDirectory(prefix="vizzer-vision-source-") as source:
        root = Path(source)
        (root / "VISION.md").write_text(VISION_FIXTURE, encoding="utf-8")
        (root / "stories").mkdir()
        (root / "stories" / "ink-pass.md").write_text(
            "## Acceptance\n\n- The ink line follows the pen without lag.\n",
            encoding="utf-8",
        )
        legacy = render_legacy(graph, cfg, root)["vision.html"]
        migrated = render(graph, cfg, root)["vision.html"]
        feedback_ledger = {
            "schema": 1,
            "entries": [
                {"id": "notes:untriaged", "source": "notes", "sourceId": "untriaged", "captured": "2026-12-21"},
                {"id": "notes:awaiting", "source": "notes", "sourceId": "awaiting", "captured": "2026-12-21"},
                {"id": "notes:parked", "source": "notes", "sourceId": "parked", "captured": "2026-12-21"},
                {"id": "notes:accepted", "source": "notes", "sourceId": "accepted", "captured": "2026-12-21"},
                {"id": "notes:declined", "source": "notes", "sourceId": "declined", "captured": "2026-12-21"},
            ],
            "drafts": [
                {"item": item, "capability": "capability:focus", "verdict": "fits", "clause": "pillar:portable", "spec": "defect", "reason": "Fixture evidence", "summary": f"Summary for {item}.", "by": "fixture-watcher", "drafted": "2026-12-21T12:00:00Z"}
                for item in ("notes:awaiting", "notes:parked", "notes:accepted", "notes:declined")
            ],
            "rulings": [
                {"item": "notes:parked", "ruling": "park", "by": "fixture-lead", "ruled": "2026-12-21T12:00:00Z"},
                {"item": "notes:accepted", "ruling": "accept", "by": "fixture-lead", "ruled": "2026-12-21T12:00:00Z", "proposal": "fp-1234abcd", "kind": "bug-gap"},
                {"item": "notes:declined", "ruling": "decline", "by": "fixture-lead", "ruled": "2026-12-21T12:00:00Z"},
            ],
        }
        feedback_path = root / "vizzer" / "feedback-ledger.json"
        feedback_path.parent.mkdir(exist_ok=True)
        feedback_path.write_text(json.dumps(feedback_ledger), encoding="utf-8")
        watcher = root / "vizzer" / ".feedback-cache" / "watcher.json"
        watcher.parent.mkdir()
        watcher.write_text(json.dumps({"by": "fixture-watcher", "seen": "2026-12-21T12:00:00Z"}), encoding="utf-8")
        feedback_legacy = render_feedback_legacy(graph, cfg, root)["feedback.html"]
        feedback_migrated = render_feedback(graph, cfg, root)["feedback.html"]
        feedback_path.write_text(json.dumps({"schema": 1, "entries": []}), encoding="utf-8")
        feedback_empty_legacy = render_feedback_legacy(graph, cfg, root)["feedback.html"]
        feedback_empty = render_feedback(graph, cfg, root)["feedback.html"]
        legacy_story_map = render_story_map_legacy(story_graph, story_cfg, root)["story-map.html"]
        migrated_story_map = render_story_map(story_graph, story_cfg, root)["story-map.html"]

        release_graph, release_cfg = release_guide_fixture()
        record_staged(release_cfg, root, {
            "story": "story:ink-pass", "release": "R1", "planId": "ink-review",
            "rowId": "ink-row", "launchId": "ink-review--ink-row--20261220T100000Z-fixture",
            "stagedAt": "2026-12-20T10:00:00Z",
            "build": {"id": "fixture-build-42", "branch": "main"},
        })
        release_legacy = render_release_guide_legacy(release_graph, release_cfg, root)["release-guide.html"]
        release_migrated = render_release_guide(release_graph, release_cfg, root)["release-guide.html"]
        testing_page, testing_empty, testing_unreadable, testing_disabled, testing_hub, testing_context = testing_fixture(root / "testing-fixture")

        ledger = root / "ops" / "lanes.jsonl"
        ledger.parent.mkdir()
        records = [
            {"lane": "alpha", "model": "model-x", "effort": "high", "est": "T-shirt", "dispatched": "2026-08-01T00:00:00Z", "tokens": 1200, "continuations": 0, "wander": [], "idleEvents": [], "evidence": []},
            {"kind": "sample", "lane": "alpha", "at": "2026-08-01T00:30:00Z", "state": "working", "logAgeSeconds": 4, "pid": 101, "errorSignature": None},
            {"lane": "bravo", "model": "model-y", "effort": "medium", "est": "S", "dispatched": "2026-08-01T00:00:00Z", "terminal": "2026-08-01T01:00:00Z", "outcome": "merged", "tokens": 800, "continuations": 1, "wander": [], "idleEvents": [], "evidence": []},
            {"lane": "charlie", "model": "model-y", "effort": "medium", "est": "S", "dispatched": "2026-08-01T00:00:00Z", "terminal": "2026-08-01T02:00:00Z", "outcome": "blocked-env", "tokens": 400, "continuations": 0, "wander": ["wait"], "idleEvents": [], "evidence": []},
        ]
        ledger.write_text("\n".join(json.dumps(record) for record in records) + "\n", encoding="utf-8")
        story = root / "spec" / "stories" / "burn.md"
        story.parent.mkdir(parents=True)
        story.write_text("> Burn: est S · actual 1h 00m · lane bravo\n> Burn: est S · actual 2h 00m · lane charlie\n", encoding="utf-8")
        agent_ops_legacy = render_agent_ops_legacy(graph, cfg, root)["agent-ops.html"]
        agent_ops = render_agent_ops(graph, cfg, root)["agent-ops.html"]
        ledger.write_text("", encoding="utf-8")
        agent_ops_empty_legacy = render_agent_ops_legacy(graph, cfg, root)["agent-ops.html"]
        agent_ops_empty = render_agent_ops(graph, cfg, root)["agent-ops.html"]
        ledger.write_text("\n", encoding="utf-8")
        agent_ops_unavailable_legacy = render_agent_ops_legacy(graph, cfg, root)["agent-ops.html"]
        agent_ops_unavailable = render_agent_ops(graph, cfg, root)["agent-ops.html"]

        developer_graph, developer_cfg = developer_flow_fixture()
        developer_story = root / "stories" / "query.md"
        developer_story.write_text(
            "# Query service\n\n"
            "## Review steps\n\n- Start the fixture host.\n- Request a query.\n\n"
            "## Acceptance\n\n- Results preserve source order.\n\n"
            "## Definition of done\n\n- The public contract check passes.\n",
            encoding="utf-8",
        )
        developer_flow_legacy = render_developer_flow_legacy(
            developer_graph, developer_cfg, root,
        )["developer-flow.html"]
        developer_flow = render_developer_flow(
            developer_graph, developer_cfg, root,
        )["developer-flow.html"]

    radar_legacy, radar_migrated = render_radar_fixture()

    render_map_pages(output_dir)
    (legacy_dir / "vision.html").write_text(legacy, encoding="utf-8")
    (output_dir / "vision.html").write_text(migrated, encoding="utf-8")
    (legacy_dir / "feedback.html").write_text(feedback_legacy, encoding="utf-8")
    (output_dir / "feedback.html").write_text(feedback_migrated, encoding="utf-8")
    (legacy_dir / "feedback-empty.html").write_text(feedback_empty_legacy, encoding="utf-8")
    (output_dir / "feedback-empty.html").write_text(feedback_empty, encoding="utf-8")
    (legacy_dir / "radar.html").write_text(radar_legacy, encoding="utf-8")
    (output_dir / "radar.html").write_text(radar_migrated, encoding="utf-8")
    (legacy_dir / "story-map.html").write_text(legacy_story_map, encoding="utf-8")
    (output_dir / "story-map.html").write_text(migrated_story_map, encoding="utf-8")
    (legacy_dir / "release-guide.html").write_text(release_legacy, encoding="utf-8")
    (output_dir / "release-guide.html").write_text(scale_page(release_migrated), encoding="utf-8")
    (output_dir / "testing.html").write_text(scale_page(testing_page), encoding="utf-8")
    (output_dir / "testing-empty.html").write_text(scale_page(testing_empty), encoding="utf-8")
    (output_dir / "testing-unreadable.html").write_text(scale_page(testing_unreadable), encoding="utf-8")
    (output_dir / "testing-disabled.html").write_text(scale_page(testing_disabled), encoding="utf-8")
    (output_dir / "testing-hub.html").write_text(scale_page(testing_hub), encoding="utf-8")
    (output_dir / "testing-reviews.json").write_text(json.dumps(testing_context), encoding="utf-8")
    (legacy_dir / "agent-ops.html").write_text(agent_ops_legacy, encoding="utf-8")
    (output_dir / "agent-ops.html").write_text(agent_ops, encoding="utf-8")
    (legacy_dir / "agent-ops-empty.html").write_text(agent_ops_empty_legacy, encoding="utf-8")
    (output_dir / "agent-ops-empty.html").write_text(agent_ops_empty, encoding="utf-8")
    (legacy_dir / "agent-ops-unavailable.html").write_text(agent_ops_unavailable_legacy, encoding="utf-8")
    (output_dir / "agent-ops-unavailable.html").write_text(agent_ops_unavailable, encoding="utf-8")
    (legacy_dir / "developer-flow.html").write_text(developer_flow_legacy, encoding="utf-8")
    (output_dir / "developer-flow.html").write_text(developer_flow, encoding="utf-8")
    (output_dir / "hub.html").write_text(render_page("token"), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
