"""Static story-map renderer for projects with declared stages."""
from __future__ import annotations

import html
from importlib.resources import files
import json
from pathlib import Path

from ..config import Config
from ..journey import journey_readiness
from ..model import Graph, Item
from ..release_dates import forecast_anchor, release_forecasts, release_targets
from .vision import _script_safe, _style_safe


def _stories(graph: Graph) -> list[Item]:
    return [
        item for item in graph.items
        if item.role == "delivery" and item.source.get("adapter") == "spec_tree"
    ]


def build_story_map(graph: Graph, cfg: Config) -> dict:
    """Arrange spec-tree Stories into their declared release/stage slices."""
    stages = cfg.stages()
    stage_ids = [stage["id"] for stage in stages]
    releases = list(cfg.get("render.releases", []))
    release_ids = set(releases)
    stories = _stories(graph)
    has_unstaged = any(not item.facets.get("stage") for item in stories)
    if has_unstaged:
        stages.append({"id": "unstaged", "title": "Unstaged"})

    has_unscheduled = any(item.release not in release_ids for item in stories)
    if has_unscheduled:
        releases.append("unscheduled")

    cells: dict[str, dict[str, list[str]]] = {}
    for item in stories:
        release = item.release if item.release in release_ids else "unscheduled"
        stage = item.facets.get("stage", ["unstaged"])[0]
        cells.setdefault(release, {}).setdefault(stage, []).append(item.id)
    for release_cells in cells.values():
        for item_ids in release_cells.values():
            item_ids.sort()

    added: dict[str, list[str]] = {}
    untouched: dict[str, list[str]] = {}
    for release in cfg.get("render.releases", []):
        stories_in_release = [item for item in stories if item.release == release]
        present = {
            item.facets["stage"][0] for item in stories_in_release
            if item.facets.get("stage")
        }
        added[release] = [stage_id for stage_id in stage_ids if stage_id in present]
        untouched[release] = [stage_id for stage_id in stage_ids if stage_id not in present]

    return {
        "stages": stages,
        "releases": releases,
        "cells": cells,
        "added": added,
        "untouched": untouched,
    }


def render_legacy(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render a deterministic, script-free HTML stage/release matrix."""
    if not cfg.stages():
        return {}
    story_map = build_story_map(graph, cfg)
    readiness = journey_readiness(graph, cfg)
    by_id = graph.item_map()
    esc = lambda value: html.escape(str(value), quote=True)
    headers = "".join(f"<th>{esc(stage['title'])}</th>" for stage in story_map["stages"])
    targets = release_targets(cfg)
    anchor = forecast_anchor(graph, cfg, root)
    forecasts = (release_forecasts(graph, cfg, root, today=anchor)
                 if anchor is not None else {})
    rows = []
    for release in story_map["releases"]:
        added = ", ".join(story_map["added"].get(release, [])) or "—"
        untouched = ", ".join(story_map["untouched"].get(release, [])) or "—"
        cells = []
        stage_readiness = {
            stage["id"]: stage for stage in readiness.get(release, {}).get("stages", [])
        }
        stage_titles = {stage["id"]: stage["title"] for stage in cfg.stages()}
        for stage in story_map["stages"]:
            item_ids = story_map["cells"].get(release, {}).get(stage["id"], [])
            stories = "".join(
                f"<li>{esc(by_id[item_id].title)} <span>{esc(by_id[item_id].status)}</span></li>"
                for item_id in item_ids
            )
            entry = stage_readiness.get(stage["id"])
            gate = ""
            if entry is not None and not entry["ready"]:
                unmet = "".join(f"<li>{esc(text)}</li>" for text in entry["unmet"])
                waiting = ""
                if entry["waitingOn"] is not None:
                    waiting_title = stage_titles[entry["waitingOn"]]
                    waiting = f"<p>waiting on {esc(waiting_title)}</p>"
                gate = f"<div class=\"readiness\"><b>not ready yet</b><ul>{unmet}</ul>{waiting}</div>"
            cells.append(f"<td><ul>{stories}</ul>{gate}</td>")
        target_text = ""
        if release in targets:
            if anchor is None:
                text = (f"Target {targets[release]['target']} "
                        f"({targets[release]['state']}) · no history yet")
                target_text = f"<br>{esc(text)}"
            else:
                forecast = forecasts[release]
                detail = (f"Forecast {forecast['forecast']} ({forecast['note']})"
                          if forecast["forecast"] is not None else forecast["note"])
                text = f"Target {forecast['target']} ({forecast['state']}) · {detail}"
                if forecast["slips"]:
                    text += " · past the committed target"
                target_text = f"<br>{esc(text)}"
        rows.append(
            f"<tr><th scope=\"row\">{esc(release)}<small>Added: {esc(added)}"
            f"<br>Untouched: {esc(untouched)}{target_text}</small></th>{''.join(cells)}</tr>"
        )
    frontend = files(__package__)
    tokens = (frontend / "constellation" / "tokens.css").read_text(encoding="utf-8")
    stylesheet = _style_safe((frontend / "web" / "story-map.css").read_text(encoding="utf-8"))
    page = (
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\">"
        f"<title>Story map</title><style>{tokens}{stylesheet}</style>"
        "<main class=\"story-map-page\"><h1>Story map</h1>"
        f"<table class=\"story-map-table\"><thead><tr><th>Release</th>{headers}</tr></thead><tbody>{''.join(rows)}"
        "</tbody></table></main>"
    )
    return {"story-map.html": page}


def _props(graph: Graph, cfg: Config, root: Path) -> dict:
    """Return the React view's display-ready, deterministic story-map data."""
    story_map = build_story_map(graph, cfg)
    readiness = journey_readiness(graph, cfg)
    by_id = graph.item_map()
    stage_titles = {stage["id"]: stage["title"] for stage in cfg.stages()}
    targets = release_targets(cfg)
    anchor = forecast_anchor(graph, cfg, root)
    forecasts = (release_forecasts(graph, cfg, root, today=anchor)
                 if anchor is not None else {})
    releases = []
    for release in story_map["releases"]:
        stage_readiness = {
            stage["id"]: stage
            for stage in readiness.get(release, {}).get("stages", [])
        }
        readiness_props = {}
        for stage in story_map["stages"]:
            entry = stage_readiness.get(stage["id"])
            if entry is None or entry["ready"]:
                continue
            readiness_props[stage["id"]] = {
                # The wording travels in the data so pages without stage gates never carry it.
                "label": "not ready yet",
                "unmet": entry["unmet"],
                "waitingOn": (stage_titles[entry["waitingOn"]]
                              if entry["waitingOn"] is not None else None),
            }

        target = None
        if release in targets:
            if anchor is None:
                target = (f"Target {targets[release]['target']} "
                          f"({targets[release]['state']}) · no history yet")
            else:
                forecast = forecasts[release]
                detail = (f"Forecast {forecast['forecast']} ({forecast['note']})"
                          if forecast["forecast"] is not None else forecast["note"])
                target = f"Target {forecast['target']} ({forecast['state']}) · {detail}"
                if forecast["slips"]:
                    target += " · past the committed target"

        releases.append({
            "id": release,
            "added": story_map["added"].get(release, []),
            "untouched": story_map["untouched"].get(release, []),
            "target": target,
            "cells": {
                stage["id"]: [
                    {"title": by_id[item_id].title, "status": by_id[item_id].status}
                    for item_id in story_map["cells"].get(release, {}).get(stage["id"], [])
                ]
                for stage in story_map["stages"]
            },
            "readiness": readiness_props,
        })
    return {"stages": story_map["stages"], "releases": releases}


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
    """Render the React story-map shell and its script-safe props payload."""
    if not cfg.stages():
        return {}

    frontend = files(__package__) / "web"
    stylesheet = _style_safe(
        (frontend / "story-map.css").read_text(encoding="utf-8")
    )
    script = _script_safe(
        (frontend / "story-map.js").read_text(encoding="utf-8")
    )
    serialized = _script_safe(json.dumps(
        _props(graph, cfg, root), ensure_ascii=False, separators=(",", ":"),
    ))
    page = "".join([
        "<!doctype html>",
        '<html lang="en" data-vizzer-view="story-map"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        "<title>Story map</title>",
        f"<style>{stylesheet}</style>",
        "</head><body>",
        '<div id="vizzer-root"></div>',
        f'<script id="vizzer-props" type="application/json">{serialized}</script>',
        f"<script>{script}</script>",
        "</body></html>\n",
    ])
    return {"story-map.html": page}
