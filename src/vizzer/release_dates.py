"""Release target dates and deterministic forecasts."""
from __future__ import annotations

from datetime import date, timedelta
from math import ceil
from pathlib import Path

from .config import Config
from .model import Graph
from .render.velocity import _history, _zone, velocity_summary
from .velocity import lifecycle_transitions


def today() -> date:
    return date.today()


def release_targets(cfg: Config) -> dict[str, dict[str, str]]:
    """Configured release targets, excluding bare ``render.releases`` ids."""
    return {
        release["id"]: {
            "target": release["target"],
            "state": release.get("state", "proposed"),
        }
        for release in cfg.data.get("release", [])
    }


def target_line(forecast: dict) -> str:
    """Format the shared roadmap and release-guide target/forecast line."""
    detail = (f"Forecast {forecast['forecast']} ({forecast['note']})"
              if forecast["forecast"] is not None else forecast["note"])
    line = f"Target {forecast['target']} ({forecast['state']}) · {detail}"
    return line + (" · past the committed target" if forecast["slips"] else "")


def forecast_anchor(graph: Graph, cfg: Config, root: Path) -> date | None:
    """The persisted-evidence clock shared with the velocity renderer."""
    return velocity_summary(graph, cfg, root)["anchor"]


def release_forecasts(graph: Graph, cfg: Config, root: Path, *, today: date) -> dict[str, dict]:
    """Forecast all rendered releases without modifying their authored config."""
    targets = release_targets(cfg)
    # Days are counted in the velocity timezone, the zone its anchor ("today"
    # in views) is taken in.
    zone = _zone(cfg)
    transitions = [
        transition for transition in lifecycle_transitions(_history(graph, cfg, root))
        if transition.at.astimezone(zone).date() <= today
    ]
    history_days = ((today - transitions[0].at.astimezone(zone).date()).days
                    if transitions else 0)
    done_statuses = cfg.done_statuses()
    forecasts: dict[str, dict] = {}

    for release_id in cfg.get("render.releases", []):
        target = targets.get(release_id)
        remaining = sum(
            item.release == release_id and item.status not in done_statuses
            for item in graph.items
        )
        result = {
            "target": target["target"] if target else None,
            "state": target["state"] if target else None,
            "remaining": remaining,
            "rate": None,
            "weeks": 0,
            "forecast": None,
            "note": "",
            "slips": False,
        }
        if history_days < 28:
            result["note"] = (
                f"fewer than four weeks of history ({history_days} days); no forecast yet"
            )
        elif remaining == 0:
            result["note"] = "nothing left in this release"
        else:
            # Calendar coverage is inclusive of the partial first week; the
            # earlier <28-day guard preserves the four-week admission rule.
            weeks = min(8, ceil(history_days / 7))
            window_start = today - timedelta(days=7 * weeks)
            first_shipped: dict[str, date] = {}
            for transition in transitions:
                if transition.shipped and transition.item_id not in first_shipped:
                    first_shipped[transition.item_id] = transition.at.astimezone(zone).date()
            shipped = sum(window_start < shipped_day <= today
                          for shipped_day in first_shipped.values())
            rate = shipped / weeks
            result["weeks"] = weeks
            result["rate"] = rate
            if rate == 0:
                result["note"] = f"no Stories shipped in the last {weeks} weeks; no forecast"
            else:
                forecast = today + timedelta(days=ceil(remaining / rate * 7))
                result["forecast"] = forecast.isoformat()
                result["note"] = f"from {rate:.1f} Stories/week over {weeks} weeks"

        if (result["state"] == "committed" and result["forecast"] is not None
                and result["forecast"] > result["target"]):
            result["slips"] = True
        forecasts[release_id] = result
    return forecasts
