#!/usr/bin/env python3
"""Render deterministic legacy and React browser fixtures."""
from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from vizzer.config import Config, DEFAULTS  # noqa: E402
from vizzer.model import (  # noqa: E402
    ActiveWork, ActiveWorkMember, Graph, Group, Item, OwnerQuestion,
    OwnerQuestionOption, OwnerQuestionRecommendation,
)
from vizzer import radar as radar_engine  # noqa: E402
from vizzer.release_guide import record_staged  # noqa: E402
from vizzer.render.radar import render as render_radar, render_legacy as render_radar_legacy  # noqa: E402
from vizzer.render.release_guide import render as render_release_guide  # noqa: E402
from vizzer.render.release_guide import render_legacy as render_release_guide_legacy  # noqa: E402
from vizzer.render.story_map import render as render_story_map  # noqa: E402
from vizzer.render.story_map import render_legacy as render_story_map_legacy  # noqa: E402
from vizzer.render.agent_ops import render as render_agent_ops, render_legacy as render_agent_ops_legacy  # noqa: E402
from vizzer.render.developer_flow import render as render_developer_flow  # noqa: E402
from vizzer.render.developer_flow import render_legacy as render_developer_flow_legacy  # noqa: E402
from vizzer.render import render_all  # noqa: E402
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


def constellation_fixture() -> Graph:
    """Large deterministic synthetic graph for constellation migration baselines.

    The labels deliberately describe no real project.  It retains the focused
    dependency triangle used by the periphery spec while making the map's
    normal startup and interactions exercise a migration-sized graph.
    """
    groups = []
    for capability in range(25):
        cap_id = f"capability:synthetic-{capability:02d}"
        groups.extend((
            Group(id=cap_id, kind="capability", title=f"Synthetic capability {capability:02d}"),
            Group(id=f"epic:synthetic-{capability:02d}", kind="epic",
                  title=f"Synthetic epic {capability:02d}", parent=cap_id),
        ))
    items = [
        Item(id="story:external-root", title="Synthetic external root", status="ready",
             group="epic:synthetic-01"),
        Item(id="story:external-mid", title="Synthetic external prerequisite", status="building",
             group="epic:synthetic-01", deps=["story:external-root"]),
        Item(id="story:focus-target", title="Focus target", status="ready", group="epic:synthetic-00",
             deps=["story:external-mid"]),
    ]
    items.extend(
        Item(
            id=f"story:synthetic-{index:04d}",
            title=f"Synthetic story {index:04d}",
            status=("specced", "ready", "building", "shipped", "bug-gap")[index % 5],
            release=f"R{index % 4}",
            group=f"epic:synthetic-{index % 25:02d}",
            deps=([f"story:synthetic-{index - 1:04d}"] if index and index % 3 == 0 else []),
            one_liner=f"Deterministic synthetic fixture row {index:04d}.",
        )
        for index in range(1497)
    )
    questions = [
        OwnerQuestion(
            id=f"question:synthetic-{index:02d}",
            story_id=f"story:synthetic-{index:04d}",
            owner="Synthetic owner",
            prompt=f"Choose deterministic synthetic option {index:02d}?",
            options=[OwnerQuestionOption(id="continue", label="Continue", tradeoff="Stable fixture")],
            recommendation=OwnerQuestionRecommendation(
                option_id="continue", rationale="Keep the baseline deterministic.",
            ),
            falsifier="The fixture ceases to contain 40 owner questions.",
            evidence=["web/tests/constellation-perf.spec.ts"],
        )
        for index in range(40)
    ]
    return Graph(groups=groups, items=items, owner_questions=questions,
                 vocab=fixture_config().vocab)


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

        # One constellation page serves the periphery, work-queue, and migration
        # baseline specs: the large synthetic graph plus its queue story.
        queue_graph = constellation_fixture()
        queue_graph.items.append(Item(id="story:queue", title="Queue story", status="ready",
                                      group="epic:synthetic-01"))
        queue_graph.active_work = [
            ActiveWork(
                story_id="story:queue", agent="Queue lead", task="Render queue",
                state="active", completed=1, total=2,
                updated_at="2026-12-21T12:10:00Z", stale_at="2026-12-21T14:10:00Z",
                started_at="2026-12-21T12:00:00Z", vendor="claude", model_tier="opus",
                tests_run=7, tests_passed=6, progress_done=1, progress_total=2,
                team_members=[
                    ActiveWorkMember("Queue lead", "claude", "opus"),
                    ActiveWorkMember("UI scout", "codex", "sol"),
                    ActiveWorkMember("Bench", "local", "Qwen 3", True),
                ],
            ),
            ActiveWork(
                story_id="story:queue", agent="Waiting agent", task="Wait",
                state="queued", completed=0, total=0,
                updated_at="2026-12-21T12:10:00Z", stale_at="2026-12-21T14:10:00Z",
            ),
            ActiveWork(
                story_id="story:queue", agent="Solo", task="Review queue",
                state="active", completed=0, total=1,
                updated_at="2026-12-21T12:10:00Z", stale_at="2026-12-21T14:10:00Z",
                started_at="2026-12-21T12:00:00Z", vendor="codex", model_tier="luna",
            ),
        ]
        constellation = render_all(queue_graph, cfg, root, only={"constellation"})[
            "constellation.html"
        ]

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

    # The map page links these beside itself. Without them its start-up error box
    # can stay on screen, depending on which failed request answers last.
    third_party = REPO_ROOT / "src" / "vizzer" / "render" / "constellation" / "third-party"
    for name in ("milkdown.css", "milkdown.js"):
        (output_dir / name).write_bytes((third_party / name).read_bytes())
    (output_dir / "local").mkdir(exist_ok=True)
    (output_dir / "local" / "themes.js").write_text("", encoding="utf-8")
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
    (output_dir / "release-guide.html").write_text(release_migrated, encoding="utf-8")
    (legacy_dir / "agent-ops.html").write_text(agent_ops_legacy, encoding="utf-8")
    (output_dir / "agent-ops.html").write_text(agent_ops, encoding="utf-8")
    (legacy_dir / "agent-ops-empty.html").write_text(agent_ops_empty_legacy, encoding="utf-8")
    (output_dir / "agent-ops-empty.html").write_text(agent_ops_empty, encoding="utf-8")
    (legacy_dir / "agent-ops-unavailable.html").write_text(agent_ops_unavailable_legacy, encoding="utf-8")
    (output_dir / "agent-ops-unavailable.html").write_text(agent_ops_unavailable, encoding="utf-8")
    (legacy_dir / "developer-flow.html").write_text(developer_flow_legacy, encoding="utf-8")
    (output_dir / "developer-flow.html").write_text(developer_flow, encoding="utf-8")
    (output_dir / "constellation.html").write_text(constellation, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
