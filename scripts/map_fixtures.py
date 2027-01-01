#!/usr/bin/env python3
"""Write the two synthetic projects the map page is judged on.

``map-full`` is small and fills every in-app view. ``map-large`` has 1,500
stories, for speed. The engine comes from PYTHONPATH, so the same projects can
be rendered by today's engine and by an earlier one: that is how the React map
is compared with the page it replaces. All content is invented.
"""
from __future__ import annotations

import copy
from dataclasses import replace
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from datetime import datetime, timedelta, timezone

from vizzer import velocity
from vizzer.config import Config, DEFAULTS
from vizzer.model import (
    ActiveWork, ActiveWorkMember, Graph, Group, Item, OwnerDecision, OwnerQuestion,
    OwnerQuestionOption, OwnerQuestionRecommendation, Relation, owner_question_fingerprint,
)
from vizzer.render import render_all
from vizzer.priority import apply_priorities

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


def _story_file(root: Path, index: int) -> str:
    path = Path(f"docs/stories/full-{index:02d}.md")
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(f"""# Full story {index:02d}

## Declared blockers

- Waiting on `tokens` & <paint>

## Next action

Draw **one** line, then stop.

## Owner test list

1. Open the page
2. Read the [notes](full-00.md)

## Acceptance criteria

- It draws
- It saves

## Definition of done

| Check | State |
| --- | --- |
| Drawn | yes |
""", encoding="utf-8")
    return path.as_posix()


def _test_packets(story_id: str) -> list[dict]:
    """One packet a separate reviewer passed, and one still waiting."""
    def packet(ident: str, risk: str, **extra: str) -> tuple[dict, str]:
        fields = {
            "Proposal ID": ident, "Story": story_id, "Test Risk": risk,
            "Goal": f"Prove {ident} draws.", "Selectors": "testDraws", "Bounds": "one run",
            "Evidence": "result file", "Defect": story_id, "Challenge": "it could pass unseen",
            "Opportunity": "add a <negative> check", "Source boundary": "abc123",
            "Falsifiers": "no drawing", "Environment": "local", "Executor": "executor",
        }
        mark = hashlib.sha256(json.dumps(fields, ensure_ascii=False, sort_keys=True,
                                         separators=(",", ":")).encode()).hexdigest()
        lines = ["TEST REVIEW PACKET", *(f"{key}: {value}" for key, value in fields.items()),
                 f"Packet fingerprint: {mark}", *(f"{key}: {value}" for key, value in extra.items())]
        return ({"id": f"discussion-{ident}", "workstreamId": "canvas", "author": "Author",
                 "createdAt": "2026-12-20T12:00:00Z", "body": "\n".join(lines)}, mark)

    passed, mark = packet("packet-1", "B", State="ready", Outcome="pass", Phase="run", Elapsed="3s")
    waiting, _ = packet("packet-2", "C", State="ready", Outcome="pending", Phase="design", Elapsed="0s", Snag="No device & no <time>")
    verdict = {"id": "verdict-1", "workstreamId": "canvas", "author": "Checker",
               "replyTo": passed["id"], "createdAt": "2026-12-20T12:01:00Z",
               "body": "\n".join(["TEST REVIEW VERDICT", "Proposal ID: packet-1", f"Story: {story_id}",
                                  f"Packet fingerprint: {mark}", "Reviewer session: review-1", "Verdict: PASS"])}
    return [passed, verdict, waiting]


def _assessment(established: bool) -> dict:
    names = ("implementation", "verification", "integration", "coordination")
    return {
        "size": {"assessed_band": "M", "normalized_appetite": "S", "uncertainty": "U1",
                 "provenance": "authored", "raw_authored_appetite": "two <days>",
                 "plausible_range": {"min": "S", "max": "L"},
                 "dimensions": {name: {"band": "M", "provenance": "authored"}
                                for name in (names if established else names[:1])},
                 "evidence": ["one & two"], "unknowns": ["how <much>"]},
        "impact": {"structural_target_reach": 2, "immediate_unlock": 1, "frontier_reach": 5,
                   "provenance": "derived"},
        "parallelism": {"classification": "safe", "conflicts": []},
    }


def panel_map(root: Path) -> tuple[Graph, Config]:
    """The full project again, with a story panel that has every kind of section."""
    graph, cfg = full_map(root)
    cfg.data["planning"]["enabled"] = True
    for item in graph.items:
        index = int(item.id[-2:]) if item.id.startswith("story:full-") else None
        if index is not None and index < 6:
            item.source = {"adapter": "spec_tree", "path": _story_file(root, index)}
    items = {item.id: item for item in graph.items}
    items["story:full-02"].status = "in review"
    items["story:full-08"].status = "in review"
    items["story:full-03"].tags = ["ink", "a <tag>"]
    items["story:full-04"].activity = {"commits": 1, "mentions": 2, "last_touched": int(START.timestamp())}
    graph.assessment["items"] = {"story:full-00": _assessment(True), "story:full-01": _assessment(False)}

    two = [OwnerQuestionOption(id="ink", label="Ink <first>", tradeoff="Fast & rough"),
           OwnerQuestionOption(id="wash", label="Wash first", tradeoff="Slow")]
    plan = [{"id": "opens", "action": "Open the page", "expected": "It opens"},
            {"id": "draws", "action": "Draw a line", "expected": "A <line>"}]
    first = _question(10, "story:full-03")
    graph.owner_questions += [
        replace(first, prompt="Ink or wash & why?", options=two, testing_plan=plan,
                recommendation=OwnerQuestionRecommendation("ink", "Quicker <to try>")),
        replace(_question(11, "story:full-08"), problems=["evidence not provided"]),
    ]
    answered = replace(_question(20, "story:full-04"), prompt="Which paper?", options=two)
    planned = replace(_question(21, "story:full-04"), prompt="Which tests?", testing_plan=plan)
    written = replace(_question(22, "story:full-05"), prompt="What name?", options=two)

    def decision(question: OwnerQuestion, revision: int, **extra) -> OwnerDecision:
        return OwnerDecision(question=question, fingerprint=owner_question_fingerprint(question),
                             revision=revision, answered_at="2026-12-19T10:00:00Z",
                             answered_by="Owner", **extra)

    graph.owner_decisions = [
        decision(answered, 4, kind="option", option_id="wash", supersedes=2, comment="Not <sure>",
                 option_comments={"ink": "Too quick"},
                 superseded=[{"revision": 2, "choice": "Ink <first>", "answeredAt": "2026-12-18T10:00:00Z",
                              "answeredBy": "Owner"}]),
        decision(planned, 5, kind="option", option_id="continue", included_case_ids=["draws"]),
        decision(written, 6, kind="freeform", text="Call it **Paper** & <ink>"),
    ]
    graph.workstreams["discussions"] += _test_packets("story:full-02")
    graph.active_work.append(ActiveWork(
        story_id="story:full-06", agent="Blocked agent", task="Wait for <paint>", state="blocked",
        completed=2, total=5, checkpoint="Half done", blocked_by=["story:full-01"],
        updated_at="2026-12-21T12:10:00Z", stale_at="2026-12-21T14:10:00Z"))
    return graph, cfg


def rail_map(root: Path) -> tuple[Graph, Config]:
    """A compact, served-map fixture for the React rail contract.

    It deliberately has both a configured cluster level and a second authored
    facet.  The production page has to keep both ways of finding the same work
    legible; a one-level fixture makes that regression invisible.
    """
    cfg = _config("rail fixture")
    cfg.data["project"]["id"] = "rail-fixture"
    cfg.data["planning"]["enabled"] = True
    cfg.data["priority"].update({
        "enabled": True,
        "limit": 20,
        "target_items": ["story:field-03", "story:desk-01"],
    })
    cfg.data["sources"]["spec_tree"].update({
        "levels": ["platform", "capability", "epic"],
        "cluster_level": "capability",
    })
    cfg.data["area"] = [
        {"id": "platform", "title": "Platform", "facet": "platform",
         "values": ["desk", "field"]},
        {"id": "audience", "title": "Audience", "facet": "audience",
         "values": ["desk", "field"]},
    ]
    groups = [
        Group(id="platform:desk", kind="platform", title="Desk"),
        Group(id="platform:field", kind="platform", title="Field"),
        Group(id="capability:desk/notes", kind="capability", title="Notes", parent="platform:desk"),
        Group(id="capability:field/notes", kind="capability", title="Notes", parent="platform:field"),
        Group(id="capability:desk/archive", kind="capability", title="Archive", parent="platform:desk"),
        Group(id="epic:desk/notes/capture", kind="epic", title="Capture", parent="capability:desk/notes"),
        Group(id="epic:field/notes/capture", kind="epic", title="Capture", parent="capability:field/notes"),
        Group(id="epic:desk/archive/index", kind="epic", title="Index", parent="capability:desk/archive"),
        Group(id="foundation:record", kind="foundation", title="Record"),
    ]
    stories = [
        ("story:field-01", "Field note one", "ready", "epic:field/notes/capture", "field"),
        ("story:field-02", "Field note two", "building", "epic:field/notes/capture", "field"),
        ("story:field-03", "Field note three", "ready", "epic:field/notes/capture", "field"),
        ("story:field-04", "Field note four", "shipped", "epic:field/notes/capture", "field"),
        ("story:desk-01", "Desk note one", "specced", "epic:desk/notes/capture", "desk"),
        ("story:desk-02", "Desk note two", "bug-gap", "epic:desk/notes/capture", "desk"),
        ("story:desk-03", "Desk note three", "shipped", "epic:desk/notes/capture", "desk"),
        ("story:archive-01", "Archive index", "ready", "epic:desk/archive/index", "desk"),
    ]
    items = [Item(id=ident, title=title, status=status, group=group,
                  facets={"platform": ["field" if group.startswith("epic:field") else "desk"],
                          "audience": [audience]}, one_liner=f"Neutral fixture row: {title}.",
                  deps=["story:field-01"] if ident == "story:field-03" else [],
                  source={"adapter": "spec_tree", "path": "spec/stories/field-01.md"}
                  if ident == "story:field-01" else {})
             for ident, title, status, group, audience in stories]
    items.append(Item(id="story:record-guide", title="Record guide", status="ready",
                      group="foundation:record", facets={"audience": ["desk"]},
                      one_liner="Neutral foundational fixture row."))
    graph = Graph(groups=groups, items=items, vocab=cfg.vocab)
    (root / "vizzer").mkdir(exist_ok=True)
    (root / "vizzer" / "feedback-ledger.json").write_text(json.dumps({
        "schema": 1,
        "entries": [{"id": "notes:rail", "source": "notes", "sourceId": "rail", "captured": "2026-12-21"}],
        "drafts": [{"item": "notes:rail", "capability": "notes", "verdict": "fits",
                    "clause": "fixture", "spec": "defect", "reason": "Neutral fixture feedback",
                    "summary": "Feedback for the rail", "by": "fixture", "drafted": "2026-12-21T12:00:00Z"}],
        "rulings": [{"item": "notes:rail", "ruling": "accept", "by": "fixture",
                     "ruled": "2026-12-21T12:00:00Z", "proposal": "fp-1234abcd", "kind": "story"}],
    }), encoding="utf-8")
    apply_priorities(graph, cfg, root)
    return graph, cfg


def top_map(root: Path) -> tuple[Graph, Config]:
    """The panel's project again, with everything the top bar and the boxes around the map can show."""
    graph, cfg = panel_map(root)
    cfg.data["project"]["id"] = "top-fixture"
    cfg.data["session_history"]["enabled"] = True
    graph.active_work += [
        ActiveWork(story_id="story:full-07", agent="Lead", task="Ink the <edge>", state="active",
                   completed=1, total=4, checkpoint="Started", started_at="2026-12-23T11:15:00Z",
                   updated_at="2026-12-23T11:50:00Z", stale_at="2026-12-23T14:10:00Z", vendor="claude",
                   model_tier="opus", tests_run=7, tests_passed=6, progress_done=1, progress_total=4,
                   team_members=[ActiveWorkMember("Lead", "claude", "opus"), ActiveWorkMember("Scout <two>", "codex", "sol"),
                                 ActiveWorkMember("Bench", "local", "Qwen 3", True)]),
        ActiveWork(story_id="story:full-05", agent="Second", task="Pick paper", state="active", completed=0, total=1,
                   started_at="2026-12-23T11:30:00Z", updated_at="2026-12-23T11:45:00Z", stale_at="2026-12-23T14:10:00Z"),
        ActiveWork(story_id="story:full-02", agent="Next", task="Wait", state="queued", completed=0, total=0,
                   updated_at="2026-12-23T11:40:00Z", stale_at="2026-12-23T14:10:00Z"),
    ]
    return graph, cfg


def forest_map(root: Path) -> tuple[Graph, Config]:
    """Seven capabilities whose stories are finished, open and waiting, with every awkward dependency."""
    cfg = _config("forest fixture")
    cfg.data["project"]["id"] = "forest-fixture"
    names = ("Reading room", "Lending", "Catalogue", "Reservations", "Events", "Children's corner", "Archive")
    groups, items = [], []
    for place, name in enumerate(names):
        slug = name.lower().replace("'", "").replace(" ", "-")
        groups.append(Group(id=f"capability:{slug}", kind="capability", title=name))
        epics = 1 + place % 3
        # Two epics of one capability share a title on purpose.
        groups += [Group(id=f"epic:{slug}-{epic}", kind="epic", parent=f"capability:{slug}",
                         title=f"{name} basics" if epic < 2 else f"{name} extras") for epic in range(epics)]
        for index in range(5 + place * 2):
            before = f"story:{slug}-{index - epics:02d}"
            items.append(Item(
                id=f"story:{slug}-{index:02d}", title=f"{name} story {index:02d}",
                status="shipped" if index < 2 + place else ("ready", "specced", "building")[index % 3],
                release=f"R{index % 4}", group=f"epic:{slug}-{index % epics}",
                deps=[before] if index >= epics and index % 4 else []))
    by_id = {item.id: item for item in items}
    by_id["story:lending-05"].deps = ["story:lending-05"]
    by_id["story:lending-06"].deps = ["story:nowhere"]
    by_id["story:archive-15"].deps = ["story:archive-16"]
    by_id["story:archive-16"].deps = ["story:archive-15"]
    items.append(Item(id="doc:rules", title="House rules", status="unknown", role="reference",
                      source={"adapter": "docs", "path": "docs/rules.md"}))
    return Graph(groups=groups, items=items, vocab=cfg.vocab), cfg


def garden_map(root: Path) -> tuple[Graph, Config]:
    """The forest's stories with sizes from 1 to 5, some not estimated, and needs that cross capabilities."""
    graph, cfg = forest_map(root)
    cfg.data["project"]["name"] = "garden fixture"
    cfg.data["project"]["id"] = "garden-fixture"
    stories = [item for item in graph.items if item.id.startswith("story:")]
    for item in stories:
        if item.group.startswith("epic:events"):
            item.status = "shipped"
    by_id = {item.id: item for item in stories}
    by_id["story:lending-06"].deps = ["story:catalogue-00", "story:catalogue-08", "story:archive-12"]
    by_id["story:reading-room-04"].deps = ["story:catalogue-00"]
    unfinished = [item.id for item in stories if item.status != "shipped"]
    graph.sizes = {"items": {item_id: {"size": place % 5 + 1} for place, item_id in enumerate(unfinished) if place % 4}}
    graph.sizes["items"][unfinished[0]] = {"size": None}
    return graph, cfg


def flat_map(root: Path) -> tuple[Graph, Config]:
    """Twelve stories and no groups."""
    cfg = _config("flat fixture")
    items = [Item(id=f"story:flat-{index:02d}", title=f"Flat story {index:02d}", status=STATUSES[index % 5],
                  deps=[f"story:flat-{index - 1:02d}"] if index % 3 else []) for index in range(12)]
    return Graph(items=items, groups=[], vocab=cfg.vocab), cfg


def empty_map(root: Path) -> tuple[Graph, Config]:
    cfg = _config("empty fixture")
    return Graph(items=[], groups=[], vocab=cfg.vocab), cfg


FIXTURES = {
    "map-full.html": full_map,
    "map-panel.html": panel_map,
    "map-rail.html": rail_map,
    "map-top.html": top_map,
    "map-forest.html": forest_map,
    "map-garden.html": garden_map,
    "map-flat.html": flat_map,
    "map-empty.html": empty_map,
    "constellation.html": large_map,
}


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
