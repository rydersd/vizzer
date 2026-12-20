"""Persisted project-level friction signals."""
from __future__ import annotations

import json
import os
import stat
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from statistics import median

from .config import Config
from .model import Graph
from .question_aging import _raised_at, raised_at_overrides
from .question_answers import read_answers
from .render.velocity import _history
from .review_contract import ReviewContractError, plan_fingerprint, validate_run_ledger
from .review_service import (
    ReviewServiceError,
    _load_ledger,
    _regular_json,
    load_review_plans,
    review_paths,
)
from .session_touches import read_session_touches
from .velocity import Transition, lifecycle_transitions, parse_stamp, read_merge_ledger


_DAY = 24 * 60 * 60
_MAX_ATTEMPTS_BYTES = 32 * 1024 * 1024


def _rounded(value: float) -> float:
    return round(value, 1)


def _number(value: float | int) -> str:
    """Use compact numbers in human-readable detail without hiding fractions."""
    return str(int(value)) if float(value).is_integer() else str(value)


def _building_dwell(transitions: list[Transition], now) -> tuple[float, bool]:
    """Return total building days and whether at least one interval closed."""
    began = None
    total = 0.0
    closed = False
    for transition in transitions:
        if began is not None and transition.source == "building":
            total += (transition.at - began).total_seconds() / _DAY
            began = None
            closed = True
        if transition.target == "building":
            began = transition.at
    if began is not None and now is not None:
        total += (now - began).total_seconds() / _DAY
    return total, closed


def _dwell_signals(graph: Graph, cfg: Config, transitions: list[Transition]) -> tuple[str, dict[str, dict]]:
    now = max((transition.at for transition in transitions), default=None)
    by_story: dict[str, list[Transition]] = defaultdict(list)
    for transition in transitions:
        by_story[transition.item_id].append(transition)

    dwell: dict[str, tuple[float, bool]] = {
        item.id: _building_dwell(by_story.get(item.id, []), now)
        for item in graph.items
    }
    done = cfg.done_statuses()
    values_by_epic: dict[str | None, list[float]] = defaultdict(list)
    for item in graph.items:
        value, closed = dwell[item.id]
        if item.status in done and closed:
            values_by_epic[item.group].append(value)
    baselines = {
        epic: median(values)
        for epic, values in values_by_epic.items()
        if len(values) >= 3
    }
    entries: dict[str, dict] = {}
    for item in graph.items:
        baseline = baselines.get(item.group)
        value, _ = dwell[item.id]
        if baseline is None or item.status in done or not value > 2 * baseline:
            continue
        rounded_value, rounded_baseline = _rounded(value), _rounded(baseline)
        entries[item.id] = {
            "signal": "dwell",
            "value": rounded_value,
            "baseline": rounded_baseline,
            "detail": (
                f"in building {rounded_value:.1f} days; "
                f"epic median {rounded_baseline:.1f} days"
            ),
        }
    return ("ok" if baselines else "not enough history"), entries


def _review_rounds(cfg: Config, root: Path) -> dict[str, int]:
    """Count valid agent events, including safely-read historical plan epochs."""
    rounds: dict[str, int] = defaultdict(int)
    try:
        plans = load_review_plans(cfg, root)
        paths = review_paths(cfg, root)
    except (ReviewServiceError, ReviewContractError, OSError, UnicodeError):
        return rounds

    for plan in plans:
        row_stories = {
            row["id"]: row["source"]["itemId"]
            for row in plan["rows"]
            if isinstance(row.get("source"), dict)
            and isinstance(row["source"].get("itemId"), str)
        }
        folder = paths.runs / plan["id"]
        if folder.is_symlink() or not folder.is_dir():
            continue
        current_name = f"{plan_fingerprint(plan)}.json"
        for ledger_path in sorted(folder.glob("*.json"), key=lambda path: path.name):
            try:
                if ledger_path.name == current_name:
                    ledger = _load_ledger(ledger_path, plan)
                else:
                    # Earlier plan fingerprints cannot pass current-plan fingerprint
                    # validation.  Preserve their structural validation, then limit
                    # attribution to current row ids.
                    ledger = validate_run_ledger(
                        _regular_json(ledger_path, "review ledger", 32 * 1024 * 1024)
                    )
            except (ReviewServiceError, ReviewContractError, OSError, UnicodeError):
                continue
            for event in ledger["events"]:
                actor = event.get("actor")
                row_id = event.get("rowId")
                if (isinstance(actor, dict) and actor.get("kind") == "agent"
                        and row_id in row_stories):
                    rounds[row_stories[row_id]] += 1
    return rounds


def _reverted_merges(cfg: Config, root: Path) -> dict[str, list[int]]:
    """Return Story ids to earlier merge numbers undone by later merges."""
    configured = cfg.get("velocity.merges_path", "vizzer/velocity-merges.json")
    if not isinstance(configured, str):
        return {}
    relative = Path(configured)
    if relative.is_absolute() or ".." in relative.parts:
        return {}
    merges, _, _ = read_merge_ledger(root / relative)
    reverted: dict[str, list[int]] = defaultdict(list)
    for merge in merges:
        for later in merges:
            if later.reverts != merge.number:
                continue
            if (later.at, later.number) <= (merge.at, merge.number):
                continue
            for story in merge.stories:
                reverted[story].append(merge.number)
    return {story: sorted(set(numbers)) for story, numbers in reverted.items()}


def _rework_signals(graph: Graph, cfg: Config, root: Path,
                    transitions: list[Transition]) -> dict[str, dict]:
    rounds = _review_rounds(cfg, root)
    reverted = _reverted_merges(cfg, root)
    done = cfg.done_statuses()
    reopenings: dict[str, int] = defaultdict(int)
    for transition in transitions:
        if transition.source in done and transition.target not in done:
            reopenings[transition.item_id] += 1

    entries: dict[str, dict] = {}
    for item in graph.items:
        item_rounds, item_reopenings = rounds[item.id], reopenings[item.id]
        item_reverts = reverted.get(item.id, [])
        if item_rounds < 2 and not item_reopenings and not item_reverts:
            continue
        detail = []
        if item_rounds:
            detail.append(f"{item_rounds} review round{'s' if item_rounds != 1 else ''}")
        if item_reopenings:
            detail.append(f"{item_reopenings} reopening{'s' if item_reopenings != 1 else ''}")
        detail.extend(f"reverted merge #{number}" for number in item_reverts)
        entries[item.id] = {
            "signal": "rework",
            "value": item_rounds + item_reopenings + len(item_reverts),
            "baseline": None,
            "detail": "; ".join(detail),
        }
    return entries


def _loops_signals(graph: Graph, cfg: Config, root: Path,
                   transitions: list[Transition]) -> tuple[str, dict[str, dict]]:
    touches = read_session_touches(cfg, root)
    if touches is None:
        return "unavailable", {}
    last_change: dict[str, datetime] = {}
    for transition in transitions:
        previous = last_change.get(transition.item_id)
        if previous is None or transition.at > previous:
            last_change[transition.item_id] = transition.at
    done = cfg.done_statuses()
    entries = {}
    for item in graph.items:
        changed_at = last_change.get(item.id)
        if item.status in done or changed_at is None:
            continue
        sessions = sum(
            parse_stamp(stamp) is not None and parse_stamp(stamp) > changed_at
            for stamp in touches.get(item.id, {}).values()
        )
        if sessions >= 3:
            entries[item.id] = {
                "signal": "loops",
                "value": sessions,
                "baseline": None,
                "detail": f"{sessions} sessions after last lifecycle change",
            }
    return "ok", entries


def _waiting_signals(graph: Graph, cfg: Config, root: Path,
                     transitions: list[Transition], history: dict) -> tuple[str, dict[str, dict]]:
    ledger, _ = read_answers(cfg, root, strict=False)
    if ledger is None:
        return "not enough history", {}
    overrides = raised_at_overrides(cfg, root)
    activity_path = str(cfg.get("activity.path", ""))
    latest_answers = {}
    for answer in ledger.get("answers", []):
        if isinstance(answer, dict) and isinstance(answer.get("questionId"), str):
            latest_answers[answer["questionId"]] = answer

    answered: list[tuple[datetime, datetime]] = []
    evidence = [transition.at for transition in transitions]
    if isinstance(history, dict):
        updated_at = parse_stamp(history.get("updatedAt"))
        if updated_at is not None:
            evidence.append(updated_at)
    for question_id, answer in latest_answers.items():
        raised, _ = _raised_at(question_id, overrides, activity_path, root)
        asked_at = parse_stamp(raised)
        answered_at = parse_stamp(answer.get("answeredAt"))
        if asked_at is not None:
            evidence.append(asked_at)
        if answered_at is not None:
            evidence.append(answered_at)
        if asked_at is not None and answered_at is not None and answered_at >= asked_at:
            answered.append((asked_at, answered_at))
    hours = [(answered_at - asked_at).total_seconds() / 3600
             for asked_at, answered_at in answered]
    if len(hours) < 4:
        return "not enough history", {}
    baseline = median(hours)

    asked_by_question = {}
    for question in graph.owner_questions:
        raised, _ = _raised_at(question.id, overrides, activity_path, root)
        asked_at = parse_stamp(raised)
        if asked_at is not None:
            asked_by_question[question.id] = asked_at
            evidence.append(asked_at)
    for work in graph.active_work:
        for value in (work.updated_at, work.blocked_since):
            parsed = parse_stamp(value)
            if parsed is not None:
                evidence.append(parsed)
    now = max(evidence, default=datetime(1970, 1, 1, tzinfo=timezone.utc))

    delayed: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for question in graph.owner_questions:
        asked_at = asked_by_question.get(question.id)
        if asked_at is None:
            continue
        age = max(0.0, (now - asked_at).total_seconds() / 3600)
        if age > baseline:
            delayed[question.story_id].append((age, f"owner question {question.id}"))
    for work in graph.active_work:
        blocked_at = parse_stamp(work.blocked_since)
        if blocked_at is None or not work.blocked_by:
            continue
        age = max(0.0, (now - blocked_at).total_seconds() / 3600)
        if age > baseline:
            delayed[work.story_id].append((age, "blocked by " + ", ".join(work.blocked_by)))

    entries = {
        story: {
            "signal": "waiting",
            "value": _rounded(max(age for age, _ in values)),
            "baseline": _rounded(baseline),
            "detail": "; ".join(detail for _, detail in values)
            + f" older than project median answer time ({_number(baseline)} hours)",
        }
        for story, values in delayed.items()
    }
    return "ok", entries


def _attempt_rows(path: Path) -> list[dict] | None:
    """Read a bounded JSONL adapter without following a configured symlink."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(path, flags)
    except OSError:
        return None
    try:
        metadata = os.fstat(descriptor)
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > _MAX_ATTEMPTS_BYTES:
            return None
        chunks = []
        remaining = _MAX_ATTEMPTS_BYTES + 1
        while remaining:
            block = os.read(descriptor, min(65_536, remaining))
            if not block:
                break
            chunks.append(block)
            remaining -= len(block)
        if remaining == 0:
            return None
        text = b"".join(chunks).decode("utf-8")
    except (OSError, UnicodeError):
        return None
    finally:
        os.close(descriptor)
    rows = []
    for line in text.splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(row, dict):
            rows.append(row)
    return rows


def _attempt_signals(graph: Graph, cfg: Config, root: Path) -> tuple[str, str | None, dict[str, dict]]:
    configured = cfg.get("friction.attempts_path", "")
    if not configured:
        return "unavailable", None, {}
    relative = Path(configured) if isinstance(configured, str) else None
    if (relative is None or relative.is_absolute() or ".." in relative.parts):
        return "unavailable", f"attempts adapter path {configured!r} is unavailable", {}
    rows = _attempt_rows(root / relative)
    if rows is None:
        return "unavailable", f"attempts adapter path {configured!r} is unavailable", {}

    stories = {item.id for item in graph.items}
    population: set[str] = set()
    failures: dict[str, int] = defaultdict(int)
    for row in rows:
        story, kind, outcome = row.get("story"), row.get("kind"), row.get("outcome")
        if not all(isinstance(value, str) for value in (story, kind, outcome)):
            continue
        if (story not in stories or parse_stamp(row.get("at")) is None
                or row.get("kind") not in {"test", "build"}
                or row.get("outcome") not in {"pass", "fail"}):
            continue
        population.add(story)
        if row["outcome"] == "fail":
            failures[story] += 1
    values = [failures[story] for story in population]
    if len(values) < 4:
        return "not enough history", None, {}
    baseline = median(values)
    entries = {
        story: {
            "signal": "attempts",
            "value": count,
            "baseline": baseline,
            "detail": f"{count} failed attempts; project median {_number(baseline)}",
        }
        for story, count in failures.items()
        if count >= 2 and count > 2 * baseline
    }
    return "ok", None, entries


def friction_signals(graph: Graph, cfg: Config, root: Path) -> dict:
    """Return deterministic friction signals from persisted project inputs only."""
    root = Path(root)
    history = _history(graph, cfg, root)
    transitions = lifecycle_transitions(history)
    loops_state, loops = _loops_signals(graph, cfg, root, transitions)
    dwell_state, dwell = _dwell_signals(graph, cfg, transitions)
    rework = _rework_signals(graph, cfg, root, transitions)
    waiting_state, waiting = _waiting_signals(graph, cfg, root, transitions, history)
    attempts_state, attempts_gap, attempts = _attempt_signals(graph, cfg, root)
    gaps = {}
    if attempts_gap is not None:
        gaps["attempts"] = attempts_gap

    by_story: dict[str, list[dict]] = defaultdict(list)
    for signal_entries in (loops, dwell, rework, waiting, attempts):
        for story_id, entry in signal_entries.items():
            by_story[story_id].append(entry)
    return {
        "state": {
            "loops": loops_state,
            "dwell": dwell_state,
            "rework": "ok",
            "waiting": waiting_state,
            "attempts": attempts_state,
        },
        "gaps": gaps,
        "stories": {
            story_id: sorted(entries, key=lambda entry: entry["signal"])
            for story_id, entries in sorted(by_story.items())
        },
    }
