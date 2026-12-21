#!/usr/bin/env python3
"""Render deterministic legacy and React browser fixtures."""
from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path
import sys
import tempfile


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from vizzer.config import Config, DEFAULTS  # noqa: E402
from vizzer.model import Graph  # noqa: E402
from vizzer.render.agent_ops import render as render_agent_ops, render_legacy as render_agent_ops_legacy  # noqa: E402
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
    data["sources"]["spec_tree"]["glob"] = "spec/stories/*.md"
    return Config(data=data)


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
        legacy = render_legacy(graph, cfg, root)["vision.html"]
        migrated = render(graph, cfg, root)["vision.html"]
        agent_ops_legacy = render_agent_ops_legacy(graph, cfg, root)["agent-ops.html"]
        agent_ops = render_agent_ops(graph, cfg, root)["agent-ops.html"]
        ledger.write_text("", encoding="utf-8")
        agent_ops_empty_legacy = render_agent_ops_legacy(graph, cfg, root)["agent-ops.html"]
        agent_ops_empty = render_agent_ops(graph, cfg, root)["agent-ops.html"]
        ledger.write_text("\n", encoding="utf-8")
        agent_ops_unavailable_legacy = render_agent_ops_legacy(graph, cfg, root)["agent-ops.html"]
        agent_ops_unavailable = render_agent_ops(graph, cfg, root)["agent-ops.html"]

    (legacy_dir / "vision.html").write_text(legacy, encoding="utf-8")
    (output_dir / "vision.html").write_text(migrated, encoding="utf-8")
    (legacy_dir / "agent-ops.html").write_text(agent_ops_legacy, encoding="utf-8")
    (output_dir / "agent-ops.html").write_text(agent_ops, encoding="utf-8")
    (legacy_dir / "agent-ops-empty.html").write_text(agent_ops_empty_legacy, encoding="utf-8")
    (output_dir / "agent-ops-empty.html").write_text(agent_ops_empty, encoding="utf-8")
    (legacy_dir / "agent-ops-unavailable.html").write_text(agent_ops_unavailable_legacy, encoding="utf-8")
    (output_dir / "agent-ops-unavailable.html").write_text(agent_ops_unavailable, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
