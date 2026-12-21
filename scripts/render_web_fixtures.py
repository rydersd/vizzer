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
        legacy = render_legacy(graph, cfg, root)["vision.html"]
        migrated = render(graph, cfg, root)["vision.html"]

    (legacy_dir / "vision.html").write_text(legacy, encoding="utf-8")
    (output_dir / "vision.html").write_text(migrated, encoding="utf-8")
    constellation = render_all(constellation_fixture(), cfg, root, only={"constellation"})
    (output_dir / "constellation.html").write_text(
        constellation["constellation.html"], encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
