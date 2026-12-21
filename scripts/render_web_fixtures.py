#!/usr/bin/env python3
"""Render deterministic legacy and React browser fixtures."""
from __future__ import annotations

import argparse
import copy
from pathlib import Path
import sys
import tempfile


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from vizzer.config import Config, DEFAULTS  # noqa: E402
from vizzer.model import Graph, Item  # noqa: E402
from vizzer.render.story_map import render as render_story_map  # noqa: E402
from vizzer.render.story_map import render_legacy as render_story_map_legacy  # noqa: E402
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
        legacy = render_legacy(graph, cfg, root)["vision.html"]
        migrated = render(graph, cfg, root)["vision.html"]
        legacy_story_map = render_story_map_legacy(story_graph, story_cfg, root)["story-map.html"]
        migrated_story_map = render_story_map(story_graph, story_cfg, root)["story-map.html"]

    (legacy_dir / "vision.html").write_text(legacy, encoding="utf-8")
    (output_dir / "vision.html").write_text(migrated, encoding="utf-8")
    (legacy_dir / "story-map.html").write_text(legacy_story_map, encoding="utf-8")
    (output_dir / "story-map.html").write_text(migrated_story_map, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
