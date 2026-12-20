"""Static story-map renderer for projects with declared stages."""
from __future__ import annotations

import html
from pathlib import Path

from ..config import Config
from ..journey import journey_readiness
from ..model import Graph, Item
from ..release_dates import forecast_anchor, release_forecasts, release_targets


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


def render(graph: Graph, cfg: Config, root: Path) -> dict[str, str]:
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
    page = (
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\">"
        "<title>Story map</title><style>body{margin:0;background:#10141c;color:#edf0f7;"
        "font:16px/1.5 system-ui}main{padding:24px;max-width:1400px;margin:auto}"
        "table{width:100%;border-collapse:collapse;background:#18202c}th,td{padding:12px;"
        "border:1px solid #364053;text-align:left;vertical-align:top}thead th{background:#222d3d}"
        "ul{padding-left:18px;margin:0}li+li{margin-top:6px}span,small{color:#b1bdd0}"
        ".readiness{margin-top:10px;color:#b1bdd0}.readiness p{margin:6px 0 0}"
        "small{display:block;font-weight:normal;margin-top:6px}</style><main><h1>Story map</h1>"
        f"<table><thead><tr><th>Release</th>{headers}</tr></thead><tbody>{''.join(rows)}"
        "</tbody></table></main>"
    )
    return {"story-map.html": page}
