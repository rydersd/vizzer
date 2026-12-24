#!/usr/bin/env python3
"""Write the two synthetic projects the map page is judged on.

``map-full`` is small and fills every in-app view. ``map-large`` has 1,500
stories, for speed. The engine comes from PYTHONPATH, so the same projects can
be rendered by today's engine and by an earlier one: that is how the React map
is compared with the page it replaces. All content is invented.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path
import sys
import tempfile
from datetime import datetime, timedelta, timezone

from vizzer import velocity
from vizzer.config import Config, DEFAULTS
from vizzer.model import (
    ActiveWork, ActiveWorkMember, Graph, Group, Item, OwnerQuestion,
    OwnerQuestionOption, OwnerQuestionRecommendation, Relation,
)
from vizzer.render import render_all

STATUSES = ("specced", "ready", "building", "shipped", "bug-gap")
START = datetime(2026, 12, 1, 9, tzinfo=timezone.utc)


def _question(index: int, story_id: str) -> OwnerQuestion:
    return OwnerQuestion(
        id=f"question:synthetic-{index:02d}", story_id=story_id, owner="Synthetic owner",
        prompt=f"Choose deterministic synthetic option {index:02d}?",
        options=[OwnerQuestionOption(id="continue", label="Continue", tradeoff="Stable fixture")],
        recommendation=OwnerQuestionRecommendation(
            option_id="continue", rationale="Keep the baseline deterministic."),
        falsifier="The fixture loses its owner questions.",
        evidence=["web/tests/constellation-perf.spec.ts"],
    )


def _queue_work() -> list[ActiveWork]:
    common = {"updated_at": "2026-12-21T12:10:00Z", "stale_at": "2026-12-21T14:10:00Z"}
    return [
        ActiveWork(
            story_id="story:queue", agent="Queue lead", task="Render queue", state="active",
            completed=1, total=2, started_at="2026-12-21T12:00:00Z", vendor="claude",
            model_tier="opus", tests_run=7, tests_passed=6, progress_done=1, progress_total=2,
            team_members=[ActiveWorkMember("Queue lead", "claude", "opus"),
                          ActiveWorkMember("UI scout", "codex", "sol"),
                          ActiveWorkMember("Bench", "local", "Qwen 3", True)], **common),
        ActiveWork(story_id="story:queue", agent="Waiting agent", task="Wait", state="queued",
                   completed=0, total=0, **common),
        ActiveWork(story_id="story:queue", agent="Solo", task="Review queue", state="active",
                   completed=0, total=1, started_at="2026-12-21T12:00:00Z", vendor="codex",
                   model_tier="luna", **common),
    ]


def _config(name: str) -> Config:
    data = copy.deepcopy(DEFAULTS)
    data["project"]["name"] = name
    data["vision"]["path"] = "VISION.md"
    data["agent_ops"] = {"enabled": True, "ledger_path": "ops/lanes.jsonl"}
    data["feedback_source"] = [{"id": "notes", "adapter": "manual"}]
    data["sources"]["spec_tree"]["glob"] = "spec/stories/*.md"
    return Config(data=data)


def large_map(root: Path) -> tuple[Graph, Config]:
    """1,500 stories, 25 capabilities, 40 questions, and a dependency triangle."""
    cfg = _config("fixture")
    groups = []
    for capability in range(25):
        cap_id = f"capability:synthetic-{capability:02d}"
        groups += [
            Group(id=cap_id, kind="capability", title=f"Synthetic capability {capability:02d}"),
            Group(id=f"epic:synthetic-{capability:02d}", kind="epic",
                  title=f"Synthetic epic {capability:02d}", parent=cap_id),
        ]
    items = [
        Item(id="story:external-root", title="Synthetic external root", status="ready",
             group="epic:synthetic-01"),
        Item(id="story:external-mid", title="Synthetic external prerequisite", status="building",
             group="epic:synthetic-01", deps=["story:external-root"]),
        Item(id="story:focus-target", title="Focus target", status="ready",
             group="epic:synthetic-00", deps=["story:external-mid"]),
    ]
    items += [
        Item(id=f"story:synthetic-{index:04d}", title=f"Synthetic story {index:04d}",
             status=STATUSES[index % 5], release=f"R{index % 4}",
             group=f"epic:synthetic-{index % 25:02d}",
             deps=([f"story:synthetic-{index - 1:04d}"] if index and index % 3 == 0 else []),
             one_liner=f"Deterministic synthetic fixture row {index:04d}.")
        for index in range(1497)
    ]
    items.append(Item(id="story:queue", title="Queue story", status="ready",
                      group="epic:synthetic-01"))
    return Graph(
        groups=groups, items=items, active_work=_queue_work(), vocab=cfg.vocab,
        owner_questions=[_question(i, f"story:synthetic-{i:04d}") for i in range(40)],
    ), cfg


def _workstreams() -> dict:
    def stream(ident, title, status, stories, completed, total, **extra):
        return {"id": ident, "title": title, "objective": f"Ship {title.lower()} <safely>",
                "status": status, "lead": "Lead agent", "reviewer": "Reviewer agent",
                "storyIds": stories, "dependsOn": [], "allowedPaths": [f"src/{ident}"],
                "sharedPaths": [], "checkpoint": "Tests green", "completed": completed,
                "total": total, **extra}

    def session(ident, workstream, state, expires):
        return {"id": ident, "actor": ident.title(), "model": "model-x", "role": "lead",
                "workstreamId": workstream, "state": state, "branch": f"work/{ident}",
                "worktree": ident, "startedAt": "2026-12-21T09:00:00Z",
                "heartbeatAt": "2026-12-21T09:50:00Z", "leaseExpiresAt": expires,
                "stoppedAt": None, "fresh": state == "active"}

    return {
        "schema": 1, "revision": 4, "runtimeRevision": 9, "asOf": "2026-12-21T10:00:00Z",
        "workstreams": [
            stream("canvas", "Canvas", "active", ["story:full-02", "story:full-07"], 1, 2,
                   sharedPaths=["src/shared"]),
            stream("tokens", "Tokens", "planned", ["story:full-03"], 0, 0, dependsOn=["canvas"]),
            stream("research", "Research", "paused", [], 3, 4),
        ],
        "discussions": [{
            "id": f"note-{index}", "workstreamId": "canvas", "author": f"Peer {index}",
            "kind": "escalation" if index == 9 else "comment", "scope": "product",
            "body": f"Peer note {index} & <context>", "createdAt": "2026-12-21T09:00:00Z",
            "replyTo": None, "ownerQuestionId": "question:synthetic-00" if index == 9 else None,
        } for index in range(10)],
        "sessions": [session("alpha", "canvas", "active", "2099-01-01T00:00:00Z"),
                     session("bravo", "canvas", "active", "2026-01-01T00:00:00Z"),
                     session("carol", "tokens", "stopped", "2099-01-01T00:00:00Z")],
        "collisions": [{"kind": "shared-path", "workstreams": ["canvas", "tokens"],
                        "values": ["src/shared"]}],
    }


def _velocity_evidence(root: Path) -> dict:
    """Twelve days of lifecycle events, merges, owner builds and declared spend."""
    arrow = " \u2192 "
    history = {}
    for index in range(12):
        begun = START + timedelta(days=index, hours=1)
        events = [{"at": begun.strftime("%Y-%m-%dT%H:%M:%SZ"), "kind": "lifecycle",
                   "detail": f"ready{arrow}building"}]
        if index < 8:
            ended = begun + timedelta(days=1 + index % 3)
            events.append({"at": ended.strftime("%Y-%m-%dT%H:%M:%SZ"), "kind": "lifecycle",
                           "detail": f"building{arrow}shipped"})
        history[f"story:full-{index:02d}"] = {
            "status": "shipped" if index < 8 else "building", "events": events}
    (root / "vizzer").mkdir(exist_ok=True)
    (root / "vizzer/velocity-merges.json").write_text(velocity.merge_ledger_text(
        [velocity.Merge(100 + n, START + timedelta(days=n % 12, hours=3), n % 3 != 0)
         for n in range(20)], "fixture/main"), encoding="utf-8")
    (root / "vizzer/velocity-log.jsonl").write_text("".join(
        json.dumps({"date": (START + timedelta(days=n)).strftime("%Y-%m-%d"),
                    "host": "studio" if n < 6 else "laptop", "tokens_m": 1.5 + n}) + "\n"
        for n in range(0, 12, 2)), encoding="utf-8")
    (root / "vizzer/owner-builds.jsonl").write_text("".join(
        json.dumps({"at": (START + timedelta(days=n)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "build": f"b{n}", "sha": f"{n:07x}"}) + "\n" for n in range(4, 12)), encoding="utf-8")
    return {"updatedAt": "2026-12-13T12:00:00Z", "items": history}


def full_map(root: Path) -> tuple[Graph, Config]:
    """A small project with something to show in every in-app view."""
    cfg = _config("full fixture")
    cfg.data["render"]["project_documents"] = ["docs/spec.md", "docs/changes.md"]
    cfg.data["render"]["recommended"] = ["story:full-01"]
    cfg.data["radar"]["enabled"] = True
    cfg.data["velocity"].update({"window_days": 10, "rolling_days": 4})
    cfg.data["source_area"] = [{"id": "spec", "title": "Spec", "role": "delivery",
                                "path": "docs", "adapter": "spec_tree"}]
    groups = [
        Group(id="foundation:one-truth", kind="foundation", title="One source of truth",
              meta={"source": {"path": "docs/one-truth.md"}, "summary": "Every view reads <one> graph."}),
    ]
    for name in ("drawing", "colour", "export"):
        groups += [
            Group(id=f"capability:{name}", kind="capability", title=name.title(),
                  meta={"source": {"path": f"docs/{name}.md"}, "summary": f"{name.title()} & its limits."}),
            Group(id=f"epic:{name}-core", kind="epic", title=f"{name.title()} core",
                  parent=f"capability:{name}"),
            Group(id=f"epic:{name}-deep", kind="epic", title=f"{name.title()} deep",
                  parent=f"epic:{name}-core"),
        ]
    names = ("drawing", "colour", "export")
    items = []
    for index in range(36):
        name = names[index % 3]
        items.append(Item(
            id=f"story:full-{index:02d}", title=f"Full story {index:02d} <{name}> & more",
            status=(*STATUSES, "parked", "idea")[index % 7],
            release=(None, "R0", "R1", "R2", "R3")[index % 5],
            group=None if index % 12 == 11 else f"epic:{name}-{'deep' if index % 2 else 'core'}",
            deps=[f"story:full-{index - 1:02d}"] if index % 4 == 3 else [],
            relations=[Relation("revises", "story:full-00")] if index == 5 else [],
            facets={"capability": [name, "cross-cutting"]} if index % 6 == 0 else {},
            one_liner=f"Row {index:02d}.",
            activity=({"last_touched": int((START + timedelta(days=index)).timestamp())}
                      if index % 3 else {}),
        ))
    items += [Item(id=f"doc:{name}", title=f"Project {name}", status="unknown", role="reference",
                   source={"adapter": "docs", "path": f"docs/{name}.md"})
              for name in ("spec", "changes")]
    items += [
        Item(id="evidence:run", title="Test run", status="shipped", role="evidence"),
        Item(id="decision:one", title="Chosen course", status="ready", role="decision"),
        Item(id="story:queue", title="Queue story", status="ready", group="epic:drawing-core"),
    ]
    graph = Graph(
        groups=groups, items=items, active_work=_queue_work(), vocab=cfg.vocab,
        owner_questions=[_question(i, f"story:full-{i * 3:02d}") for i in range(4)],
        workstreams=_workstreams(), progress_history=_velocity_evidence(root),
        assessment={"schema": 1, "method": "fixture", "items": {}, "portfolio": {
            "small": ["story:full-01", "story:full-08"], "anchors": ["story:full-02"],
            "defects": ["story:full-04"], "questions": ["story:full-00", "story:full-03"],
            "occupied": ["story:queue"], "blocked": ["story:full-07", "story:unknown"],
        }},
    )
    (root / "vizzer/journeys.json").write_text(json.dumps([{
        "id": f"route-{route}", "title": f"Route {route} < done", "goal": "Reach the outcome",
        "steps": [{
            "id": f"step-{step}", "action": f"Do step {step}", "task": f"Build step {step}",
            "outcome": f"Outcome {step}", "how": "Select <this> & go",
            "checks": [{"name": "Covered", "story": "story:full-03"},
                       {"name": "Claimed", "story": "story:full-10", "verify": "Look closely"},
                       {"name": "Open", "story": "story:full-01"},
                       {"name": "Missing", "story": "story:nowhere"}],
        } for step in range(1, 4)],
    } for route in ("one", "two")]), encoding="utf-8")
    return graph, cfg


FIXTURES = {"map-full.html": full_map, "constellation.html": large_map}


def main() -> int:
    output = Path(sys.argv[1])
    output.mkdir(parents=True, exist_ok=True)
    for name, build in FIXTURES.items():
        with tempfile.TemporaryDirectory(prefix="vizzer-map-fixture-") as temporary:
            root = Path(temporary)
            graph, cfg = build(root)
            page = render_all(graph, cfg, root, only={"constellation"})["constellation.html"]
        (output / name).write_text(page, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
