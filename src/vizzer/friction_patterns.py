"""Deterministic cross-Story patterns derived from persisted friction signals."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime
import hashlib
from pathlib import Path

from . import feedback
from .friction import _attempt_rows, friction_signals
from .render.perspective_common import capability_for
from .render.velocity import _STAGED_MERGES_ATTR
from .velocity import parse_stamp, read_merge_ledger


_BASES = ("capability", "files", "failure")


def unavailable_signals(signals) -> set[str]:
    """Return signal names whose current calculation did not succeed."""
    state = signals.get("state") if isinstance(signals, dict) else None
    if not isinstance(state, dict):
        return set()
    return {name for name, value in state.items()
            if isinstance(name, str) and value != "ok"}


def _signal_names(signals: object, story_ids: set[str]) -> dict[str, set[str]]:
    """Keep only named signals for Stories present in this graph."""
    stories = signals.get("stories", {}) if isinstance(signals, dict) else {}
    if not isinstance(stories, dict):
        return {}
    result: dict[str, set[str]] = {}
    for story_id, entries in stories.items():
        if story_id not in story_ids or not isinstance(entries, list):
            continue
        names = {
            entry["signal"] for entry in entries
            if isinstance(entry, dict) and isinstance(entry.get("signal"), str)
            and entry["signal"]
        }
        if names:
            result[story_id] = names
    return result


def _spec_prefixes(cfg) -> tuple[str, ...]:
    """Configured spec-tree roots plus the portable conventional spellings."""
    prefixes = {"spec", "product-spec"}
    pattern = cfg.get("sources.spec_tree.glob", "")
    if isinstance(pattern, str) and pattern:
        parts = []
        for part in Path(pattern).parts:
            if any(token in part for token in "*?["):
                break
            parts.append(part)
        if parts:
            prefixes.add(Path(*parts).as_posix().rstrip("/"))
    return tuple(sorted(prefix for prefix in prefixes if prefix and prefix != "."))


def _is_spec_path(path: str, prefixes: tuple[str, ...]) -> bool:
    normalized = path.replace("\\", "/").lstrip("./")
    return any(normalized == prefix or normalized.startswith(prefix + "/")
               for prefix in prefixes)


def _attempt_failure_classes(graph, cfg, root: Path, story_ids: set[str]) -> dict[str, set[str]]:
    configured = cfg.get("friction.attempts_path", "")
    relative = Path(configured) if isinstance(configured, str) else None
    if not configured or relative is None or relative.is_absolute() or ".." in relative.parts:
        return {}
    rows = _attempt_rows(root / relative)
    if rows is None:
        return {}
    failures: dict[str, set[str]] = defaultdict(set)
    for row in rows:
        story, kind, outcome = row.get("story"), row.get("kind"), row.get("outcome")
        failure_class = row.get("class")
        if not all(isinstance(value, str) for value in (story, kind, outcome)):
            continue
        if (story not in story_ids or parse_stamp(row.get("at")) is None
                or kind not in {"test", "build"} or outcome not in {"pass", "fail"}
                or outcome != "fail" or not isinstance(failure_class, str)
                or not failure_class):
            continue
        failures[story].add(failure_class)
    return failures


def friction_patterns(graph, cfg, root, signals=None) -> list[dict]:
    """Return deterministic multi-Story friction patterns from persisted inputs."""
    root = Path(root)
    stories = {item.id: item for item in graph.items if item.id.startswith("story:")}
    signal_names = _signal_names(
        friction_signals(graph, cfg, root) if signals is None else signals, set(stories)
    )
    if not signal_names:
        return []

    grouped: dict[tuple[str, str], set[str]] = defaultdict(set)
    groups = {group.id: group for group in graph.groups}
    for story_id in signal_names:
        capability = capability_for(stories[story_id], groups)
        if capability != "capability:unassigned":
            grouped[("capability", capability)].add(story_id)

    staged = getattr(graph, _STAGED_MERGES_ATTR, None)
    if staged is not None:
        merges, _ref = staged
    else:
        configured = cfg.get("velocity.merges_path", "vizzer/velocity-merges.json")
        relative = Path(configured) if isinstance(configured, str) else None
        merges = []
        if relative is not None and not relative.is_absolute() and ".." not in relative.parts:
            merges, _ref, _warnings = read_merge_ledger(root / relative)
    if merges:
        source_paths = {
            story_id: item.source.get("path")
            for story_id, item in stories.items()
            if isinstance(item.source, dict) and isinstance(item.source.get("path"), str)
        }
        prefixes = _spec_prefixes(cfg)
        for merge in merges:
            for story_id in set(merge.stories) & set(signal_names):
                for path in merge.paths:
                    if path == source_paths.get(story_id) or _is_spec_path(path, prefixes):
                        continue
                    grouped[("files", path)].add(story_id)

    for story_id, classes in _attempt_failure_classes(graph, cfg, root, set(signal_names)).items():
        for failure_class in classes:
            grouped[("failure", failure_class)].add(story_id)

    patterns = []
    for (basis, key), members in grouped.items():
        if basis not in _BASES or len(members) < 2:
            continue
        story_ids = sorted(members)
        names = sorted({name for story_id in story_ids for name in signal_names[story_id]})
        proposes = "split" if sum("dwell" in signal_names[story_id] for story_id in story_ids) * 2 >= len(story_ids) else "spike"
        digest = hashlib.sha256(f"{basis}\0{key}".encode("utf-8")).hexdigest()[:12]
        patterns.append({"id": f"friction:{digest}", "basis": basis, "key": key,
                         "stories": story_ids, "signals": names, "proposes": proposes})
    return sorted(patterns, key=lambda pattern: (pattern["basis"], pattern["key"]))


def record_patterns(cfg, root, patterns, today=None, at=None, unavailable=()) -> list[str]:
    """Append changed pattern evidence while holding the feedback-ledger lock."""
    recorded_at = at if at is not None else feedback._stamp(today)
    if (not isinstance(recorded_at, str) or not feedback._STAMP.fullmatch(recorded_at)):
        raise ValueError("pattern recorded must be YYYY-MM-DDTHH:MM:SSZ")
    try:
        datetime.fromisoformat(recorded_at[:-1])
    except ValueError:
        raise ValueError("pattern recorded must be YYYY-MM-DDTHH:MM:SSZ") from None
    with feedback._ledger_lock(cfg, Path(root)):
        ledger = feedback.read_ledger(cfg, Path(root))
        latest = feedback.latest_patterns(ledger)
        recorded = []
        active_ids = set()
        for pattern in patterns:
            record = dict(pattern)
            record.update({"active": True, "recorded": recorded_at})
            feedback._validate_pattern(record)
            active_ids.add(record["id"])
            previous = latest.get(record["id"])
            if previous is not None and all(
                    previous.get(field) == record[field]
                    for field in ("stories", "signals", "proposes", "active")):
                continue
            ledger.setdefault("patterns", []).append(record)
            latest[record["id"]] = record
            recorded.append(record["id"])
        unavailable = set(unavailable)
        for pattern_id, previous in sorted(latest.items()):
            if (not previous["active"] or pattern_id in active_ids
                    or set(previous["signals"]) & unavailable):
                continue
            retired = dict(previous, active=False, recorded=recorded_at)
            feedback._validate_pattern(retired)
            ledger.setdefault("patterns", []).append(retired)
            latest[pattern_id] = retired
            recorded.append(pattern_id)
        if recorded:
            feedback._write_ledger(cfg, Path(root), ledger)
        return recorded
