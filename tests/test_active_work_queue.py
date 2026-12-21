"""Contract tests for the global active-work queue feed and payload."""
from __future__ import annotations

import json

from vizzer.activity import load_active_work
from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import ActiveWork, ActiveWorkMember, Graph, Item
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


def test_graph_round_trip_renders_team_queue(tmp_path):
    """Persisted teams remain typed when a saved graph is rendered."""
    graph = _graph()
    graph.active_work = [ActiveWork(
        story_id="story:queue", agent="Queue lead", task="Render queue",
        state="active", completed=0, total=1,
        updated_at="2026-12-21T12:10:00Z", stale_at="2026-12-21T14:10:00Z",
        team_members=[ActiveWorkMember(
            name="Queue lead", vendor="codex", model_tier="luna",
        )],
    )]

    restored = Graph.from_dict(graph.to_dict())
    html = render_all(restored, _cfg(), tmp_path, only={"constellation"})[
        "constellation.html"
    ]

    assert '"name":"Queue lead"' in html


def test_malformed_optional_queue_fields_warn_and_keep_records(tmp_path):
    """Optional queue telemetry must degrade independently of the work record."""
    optional_fields = [
        ("startedAt", "not-a-timestamp", "startedAt"),
        ("teamMembers", "not-an-array", "teamMembers"),
        ("vendor", "other", "vendor"),
        ("modelTier", "", "modelTier"),
        ("local", "yes", "local"),
        ("tests", {"run": "seven", "passed": 0}, "tests"),
        ("progress", {"done": 2, "total": 1}, "progress"),
    ]
    for field, malformed, warning_fragment in optional_fields:
        root = tmp_path / field
        root.mkdir()
        _write_feed(root, [{
            "storyId": "story:queue", "agent": "Queue lead", "task": field,
            "state": "active", "updatedAt": "2026-12-21T12:10:00Z",
            "checkpoints": {"completed": 0, "total": 1}, field: malformed,
        }])
        graph = _graph()

        warnings = load_active_work(graph, _cfg(), root)

        assert [work.task for work in graph.active_work] == [field]
        assert any(warning_fragment in warning for warning in warnings)
