"""Choose the owner's next review rows from indexed testing facts."""
from __future__ import annotations

from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from urllib.parse import urlencode

from .testing_facts import machine_selectors, machine_targets, passed_on, target_runs, unseen_merges
from .velocity import parse_stamp


def event_time(event):
    return parse_stamp(event.get("recordedAt", event.get("at", ""))) or datetime.min.replace(tzinfo=timezone.utc)


def identity(event):
    return {field: event[field] for field in ("build", "commit") if field in event}


def same_build(left, right):
    """A number and a commit are independent identifiers. Compare shared fields only."""
    common = left.keys() & right.keys()
    return bool(common) and all(left[field] == right[field] for field in common)


def newest_build(agent, result, offer):
    """The build of the newest agent run or test run. A verdict of the owner is about a build, and makes none newer."""
    told = identity(agent)
    # An offer only repeats recorded results, so it counts when those are gone.
    tested = identity(result or offer)
    at = parse_stamp(result["at"]) if result else event_time(offer)
    if not told or tested and not same_build(tested, told) and at > event_time(agent):
        return tested
    return told


def build_facts(state, result_index):
    """One pass over the per-row latest runs and machine results."""
    latest = {}
    owners = {}
    offers = {}
    state = state or {}
    run_groups = [state["buildRuns"]] if "buildRuns" in state else (
        target_runs(row) for plan in state.get("plans", []) for row in plan["rows"])
    for group in run_groups:
        for target, runs in group.items():
            for actor, event in runs.items():
                known = {"owner": owners, "offer": offers}.get(actor, latest)
                if target not in known or event_time(event) >= event_time(known[target]):
                    known[target] = event
    named = set(latest) | set(owners) | set(offers)
    targets = sorted((named | result_index.targets) - {""})
    if not targets or "" in named:
        targets.append("")
    return [{"target": target, "newest": newest_build(latest.get(target, {}), result_index.newest.get(target), offers.get(target, {})),
             "lastTested": identity(owners.get(target, {}))} for target in targets]


def row_machine(row, story, target, newest, index, results, merges, covered, blobs):
    if row.get("machineCheck"):
        return "passed"
    if "tests" not in row:
        if not story:
            return "unknown"
        return story["machineTargets"].get(target, {}).get("state", story["machineWithoutResult"])
    _, tests = machine_selectors(row["tests"], index, results, merges, covered, blobs)
    if passed_on(tests, target, newest.get("commit")):
        return "passed"
    return machine_targets(tests, merges, covered, blobs, results.available, targets=[target])[target]["state"]


MACHINE_HELD = {
    "not checked": "No test is named and no reason is given.",
    "test missing": "A named test does not exist.",
    "failed": "A named test failed on this target.",
    "not run": "A named test has not passed on this target.",
    "out of date": "The tests passed before a recorded change.",
    "unknown": "The test results cannot be established.",
}


def unfinished_dependencies(items, done, questions=()):
    """Stories with something unbuilt, or undecided, behind them: two sets, each walked once."""
    needed_by = defaultdict(list)
    unbuilt = set()
    for item in items.values():
        for dep in item.deps:
            needed_by[dep].append(item.id)
            if dep not in items or items[dep].status not in done:
                unbuilt.add(item.id)
    undecided = {question.story_id for question in questions}
    for found in (unbuilt, undecided):
        queue = deque(found)
        while queue:
            for item_id in needed_by[queue.popleft()]:
                if item_id not in found:
                    found.add(item_id)
                    queue.append(item_id)
    return unbuilt, undecided


NOTHING_BEHIND = (frozenset(), frozenset())


def held_reason(row, story, item, target, newest, done, behind, index, results, merges, covered, blobs):
    """`behind` is what `unfinished_dependencies` found. The owner named the main jobs, so those rows get NOTHING_BEHIND."""
    if item is None or item.status not in done:
        return "The story is not finished."
    if item.id in behind[0]:
        return "A story it needs is not finished."
    if item.id in behind[1]:
        return "A question about this story or a story it needs is still open."
    machine = row_machine(row, story, target, newest, index, results, merges, covered, blobs)
    if machine != "passed":
        return MACHINE_HELD[machine]
    agent = target_runs(row).get(target, {}).get("agent")
    if not agent:
        return "No agent has tried it on this target yet."
    if newest and not same_build(newest, identity(agent)):
        return "No agent has tried it on the newest build yet."
    if agent["verdict"] in {"fail", "blocked"}:
        return "An agent could not complete it."
    return ""


def next_lists(state, reviews, known, builds, stories, items, done, by_story, index, results, covered, blobs, behind=NOTHING_BEHIND):
    if not reviews:
        return {"message": "Reviews are switched off.", "lists": [], "held": {}}
    if not known:
        return {"message": "Review records cannot be read.", "lists": [], "held": {}}
    plans = state.get("plans", [])
    main = [plan for plan in plans if plan.get("mainJobs")]
    message = "More than one plan names the main jobs, so none of those plans is used." if len(main) > 1 else ""
    candidates = []
    for plan in plans:
        is_main = plan.get("mainJobs", False)
        if is_main and len(main) != 1:
            continue
        for row in plan["rows"]:
            story_id = row["source"]["itemId"]
            story = stories.get(story_id)
            if is_main:
                candidates.append((True, None, plan, row))
            elif story.get("visible", True) if story else story_id in items and items[story_id].status not in done:
                changed = max((merge.at for merge in by_story.get(story_id, []) if merge.visible), default=None)
                if changed is not None:
                    candidates.append((False, changed, plan, row))
    # Stable sort keeps authored main-job order and breaks equal changes by plan/row order.
    candidates = [candidate for candidate in candidates if candidate[0]] + sorted(
        (candidate for candidate in candidates if not candidate[0]), key=lambda candidate: candidate[1], reverse=True)
    lists = []
    held = {}
    for build in builds:
        target, newest = build["target"], build["newest"]
        offered = []
        reasons = Counter()
        for is_main, changed, plan, row in candidates:
            story_id = row["source"]["itemId"]
            owner = target_runs(row).get(target, {}).get("owner")
            if owner:
                if is_main and owner["verdict"] == "pass" and same_build(newest, identity(owner)):
                    continue
                if not is_main and not unseen_merges([merge for merge in by_story[story_id] if merge.visible], owner, covered):
                    continue
            reason = held_reason(row, stories.get(story_id), items.get(story_id), target, newest,
                                 done, NOTHING_BEHIND if is_main else behind, index, results, by_story.get(story_id, []), covered, blobs)
            if reason:
                reasons[reason] += 1
                held.setdefault(story_id, {}).setdefault(target, Counter())[reason] += 1
                continue
            address = {"plan": plan["id"], "row": row["id"]}
            if target:
                address["target"] = target
            elif any(build["target"] for build in builds):
                address["target"] = ""
            offered.append({"title": row.get("title", row["id"]), "href": "constellation.html#reviews?" + urlencode(address),
                            "minutes": row.get("minutes"), "machineCheck": row.get("machineCheck")})
        shown = offered[:10]

        def total(rows):
            return sum(row["minutes"] for row in rows) if rows and all(row["minutes"] is not None for row in rows) else None
        lists.append({**build, "rows": shown, "waiting": len(offered) - len(shown),
                      "minutes": total(shown), "allMinutes": total(offered),
                      "held": dict(reasons)})
    return {"message": message, "lists": lists, "held": held}
