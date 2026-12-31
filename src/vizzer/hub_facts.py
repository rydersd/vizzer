"""A project's dashboard figures, from files its engine already writes.

Each figure follows the rule of the project's own views. None means the figure
cannot be worked out; it is never shown as zero.
"""
from __future__ import annotations

from datetime import datetime, timedelta
import re
from urllib.parse import quote

from .config import Config, ConfigError, parse_toml_subset
from .priority import _string_list
from .velocity import lifecycle_transitions, parse_stamp

FIGURES = ("total", "shipped", "inProgress", "blocked", "bugs", "release", "openQuestions")
STALE_AFTER = timedelta(days=7)
RECENT = timedelta(days=7)
VIEWS = (("constellation", "Map"), ("dashboard", "Dashboard"), ("roadmap", "Roadmap"),
         ("velocity", "Velocity"), ("workstreams", "Workstreams"), ("journeys", "Journeys"),
         ("bugs", "Bug pulse"), ("structure", "Structure"), ("features", "Features"),
         ("completion", "Completion"), ("reviews", "Reviews"), ("ledgers", "Ledgers"),
         ("table", "Table"))


def settings(data: bytes) -> dict | None:
    try:
        return parse_toml_subset(data.decode("utf-8"))
    except (ConfigError, ValueError, TypeError, AttributeError):
        return None


def section(config: dict | None, name: str) -> dict:
    value = (config or {}).get(name)
    return value if isinstance(value, dict) else {}


def _records(value: object, key: str) -> list[dict]:
    rows = value if isinstance(value, list) else []
    return [row for row in rows if isinstance(row, dict) and isinstance(row.get(key), str)]


def _vocabulary(graph: dict) -> Config | None:
    """The status list the engine wrote into the graph, read by the engine's rules."""
    vocab = graph.get("vocab")
    statuses = vocab.get("statuses") if isinstance(vocab, dict) else None
    known = _records(statuses, "name")
    return Config({"status": known}) if known and len(known) == len(statuses) else None


def _target_releases(priority: dict) -> list[str]:
    """The releases the engine would target; priority._target_scope ranks them last."""
    manifest = priority.get("target_manifest")
    outranked = (isinstance(manifest, str) and manifest  # even one that cannot be read
                 or _string_list(priority.get("target_items"))
                 or _string_list(priority.get("target_milestones")))
    if priority.get("enabled") is not True or outranked:
        return []
    return _string_list(priority.get("target_releases"))


def _release(planned: list[dict], done: set[str], config: dict) -> dict | None:
    """Progress toward the release the project names as its target, if it names one."""
    order = section(config, "render").get("releases", ["R0", "R1", "R2", "R3"])
    dated = [row["id"] for row in _records(config.get("release"), "id") if row.get("target")]
    if dated and isinstance(order, list):
        dated = [release for release in order if release in dated]
        unfinished = [release for release in dated if any(
            item.get("release") == release and item["status"] not in done for item in planned)]
        chosen = (unfinished or dated[-1:])[:1]
    else:
        chosen = _target_releases(section(config, "priority"))
    items = [item for item in planned if item.get("release") in chosen]
    if not items:
        return None
    return {"label": " + ".join(chosen), "total": len(items),
            "shipped": sum(item["status"] in done for item in items)}


def graph_figures(graph: dict, config: dict | None) -> dict:
    facts = dict.fromkeys(FIGURES)
    questions = graph.get("owner_questions", [])  # left out when there are none
    if isinstance(questions, list):
        facts["openQuestions"] = len(questions)
        first = next(iter(_records(questions, "story_id")), None)
        facts["questionStory"] = first and first["story_id"]
    items = graph.get("items")
    # One entry that cannot be read would make every count silently short.
    if not isinstance(items, list) or not all(
            isinstance(item, dict) and isinstance(item.get("id"), str)
            and isinstance(item.get("status"), str) for item in items):
        return facts
    planned = [item for item in items if not item["id"].startswith(("phase:", "todo:"))]
    delivery = [item for item in planned if item.get("role", "delivery") == "delivery"]
    facts["total"] = len(delivery)
    vocabulary = _vocabulary(graph)
    if vocabulary is None:
        return facts
    done = vocabulary.done_statuses()
    gated = {gate["item"] for gate in _records((config or {}).get("gates"), "item")}
    facts["blockingStories"] = {item["id"] for item in planned
                                if vocabulary.status_role(item["status"]) == "active"
                                or item["id"] in gated and item["status"] not in done}
    facts["shipped"] = sum(item["status"] in done for item in delivery)
    facts["inProgress"] = sum(
        vocabulary.status_role(item["status"]) == "active" for item in planned)
    if any(status["name"] == "bug-gap" for status in vocabulary.vocab["statuses"]):
        facts["bugs"] = sum(item["status"] == "bug-gap" for item in planned)
    if config is not None:
        gated = {gate["item"] for gate in _records(config.get("gates"), "item")}
        facts["blocked"] = sum(
            item["id"] in gated and item["status"] not in done for item in planned)
        facts["release"] = _release(planned, done, config)
    return facts


def shipped_dates(history: dict) -> tuple[datetime, list[datetime]] | None:
    """When the ledger was last written, and when each item first shipped."""
    updated = parse_stamp(history.get("updatedAt")) if isinstance(history, dict) else None
    if updated is None or not isinstance(history.get("items"), dict):
        return None
    first: dict[str, datetime] = {}
    for transition in lifecycle_transitions(history):
        if transition.shipped:
            first.setdefault(transition.item_id, transition.at)
    return updated, list(first.values())


def shipped_recently(ledger, now: datetime) -> int | None:
    if ledger is None or now - ledger[0] > RECENT:
        return None
    return sum(now - RECENT <= at <= now for at in ledger[1])


def story_route(page: bytes) -> str | None:
    """How this project's built map addresses one story; old builds cannot."""
    if _named(page, b"vizzer-story-route") == b"#constellation?story=":
        return "#constellation?story="
    if b"function openRequestedStory" in page:
        return "#dashboard?story="
    if b"function applyStoryRoute" in page:
        return "#story/"
    return None


def _named(page: bytes, name: bytes) -> bytes | None:
    """What a page of this engine says about itself, near its start."""
    found = re.search(rb'<meta name="' + name + rb'" content="([^"<>]{0,500})">', page[:1 << 16])
    return found and found.group(1)


def page_views(page: bytes) -> set[str]:
    """The views this project's built map has, of those the hub can name."""
    known = {name for name, _ in VIEWS}
    said = _named(page, b"vizzer-views")
    if said is not None:
        return known & set(said.decode("ascii", "ignore").split())
    # Older engines do not say; their script holds the list. Bounded, so no page is slow.
    for match in re.finditer(rb"new Set\(\[([^\[\]]{0,2000})\]\)", page):
        names = {name.decode("ascii") for name in re.findall(rb"['\"`]([a-z]+)['\"`]", match.group(1))}
        if "constellation" in names:
            return known & names
    return set()


def question_url(url: str | None, route: str | None, story: str | None) -> str | None:
    return url + route + quote(story, safe="") if url and route and story else None


def latest(*stamps: str | None) -> str | None:
    """The later of these times; one that cannot be read does not count."""
    known = []
    for stamp in stamps:
        try:
            at = parse_stamp(stamp)
        except OverflowError:
            continue
        if at is not None:
            known.append((at, stamp))
    return max(known)[1] if known else None


def freshness(graph_exists: bool, readable: bool, refreshed: str | None,
              now: datetime) -> tuple[str, int | None]:
    """How far the figures can be trusted: fresh, old, unreadable or none."""
    at = parse_stamp(refreshed)
    age = None if at is None else max(0, (now - at).days)
    if not graph_exists:
        return "none", None
    if not readable:
        return "unreadable", age
    return ("fresh" if at is not None and now - at <= STALE_AFTER else "old"), age


def summary(rows: list[dict]) -> dict:
    """Totals with coverage: progress is fresh-only; questions are source-backed."""
    fresh = [row for row in rows if row["data"] == "fresh"]

    def total(key: str, source: list[dict] = fresh) -> dict:
        known = [row[key] for row in source if row[key] is not None]
        return {"value": sum(known) if known else None, "projects": len(known)}

    return {"projects": len(rows), "oldOrNoData": len(rows) - len(fresh),
            "openQuestions": total("openQuestions", rows),
            **{key: total(key) for key in ("inProgress", "shippedRecently")}}
