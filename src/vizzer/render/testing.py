"""Refresh-time collection and rendering of the Testing view."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date
from importlib.resources import files
import json
import os
from pathlib import Path
import stat
import subprocess
from urllib.parse import urlencode

from .. import testing_facts as facts
from ..review_service import review_testing_state
from ..review_contract import ReviewContractError
from .perspective_common import capability_for
from .vision import _script_safe, _style_safe
from .velocity import _merges
from ..velocity import parse_stamp


READY_PATH = Path(".vizzer/runtime/testing-ready.json")
MAX_TEXT_BYTES = 2_000_000


def _read_text(root: Path, relative: str | Path) -> str | None:
    try:
        path = root / relative
        if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
            return None
        status = path.stat()
        if not stat.S_ISREG(status.st_mode) or status.st_size > MAX_TEXT_BYTES:
            return None
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeError, ValueError):
        return None


def _test_index(root: Path) -> facts.TestIndex:
    try:
        result = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=root, check=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
        paths = result.stdout.decode("utf-8").split("\0")
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return facts.TestIndex(None)
    return facts.TestIndex({path: _read_text(root, path) for path in set(paths)
                            if facts.is_test_file(path) and os.path.lexists(root / path)})


def _ready_history(root: Path) -> dict | None:
    try:
        raw = json.loads(_read_text(root, READY_PATH) or "")
        if raw.get("schema") != 1 or not isinstance(raw.get("rows"), dict):
            return None
        rows = {key: date.fromisoformat(value).isoformat() for key, value in raw["rows"].items()}
        unknown = raw.get("unknownSince", [])
        if not isinstance(unknown, list) or any(not isinstance(key, str) for key in unknown):
            return None
        recorded = raw.get("recorded", [])
        if not isinstance(recorded, list) or any(not isinstance(key, str) for key in recorded):
            return None
        return {"rows": rows, "unknownSince": unknown, "recorded": recorded}
    except (OSError, UnicodeError, ValueError, TypeError, AttributeError):
        return None


def _area_ids(item, configured, groups):
    if configured:
        # Use the same initial area dimension as the constellation.
        area = configured[0]
        values = [value for value in item.facets.get(area["facet"], []) if value in area["values"]]
        if values:
            return [(value, value) for value in values]
    capability = capability_for(item, groups)
    group = groups.get(capability) or groups.get(item.group)
    return [(group.id, group.title)] if group else [("unassigned", "Unassigned")]


def collect(graph, cfg, root: Path, *, refresh: bool = False, today: date | None = None) -> tuple[dict, tuple[Path, str] | None]:
    today = today or date.today()
    index = _test_index(root)
    reviews = cfg.get("reviews.enabled", False)
    state = None
    if reviews:
        try:
            state = review_testing_state(cfg, root)
        except (ReviewContractError, OSError, ValueError):
            pass
    known = state is not None and not state.get("warnings")
    rows = facts.review_rows(state)
    history = _ready_history(root) if reviews else None
    dates = history["rows"] if history else {}
    unknown_since = set(history["unknownSince"]) if history else set()
    recorded = set(history["recorded"]) if history else set()
    entry = None
    if refresh and reviews and known:
        dates = facts.ready_dates(rows, dates, today)
        unknown_since = unknown_since.intersection(dates) if history else set(dates)
        recorded = facts.recorded_rows(rows, recorded)
        entry = (root / READY_PATH, json.dumps({"schema": 1, "rows": dates, "recorded": sorted(recorded),
                 "unknownSince": sorted(unknown_since)}, sort_keys=True) + "\n")
    merges, ref, warnings = _merges(graph, cfg, root)
    merges_known = bool(ref) and not warnings
    oldest = min((merge.at for merge in merges), default=None) if merges_known else None
    # No product change in any merge means that the project has not said where its product source is.
    product_known = any(merge.visible for merge in merges)
    by_story = defaultdict(list)
    for merge in merges:
        for story_id in merge.stories:
            by_story[story_id].append(merge)
    done = cfg.done_statuses()
    groups = {group.id: group for group in graph.groups}
    configured_areas = cfg.areas()
    if not configured_areas:
        levels = cfg.get("sources.spec_tree.levels", [])
        cluster = cfg.get("sources.spec_tree.cluster_level", "")
        facet = levels[0] if cluster in levels and levels.index(cluster) > 0 else "product"
        values = sorted({value for item in graph.items for value in item.facets.get(facet, [])})
        if values:
            configured_areas = [{"facet": facet, "values": values}]
    stories = {}
    areas = {}
    for item in sorted(graph.items, key=lambda item: (item.title.casefold(), item.id)):
        if not item.id.startswith("story:") or item.role != "delivery" or item.status not in done:
            continue
        source = item.source.get("path")
        text = _read_text(root, source) if source else None
        story = facts.story_facts(item, text, index, rows.get(item.id, []), by_story[item.id],
                                  oldest, reviews, known, dates, today, unknown_since, product_known, recorded)
        story["href"] = "constellation.html#constellation?" + urlencode({"story": item.id})
        stories[item.id] = story
        for area_id, title in _area_ids(item, configured_areas, groups):
            area = areas.setdefault(area_id, {"id": area_id, "title": title, "stories": []})
            area["stories"].append(item.id)
    titles = Counter(area["title"] for area in areas.values())
    for area in areas.values():
        if titles[area["title"]] > 1:  # the same name in two parts of the product
            area["title"] += f" ({area['id'].split(':', 1)[-1].split('/')[0]})"
        area.update(facts.area_totals([stories[item_id] for item_id in area["stories"]]))
    blind_groups = [{"reason": reason, "stories": [story["id"] for story in stories.values()
                    if story["reasons"] and story["reasons"][0] == reason],
                    "unknown": any(reason in story["uncertainReasons"] for story in stories.values())}
                    for reason in (facts.REASONS if reviews else facts.REASONS[:2])]
    first_row = next((row for plan in (state or {}).get("plans", []) for row in plan["rows"]), None)
    first_plan = next((plan for plan in (state or {}).get("plans", []) if plan["rows"]), None)
    start = "constellation.html#reviews"
    if first_row and first_plan:
        start += "?" + urlencode({"plan": first_plan["id"], "row": first_row["id"]})
    # A reason that is only ever the second one still is no "none found".
    also = Counter(reason for story in stories.values() for reason in story["reasons"][1:])
    for group in blind_groups:
        group["also"] = also[group["reason"]]
    unchecked = [story["id"] for story in stories.values() if story["checked"] is False]
    return {"projectName": cfg.get("project.name", "Project"), "reviews": reviews,
            "stories": stories, "areas": sorted(areas.values(), key=lambda area: area["title"].casefold()),
            "blindGroups": blind_groups, "unchecked": unchecked if reviews and known else None,
            "unknownChecks": sum(story["owner"] is not None and story["checked"] is None for story in stories.values()),
            "unnamedMerges": sum(not merge.stories for merge in merges) if merges_known else None,
            "mergeHistoryKnown": oldest is not None and not any(
                (at := parse_stamp(verdict["at"])) is None or at < oldest
                for story in stories.values() for verdict in story["verdicts"]), "start": start}, entry


def stage_testing(graph, cfg, root: Path) -> tuple[Path, str] | None:
    graph.testing_page, entry = collect(graph, cfg, root, refresh=True)
    return entry


def render(graph, cfg, root: Path) -> dict[str, str]:
    props = getattr(graph, "testing_page", None)
    if props is None:
        props, _ = collect(graph, cfg, root)
    frontend = files(__package__) / "web"
    stylesheet = _style_safe((frontend / "testing.css").read_text(encoding="utf-8"))
    script = _script_safe((frontend / "testing.js").read_text(encoding="utf-8"))
    serialized = _script_safe(json.dumps(props, ensure_ascii=False, separators=(",", ":")))
    return {"testing.html": "".join([
        '<!doctype html><html lang="en" data-vizzer-view="testing"><head>',
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
        '<title>Testing</title>', f'<style>{stylesheet}</style></head><body>',
        '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f'<script>{script}</script></body></html>\n',
    ])}
