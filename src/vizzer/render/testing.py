"""Refresh-time collection and rendering of the Testing view."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from importlib.resources import files
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import time
from urllib.parse import urlencode

from .. import testing_facts as facts
from .. import testing_next as next_facts
from ..review_service import review_testing_state
from ..review_contract import ReviewContractError
from .perspective_common import capability_for
from .vision import _script_safe, _style_safe
from .velocity import _merges
from ..velocity import PR_SUBJECT, parse_stamp
from ..test_results import read_record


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


def _test_index(root: Path, blobs=None) -> facts.TestIndex:
    try:
        result = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=root, check=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
        paths = result.stdout.decode("utf-8").split("\0")
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return facts.TestIndex(None)
    texts = {}
    for relative in set(paths):
        path = root / relative
        if not facts.is_test_file(relative) or not os.path.lexists(path):
            continue
        texts[relative] = None
        try:
            if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
                continue
            status = path.stat()
            if not stat.S_ISREG(status.st_mode) or status.st_size > MAX_TEXT_BYTES:
                continue
            raw = path.read_bytes()
            if len(raw) > MAX_TEXT_BYTES:
                continue
            if blobs is not None:
                blobs[relative] = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
            texts[relative] = raw.decode("utf-8")
        except (OSError, UnicodeError, ValueError):
            pass
    return facts.TestIndex(texts)


def _commit_metadata(root, commits, deadline):
    """Look up all tested trees and dates together, including missing objects."""
    result = subprocess.run(["git", "cat-file", "--batch"], cwd=root, check=True,
                            input=("".join(commit + "\n" for commit in commits)).encode(),
                            capture_output=True, timeout=max(0.01, deadline - time.monotonic()))
    data = result.stdout
    offset = 0
    metadata = {}
    for commit in commits:
        end = data.index(b"\n", offset)
        header = data[offset:end].split()
        offset = end + 1
        if len(header) == 2 and header[1] == b"missing":
            continue
        size = int(header[2])
        body = data[offset:offset + size]
        offset += size + 1
        if header[1] != b"commit":
            continue
        tree = body.split(b"\n", 1)[0].split()[1].decode("ascii")
        committer = next(line for line in body.split(b"\n\n", 1)[0].splitlines() if line.startswith(b"committer "))
        at = datetime.fromtimestamp(int(committer.rsplit(b" ", 2)[1]), timezone.utc)
        metadata[commit] = tree, at
    return metadata


def _covered_merges(root, results, merges, ref, oldest):
    """One bounded range log per recent tested commit, with shared metadata lookup."""
    times = {}
    for entry in results:
        at = parse_stamp(entry["at"])
        times[entry["commit"]] = max(at, times.get(entry["commit"], at))
    commits = sorted(times, key=times.get, reverse=True)
    coverage = dict.fromkeys(commits, "tested commit exceeds refresh history limit")
    if not ref or oldest is None:
        return dict.fromkeys(commits, "merge history unavailable")
    recent = commits[:50]
    if not recent:
        return coverage
    deadline = time.monotonic() + 5
    try:
        metadata = _commit_metadata(root, recent, deadline)
    except (OSError, subprocess.SubprocessError, ValueError, IndexError, StopIteration, OverflowError):
        return dict.fromkeys(commits, "tested commit metadata unavailable")
    numbers = {merge.number for merge in merges}
    for commit in recent:
        if commit not in metadata:
            coverage[commit] = "tested commit unavailable"
            continue
        tree, at = metadata[commit]
        if oldest > at:
            coverage[commit] = "merge history does not reach back to the tested commit"
            continue
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            coverage[commit] = "merge history lookup timed out"
            continue
        try:
            log = subprocess.run(["git", "log", "--format=%H%x09%P%x09%T%x09%s", "--max-count=100001",
                                  f"{commit}..{ref}", "--"], cwd=root, check=True,
                                 capture_output=True, timeout=remaining).stdout.decode("utf-8", errors="replace")
            rows = [line.split("\t", 3) for line in log.splitlines()]
            if len(rows) > 100000 or any(len(row) != 4 for row in rows):
                raise ValueError("merge log exceeds limit")
            outside = {row[0] for row in rows}
            absent = set()
            for _, parents, merge_tree, subject in rows:
                match = PR_SUBJECT.search(subject)
                if not match:
                    continue
                parents = parents.split()
                if merge_tree != tree and not (len(parents) > 1 and all(parent not in outside for parent in parents[1:])):
                    absent.add(int(match.group(1) or match.group(2)))
            coverage[commit] = numbers - absent
        except (OSError, subprocess.SubprocessError, ValueError):
            coverage[commit] = "cannot compare tested commit with merge history"
    return coverage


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


def collect(graph, cfg, root: Path, *, refresh: bool = False, today: date | None = None,
            from_hub: bool = False) -> tuple[dict, tuple[Path, str] | None]:
    today = today or date.today()
    blobs = {}
    index = _test_index(root, blobs)
    try:
        records = read_record(root)
    except (OSError, ValueError, TypeError, OverflowError, RuntimeError):
        records = None
    result_index = facts.ResultIndex(records)
    reviews = cfg.get("reviews.enabled", False)
    state = None
    if reviews:
        try:
            state = review_testing_state(cfg, root)
        except (ReviewContractError, OSError, ValueError):
            pass
    known = state is not None and not state.get("warnings")
    rows = facts.review_rows(state)
    builds = next_facts.build_facts(state, result_index)
    owner_targets = [build["target"] for build in builds] if reviews and any(build["target"] for build in builds) else []
    items = {item.id: item for item in graph.items}
    history = _ready_history(root) if reviews else None
    dates = history["rows"] if history else {}
    unknown_since = set(history["unknownSince"]) if history else set()
    recorded = set(history["recorded"]) if history else set()
    entry = None
    if refresh and reviews and known and not owner_targets:
        dates = facts.ready_dates(rows, dates, today)
        unknown_since = unknown_since.intersection(dates) if history else set(dates)
        recorded = facts.recorded_rows(rows, recorded)
        entry = (root / READY_PATH, json.dumps({"schema": 1, "rows": dates, "recorded": sorted(recorded),
                 "unknownSince": sorted(unknown_since)}, sort_keys=True) + "\n")
    merges, ref, warnings = _merges(graph, cfg, root)
    merges_known = bool(ref) and not warnings
    oldest = min((merge.at for merge in merges), default=None) if merges_known else None
    judged = [{"commit": run["owner"]["commit"], "at": run["owner"]["recordedAt"]} for group in rows.values() for row in group
              for run in facts.target_runs(row).values() if run.get("owner", {}).get("commit")]
    covered = _covered_merges(root, [*(records or []), *judged], merges, ref, oldest)
    # No product change in any merge means that the project has not said where its product source is.
    product_known = any(merge.visible for merge in merges)
    by_story = defaultdict(list)
    for merge in merges:
        for story_id in merge.stories:
            by_story[story_id].append(merge)
    done = cfg.done_statuses()
    behind = next_facts.unfinished_dependencies(items, done, graph.owner_questions)
    newest_by_target = {build["target"]: build["newest"] for build in builds}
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
    target_ready = {}
    result_groups = {}
    areas = {}
    finished = [(item, _read_text(root, item.source["path"]) if item.source.get("path") else None)
                for item in sorted(graph.items, key=lambda item: (item.title.casefold(), item.id))
                if item.id.startswith("story:") and item.role == "delivery" and item.status in done]
    index.bundles = facts.test_bundles(text for _, text in finished)
    for item, text in finished:
        story = facts.story_facts(item, text, index, rows.get(item.id, []), by_story[item.id],
                                  oldest, reviews, known, dates, today, unknown_since, product_known, recorded,
                                  result_index, covered, blobs)
        story["ownerTargets"] = {}
        if reviews and story["visible"] and owner_targets:
            row_group = rows.get(item.id, [])
            verdicts = []
            # The legacy aggregate can have seen readiness on a different target.
            story["reasons"] = [reason for reason in story["reasons"] if reason != facts.REASONS[4]]
            story["uncertainReasons"] = [reason for reason in story["uncertainReasons"] if reason != facts.REASONS[4]]
            for target in owner_targets:
                target_rows = facts.rows_on_target(row_group, target)
                owner, detail, at, target_verdicts = facts.owner_state(target_rows, by_story[item.id], oldest, known, covered)
                if text is None or not known or any(row["key"] in recorded and not row["latest"] for row in target_rows):
                    owner, detail = "unknown", "Review records are unavailable."
                if owner in {"ready", "held"} and at is None:
                    newest = newest_by_target[target]
                    reasons = [next_facts.held_reason(row, story, item, target, newest, done,
                               next_facts.NOTHING_BEHIND if row["mainJob"] else behind, index, result_index, by_story[item.id], covered, blobs) for row in target_rows]
                    if reasons and all(reasons):
                        owner, detail = "held", reasons[0]
                    elif reasons:
                        owner, detail = "ready", "This row is ready for you."
                        ready = [row for row, reason in zip(target_rows, reasons) if not reason and facts.ready_row(row)]
                        for row in ready:
                            key = row["key"]
                            if refresh:
                                target_ready[key] = min(dates.get(key, today.isoformat()), today.isoformat())
                            if key not in dates or key in unknown_since:
                                if facts.REASONS[4] not in story["uncertainReasons"]:
                                    story["uncertainReasons"].append(facts.REASONS[4])
                        ready_days = [dates[row["key"]] for row in ready if row["key"] in dates]
                        if ready_days:
                            detail += f" First seen ready on {min(ready_days)}."
                        target_rows = ready
                story["ownerTargets"][target] = {"state": owner, "detail": detail}
                verdicts.extend(target_verdicts)
                for reason in facts.blind_spots(story["machine"], owner, target_rows, by_story[item.id], at, dates, today):
                    if reason not in story["reasons"]:
                        story["reasons"].append(reason)
                if owner == "unknown":
                    story["uncertainReasons"] = sorted(set(story["uncertainReasons"]) | set(facts.REASONS[2:]))
                if owner == "failed" and oldest is not None and oldest <= at and not any(merge.at > at for merge in by_story[item.id]):
                    newest_owner = max((row["latest"]["owner"] for row in target_rows if "owner" in row["latest"]), key=next_facts.event_time)
                    if not newest_owner.get("note", "").strip() and facts.FAIL_REASON not in story["reasons"]:
                        story["reasons"].append(facts.FAIL_REASON)
            story["verdicts"] = verdicts
            story["reasons"].sort(key=facts.BLIND_ORDER.index)
        # Stories often name the same file. Embed its results only once.
        for test in story["tests"]:
            entries = test.pop("results")
            if entries and test["name"] not in result_groups:
                result_groups[test["name"]] = [{key: value for key, value in entry.items() if key != "blob"}
                                               for entry in entries]
        story["href"] = "constellation.html#constellation?" + urlencode({"story": item.id})
        if from_hub:
            story["file"] = item.source.get("path") or ""
        stories[item.id] = story
        for area_id, title in _area_ids(item, configured_areas, groups):
            area = areas.setdefault(area_id, {"id": area_id, "title": title, "stories": []})
            area["stories"].append(item.id)
    if refresh and reviews and known and owner_targets:
        scoped_rows = {item_id: [row for target in owner_targets for row in facts.rows_on_target(group, target)]
                       for item_id, group in rows.items()}
        recorded = facts.recorded_rows(scoped_rows, recorded)
        unknown_since = unknown_since.intersection(target_ready) if history else set(target_ready)
        entry = (root / READY_PATH, json.dumps({"schema": 1, "rows": target_ready, "recorded": sorted(recorded),
                 "unknownSince": sorted(unknown_since)}, sort_keys=True) + "\n")
    next_review = next_facts.next_lists(state, reviews, known, builds, stories, items, done, by_story, index,
                                        result_index, covered, blobs, behind)
    held = next_review.pop("held")
    for item_id, targets_held in held.items():
        item = items.get(item_id)
        area_ids = _area_ids(item, configured_areas, groups) if item else [("unassigned", "Unassigned")]
        for area_id, title in area_ids:
            area = areas.setdefault(area_id, {"id": area_id, "title": title, "stories": []})
            for target, reasons in targets_held.items():
                area.setdefault("held", {}).setdefault(target, Counter()).update(reasons)
    titles = Counter(area["title"] for area in areas.values())
    for area in areas.values():
        if titles[area["title"]] > 1:  # the same name in two parts of the product
            area["title"] += f" ({area['id'].split(':', 1)[-1].split('/')[0]})"
        area.update(facts.area_totals([stories[item_id] for item_id in area["stories"]], sorted(result_index.targets)))
        area["ownerTargets"] = {target: dict(Counter(stories[item_id]["ownerTargets"][target]["state"]
                                      for item_id in area["stories"] if target in stories[item_id]["ownerTargets"]))
                                for target in owner_targets}
        area.setdefault("held", {})
    reasons = list(facts.BLIND_ORDER if reviews else
                   (facts.FAIL_REASON, *facts.REASONS[:2], facts.REASONS[3], facts.NO_RUN_REASON))
    if records == []:
        reasons = [reason for reason in reasons if reason not in (facts.FAIL_REASON, facts.NO_RUN_REASON)]
    blind_groups = [{"reason": reason, "stories": [story["id"] for story in stories.values()
                    if story["reasons"] and story["reasons"][0] == reason],
                    "unknown": any(reason in story["uncertainReasons"] for story in stories.values())}
                    for reason in reasons]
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
    return {**({"fromHub": True} if from_hub else {}),
            "nextReview": next_review, "ownerTargets": owner_targets, "projectName": cfg.get("project.name", "Project"), "reviews": reviews,
            "stories": stories, "resultGroups": result_groups, "resultStatus": "unknown" if records is None else "recorded" if records else "empty",
            "targets": sorted(result_index.targets), "areas": sorted(areas.values(), key=lambda area: area["title"].casefold()),
            "blindGroups": blind_groups, "unchecked": unchecked if reviews and known else None,
            "unknownChecks": sum(story["owner"] is not None and story["checked"] is None for story in stories.values()),
            "unnamedMerges": sum(not merge.stories for merge in merges) if merges_known else None,
            "mergeHistoryKnown": oldest is not None and not any(
                (at := parse_stamp(verdict["at"])) is None or at < oldest
                for story in stories.values() for verdict in story["verdicts"]), "start": start}, entry


def stage_testing(graph, cfg, root: Path) -> tuple[Path, str] | None:
    graph.testing_page, entry = collect(graph, cfg, root, refresh=True)
    return entry


def render(graph, cfg, root: Path, *, props=None) -> dict[str, str]:
    if props is None:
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
