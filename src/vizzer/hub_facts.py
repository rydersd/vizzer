"""A project's dashboard figures, from files its engine already writes.

Each figure follows the rule of the project's own views. None means the figure
cannot be worked out; it is never shown as zero.
"""
from __future__ import annotations

from datetime import datetime, timedelta
import re
from urllib.parse import quote

from . import checks
from .config import Config, ConfigError, parse_toml_subset
from .priority import _string_list
from .velocity import lifecycle_transitions, parse_stamp

FIGURES = ("total", "shipped", "inProgress", "blocked", "bugs", "release", "openQuestions", "failingChecks")
STALE_AFTER = timedelta(days=7)
RECENT = timedelta(days=7)
STEP_LIMIT = 12
VIEWS = (("constellation", "Map"), ("dashboard", "Dashboard"), ("roadmap", "Roadmap"),
         ("velocity", "Velocity"), ("workstreams", "Workstreams"), ("journeys", "Journeys"),
         ("bugs", "Bug pulse"), ("structure", "Structure"), ("features", "Features"),
         ("completion", "Completion"), ("reviews", "Reviews"), ("ledgers", "Ledgers"),
         ("table", "Table"))


def failing_checks(root, config):
    # The hub reads only the cached provider answer and local reports.
    return checks.payload(root, section(config, "ci").get("github", True))["failing"]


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


def next_steps(graph: dict, config: dict | None, state: dict | None = None) -> list[dict]:
    """Suggest unfinished stories without modifying the graph or planning overlay.

    The graph's vocabulary, rather than the hub's vocabulary, determines whether
    a status is active, ready, done or on hold. Missing prerequisites are
    conservatively treated as unfinished.
    """
    vocabulary = _vocabulary(graph)
    items = graph.get("items")
    if vocabulary is None or not isinstance(items, list):
        return []
    source = section(section(config, "sources"), "spec_tree")
    kind = source.get("item_kind", "story")
    if not isinstance(kind, str) or not kind:
        return []
    by_id = {item["id"]: item for item in items if isinstance(item, dict)
             and isinstance(item.get("id"), str) and isinstance(item.get("status"), str)}
    done = vocabulary.done_statuses()
    statuses = {status["name"] for status in vocabulary.vocab["statuses"]}
    state = state if isinstance(state, dict) else {}
    deferred = set(value for value in state.get("defer", []) if isinstance(value, str))

    def dependencies(item):
        value = item.get("deps", [])
        return [dep for dep in value if isinstance(dep, str)] if isinstance(value, list) else []

    stories = {key: item for key, item in by_id.items() if key.startswith(kind + ":")}
    unfinished = {key for key, item in stories.items() if item["status"] not in done}
    # Collapse cycles, then propagate bitsets through the component DAG. Each
    # edge is traversed a bounded number of times, even for long chains.
    edges = {key: [dep for dep in dependencies(stories[key]) if dep in unfinished]
             for key in unfinished}
    reverse = {key: [] for key in unfinished}
    for key, deps in edges.items():
        for dep in deps:
            reverse[dep].append(key)
    seen, finish = set(), []
    for key in unfinished:
        if key in seen:
            continue
        seen.add(key)
        stack = [(key, iter(edges[key]))]
        while stack:
            node, children = stack[-1]
            child = next(children, None)
            if child is None:
                finish.append(node)
                stack.pop()
            elif child not in seen:
                seen.add(child)
                stack.append((child, iter(edges[child])))
    component, groups = {}, []
    for key in reversed(finish):
        if key in component:
            continue
        index = len(groups)
        group, stack = [], [key]
        component[key] = index
        while stack:
            node = stack.pop()
            group.append(node)
            for child in reverse[node]:
                if child not in component:
                    component[child] = index
                    stack.append(child)
        groups.append(group)
    outgoing = [set() for _ in groups]
    indegree = [0] * len(groups)
    for key, deps in edges.items():
        for dep in deps:
            a, b = component[key], component[dep]
            if a != b and b not in outgoing[a]:
                outgoing[a].add(b)
                indegree[b] += 1
    masks = [(1 << len(group)) - 1 for group in groups]
    # Bit positions must be unique across components.
    offset = 0
    for i, group in enumerate(groups):
        masks[i] <<= offset
        offset += len(group)
    queue = [i for i, degree in enumerate(indegree) if degree == 0]
    for index in queue:
        for target in outgoing[index]:
            masks[target] |= masks[index]
            indegree[target] -= 1
            if indegree[target] == 0:
                queue.append(target)
    unblocks = {key: bin(masks[component[key]]).count("1") - 1 for key in unfinished}

    result = []
    for key, item in stories.items():
        status = item["status"]
        if status not in statuses or status in done or status == "unknown" or key in deferred:
            continue
        role = vocabulary.status_role(status)
        bug = role == "regression" or status == "bug-gap"
        if role not in ("active", "ready", "regression"):
            continue
        waiting = any(dep not in by_id or by_id[dep]["status"] not in done
                      for dep in dependencies(item))
        if waiting and not (bug or role == "active"):
            continue
        idea = status == "idea"
        group = 0 if bug else 1 if role == "active" else 3 if idea else 2
        reason = ("Bug" if bug else "In progress" if role == "active" else
                  "Idea" if group == 3 else "Ready to build")
        count = unblocks[key]
        if count:
            reason += " · unblocks " + str(count) + (" story" if count == 1 else " stories")
        title = item.get("title")
        result.append({"id": key, "title": title if isinstance(title, str) and title else key,
                       "reason": reason, "unblocks": count, "group": group})
    result.sort(key=lambda row: (row["group"], -row["unblocks"], row["title"].casefold(), row["id"]))
    order = state.get("order", [])
    if isinstance(order, list):
        ranks = {item: index for index, item in enumerate(order) if isinstance(item, str)}
        result.sort(key=lambda row: ranks.get(row["id"], len(ranks)))
    return result


def step_lists(suggested: list[dict], overlay: dict | None, error: str = "") -> dict:
    state = overlay["state"] if overlay else {}
    placed = state.get("order", [])
    deferred = set(state.get("defer", []))
    ranks = {item: index for index, item in enumerate(placed)}
    rows = [{key: value for key, value in step.items() if key != "group"}
            for step in suggested if step["id"] not in deferred]
    for row in rows:
        row["placed"] = row["id"] in ranks
        row["url"] = None
    mine = sorted(rows, key=lambda row: ranks.get(row["id"], len(ranks)))
    unblocks = sorted(rows, key=lambda row: (-row["unblocks"], row["title"].casefold(), row["id"]))
    name = sorted(rows, key=lambda row: (row["title"].casefold(), row["id"]))
    return {"total": len(rows), "revision": overlay["revision"] if overlay else 0,
            "error": error, "lists": {"suggested": rows[:STEP_LIMIT], "mine": mine[:STEP_LIMIT],
                                      "unblocks": unblocks[:STEP_LIMIT], "name": name[:STEP_LIMIT]}}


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
    facts["_suggested"] = next_steps(graph, config)
    source = section(section(config, "sources"), "spec_tree")
    kind = source.get("item_kind", "story")
    facts["_itemIds"] = {item["id"] for item in items}
    facts["_storyIds"] = {item["id"] for item in items
                          if isinstance(kind, str) and item["id"].startswith(kind + ":")}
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
    online = [row for row in rows if not row.get("off")]
    fresh = [row for row in online if row["data"] == "fresh"]
    off = len(rows) - len(online)

    def total(key: str, source: list[dict] = fresh) -> dict:
        known = [row[key] for row in source if row[key] is not None]
        return {"value": sum(known) if known else None, "projects": len(known)}

    return {"projects": len(rows), "oldOrNoData": len(online) - len(fresh),
            **({"offProjects": off} if off else {}),
            "openQuestions": total("openQuestions", online),
            **{key: total(key) for key in ("inProgress", "shippedRecently")}}
