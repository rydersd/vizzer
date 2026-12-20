"""Cumulative readiness for the configured user journey."""
from __future__ import annotations

from .config import Config
from .model import Graph


def journey_readiness(graph: Graph, cfg: Config) -> dict:
    """Report each configured stage's cumulative readiness for every release."""
    stages = cfg.stages()
    if not any("exit" in stage for stage in stages):
        return {}

    releases = list(cfg.get("render.releases", []))
    release_positions = {release: position for position, release in enumerate(releases)}
    stories = graph.item_map()
    done = cfg.done_statuses()

    def condition_met(condition: dict, release_position: int) -> bool:
        for story_id in condition["stories"]:
            story = stories.get(story_id)
            if (story is None or story.status not in done
                    or story.release not in release_positions
                    or release_positions[story.release] > release_position):
                return False
        return True

    readiness = {}
    for release_position, release_id in enumerate(releases):
        break_stage = None
        ready_through = None
        entries = []
        for stage in stages:
            unmet = [
                condition["text"] for condition in stage.get("exit", [])
                if not condition_met(condition, release_position)
            ]
            if break_stage is None and not unmet:
                ready = True
                ready_through = stage["id"]
            else:
                ready = False
                if break_stage is None:
                    break_stage = stage["id"]
            entries.append({
                "id": stage["id"],
                "title": stage["title"],
                "ready": ready,
                "unmet": unmet,
                "waitingOn": break_stage if break_stage != stage["id"] else None,
                "area": f"stage-{stage['id']}",
            })
        readiness[release_id] = {"readyThrough": ready_through, "stages": entries}
    return readiness
