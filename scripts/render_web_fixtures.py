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
from vizzer.model import Graph, Group, Item  # noqa: E402
from vizzer.release_guide import record_staged  # noqa: E402
from vizzer.render.release_guide import render as render_release_guide  # noqa: E402
from vizzer.render.release_guide import render_legacy as render_release_guide_legacy  # noqa: E402
from vizzer.render.vision import render as render_vision  # noqa: E402
from vizzer.render.vision import render_legacy as render_vision_legacy  # noqa: E402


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
    with tempfile.TemporaryDirectory(prefix="vizzer-vision-source-") as source:
        root = Path(source)
        (root / "VISION.md").write_text(VISION_FIXTURE, encoding="utf-8")
        (root / "stories").mkdir()
        (root / "stories" / "ink-pass.md").write_text(
            "## Acceptance\n\n- The ink line follows the pen without lag.\n",
            encoding="utf-8",
        )
        legacy = render_vision_legacy(graph, cfg, root)["vision.html"]
        migrated = render_vision(graph, cfg, root)["vision.html"]

        release_graph, release_cfg = release_guide_fixture()
        record_staged(release_cfg, root, {
            "story": "story:ink-pass", "release": "R1", "planId": "ink-review",
            "rowId": "ink-row", "launchId": "ink-review--ink-row--20261220T100000Z-fixture",
            "stagedAt": "2026-12-20T10:00:00Z",
            "build": {"id": "fixture-build-42", "branch": "main"},
        })
        release_legacy = render_release_guide_legacy(release_graph, release_cfg, root)["release-guide.html"]
        release_migrated = render_release_guide(release_graph, release_cfg, root)["release-guide.html"]

    (legacy_dir / "vision.html").write_text(legacy, encoding="utf-8")
    (output_dir / "vision.html").write_text(migrated, encoding="utf-8")
    (legacy_dir / "release-guide.html").write_text(release_legacy, encoding="utf-8")
    (output_dir / "release-guide.html").write_text(release_migrated, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
