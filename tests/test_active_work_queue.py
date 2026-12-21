"""Contract tests for the global active-work queue feed and payload."""
from __future__ import annotations

import json

from vizzer.activity import load_active_work
from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import Graph, Item
from vizzer.render import render_all


def _cfg():
    return Config(data=deep_merge(DEFAULTS, {"activity": {
        "path": "vizzer/active-work.json",
    }}))


def _graph():
    return Graph(items=[Item(id="story:queue", title="Build the active queue")])


def _write_feed(tmp_path, work):
    path = tmp_path / "vizzer" / "active-work.json"
    path.parent.mkdir()
    path.write_text(json.dumps({"schema": 1, "work": work}), encoding="utf-8")


def test_feed_reads_team_vendor_tier_tests_and_progress(tmp_path):
    _write_feed(tmp_path, [{
        "storyId": "story:queue", "agent": "Queue lead", "task": "Render queue",
        "state": "active", "updatedAt": "2026-12-21T12:10:00Z",
        "startedAt": "2026-12-21T12:00:00Z",
        "checkpoints": {"completed": 1, "total": 4},
        "teamMembers": [
            {"name": "Queue lead", "vendor": "claude", "modelTier": "opus"},
            {"name": "UI scout", "vendor": "codex", "modelTier": "sol"},
            {"name": "Bench", "vendor": "local", "modelTier": "Qwen 3", "local": True},
        ],
        "vendor": "claude", "modelTier": "opus",
        "tests": {"run": 7, "passed": 6},
        "progress": {"done": 2, "total": 5},
    }])
    graph = _graph()

    assert load_active_work(graph, _cfg(), tmp_path) == []
    work = graph.active_work[0]
    assert [(member.name, member.vendor, member.model_tier, member.local)
            for member in work.team_members] == [
                ("Queue lead", "claude", "opus", False),
                ("UI scout", "codex", "sol", False),
                ("Bench", "local", "Qwen 3", True),
            ]
    assert (work.vendor, work.model_tier, work.tests_run, work.tests_passed) == (
        "claude", "opus", 7, 6,
    )
    assert (work.progress_done, work.progress_total) == (2, 5)

    html = render_all(graph, _cfg(), tmp_path, only={"constellation"})[
        "constellation.html"
    ]
    assert '"team"' in html and '"testsRun":7' in html
    assert '"progressDone":2' in html and '"tier":"opus"' in html


def test_record_without_optional_fields_still_shows(tmp_path):
    _write_feed(tmp_path, [{
        "storyId": "story:queue", "agent": "Waiting agent", "task": "Wait",
        "state": "queued", "updatedAt": "2026-12-21T12:10:00Z",
        "checkpoints": {"completed": 0, "total": 0},
        # Malformed optional metadata warns but does not discard this record.
        "vendor": "other", "tests": {"run": "seven", "passed": 9},
    }])
    graph = _graph()

    warnings = load_active_work(graph, _cfg(), tmp_path)

    assert [(work.agent, work.state) for work in graph.active_work] == [
        ("Waiting agent", "queued"),
    ]
    assert any("vendor" in warning for warning in warnings)
    assert any("tests" in warning for warning in warnings)
