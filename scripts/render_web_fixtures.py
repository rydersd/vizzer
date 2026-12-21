#!/usr/bin/env python3
"""Render deterministic legacy and React browser fixtures."""
from __future__ import annotations

import argparse
import copy
from pathlib import Path
import subprocess
import sys
import tempfile


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from vizzer.config import Config, DEFAULTS  # noqa: E402
from vizzer.model import ActiveWork, ActiveWorkMember, Graph, Group, Item  # noqa: E402
from vizzer import radar as radar_engine  # noqa: E402
from vizzer.release_guide import record_staged  # noqa: E402
from vizzer.render.radar import render as render_radar, render_legacy as render_radar_legacy  # noqa: E402
from vizzer.render.release_guide import render as render_release_guide  # noqa: E402
from vizzer.render.release_guide import render_legacy as render_release_guide_legacy  # noqa: E402
from vizzer.render.story_map import render as render_story_map  # noqa: E402
from vizzer.render.story_map import render_legacy as render_story_map_legacy  # noqa: E402
from vizzer.render import render_all  # noqa: E402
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
    return Config(data=data)


def constellation_fixture() -> Graph:
    """A 400+ Story graph whose focused Story has two outside prerequisites."""
    groups = [
        Group(id="capability:focus", kind="capability", title="Focus"),
        Group(id="epic:focus", kind="epic", title="Focused epic", parent="capability:focus"),
        Group(id="capability:outside", kind="capability", title="Outside"),
        Group(id="epic:outside", kind="epic", title="Outside epic", parent="capability:outside"),
    ]
    items = [
        Item(id="story:external-root", title="External root", status="ready", group="epic:outside"),
        Item(id="story:external-mid", title="External prerequisite", status="building",
             group="epic:outside", deps=["story:external-root"]),
        Item(id="story:focus-target", title="Focus target", status="ready", group="epic:focus",
             deps=["story:external-mid"]),
    ]
    items.extend(
        Item(id=f"story:fixture-{index}", title=f"Fixture story {index}", status="ready",
             group="epic:focus" if index % 2 else "epic:outside")
        for index in range(400)
    )
    return Graph(groups=groups, items=items, vocab=fixture_config().vocab)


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

        # One constellation page serves the periphery and work-queue specs: the
        # 403-Story periphery fixture plus the queue Story its feed records point at.
        queue_graph = constellation_fixture()
        queue_graph.items.append(Item(id="story:queue", title="Queue story", status="ready",
                                      group="epic:outside"))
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

    radar_legacy, radar_migrated = render_radar_fixture()

    (legacy_dir / "vision.html").write_text(legacy, encoding="utf-8")
    (output_dir / "vision.html").write_text(migrated, encoding="utf-8")
    (legacy_dir / "radar.html").write_text(radar_legacy, encoding="utf-8")
    (output_dir / "radar.html").write_text(radar_migrated, encoding="utf-8")
    (legacy_dir / "story-map.html").write_text(legacy_story_map, encoding="utf-8")
    (output_dir / "story-map.html").write_text(migrated_story_map, encoding="utf-8")
    (legacy_dir / "release-guide.html").write_text(release_legacy, encoding="utf-8")
    (output_dir / "release-guide.html").write_text(release_migrated, encoding="utf-8")
    (output_dir / "constellation.html").write_text(constellation, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
