"""Ordered user outcomes and technical checks grounded in the current graph."""
from __future__ import annotations

import json
from pathlib import Path
import re


def load_journeys(root: Path, nodes: list[dict], aliases: dict) -> dict:
    """Keep broken references visible. A bad optional file cannot break the map."""
    path = root / "vizzer" / "journeys.json"
    try:
        if not path.exists():
            return {"plans": []}
        if not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
            raise ValueError("expected a local project file")
        plan = json.loads(path.read_text(encoding="utf-8"))
        return {"plans": _resolve(plan, nodes, aliases)}
    except (ValueError, OSError, RecursionError) as error:
        return {"plans": [], "error": f"vizzer/journeys.json — {error}"}


def _text(row, field, location, *, optional=False):
    value = row.get(field)
    if optional and field not in row:
        return ""
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{location}.{field} must contain text")
    return value.strip()


def _rows(rows, location, fields, *, keyed=True):
    if not isinstance(rows, list) or not rows:
        raise ValueError(f"{location} needs at least one entry")
    seen = set()
    for index, row in enumerate(rows):
        at = f"{location}[{index}]"
        if not isinstance(row, dict):
            raise ValueError(f"{at} must be an object")
        unknown = set(row) - fields
        if unknown:
            raise ValueError(f"{at} has an unknown field: {min(unknown)}")
        if keyed:
            key = row.get("id")
            if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", key) or key in seen:
                raise ValueError(f"{at}.id needs a unique lowercase slug")
            seen.add(key)
        yield row, at


def _resolve(plan, nodes, aliases):
    by_id = {node["id"]: i for i, node in enumerate(nodes) if not node.get("foundation")}
    result = []
    for journey, at in _rows(plan, "journeys", {"id", "title", "goal", "steps"}):
        route = {key: _text(journey, key, at) for key in ("id", "title", "goal")}
        steps = []
        for step, pos in _rows(journey.get("steps"), at + ".steps",
                               {"id", "action", "task", "outcome", "how", "checks"}):
            phase = {key: _text(step, key, pos) for key in ("id", "action", "task", "outcome")}
            phase["how"] = _text(step, "how", pos, optional=True)
            checks = []
            for check, ref in _rows(step.get("checks"), pos + ".checks",
                                    {"name", "story", "evidence", "verify"}, keyed=False):
                name = _text(check, "name", ref)
                story = _text(check, "story", ref, optional=True)
                evidence = _text(check, "evidence", ref, optional=True)
                verify = _text(check, "verify", ref, optional=True)
                if not story and not verify:
                    raise ValueError(f"{ref} needs a story or a verification question")
                index = by_id.get(aliases.get(story, story)) if story else None
                if index is None:
                    state = "missing" if story else "unverified"
                elif nodes[index]["g"] != "shipped":
                    state = "pending"
                else:
                    state = "unverified" if verify else "covered"
                checks.append(dict(name=name, story=story, node=index, evidence=evidence,
                                   verify=verify, state=state))
            steps.append(dict(phase, checks=checks))
        result.append(dict(route, steps=steps))
    return result
