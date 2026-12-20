"""Durable build-staging records and release-guide data."""
from __future__ import annotations

import json
import os
import stat
from pathlib import Path
from urllib.parse import quote

try:
    import fcntl
except ImportError:  # pragma: no cover - the review launcher itself is POSIX-only
    fcntl = None

from .config import Config
from .journey import journey_readiness
from .model import Graph, Item
from .release_dates import forecast_anchor, release_forecasts, release_targets, target_line
from .render.perspective_common import capability_for
from .render.story_map import _stories
from .review_adapters import load_adapter_registry
from .review_service import (
    ReviewServiceError, _load_plan_file, _plan_candidates, review_paths,
)
from .story_sidebar import canonical_story_sections


_REQUIRED_RECORD_FIELDS = ("story", "planId", "rowId", "launchId", "stagedAt")


def _staged_log_path(cfg: Config, root: Path) -> Path:
    return Path(root) / str(cfg.get("reviews.staged_log"))


def _open_log_folder(root: Path, parts: tuple[str, ...]) -> int:
    """Open the log's folder one component at a time, never following a link.

    Each step is opened relative to the previous descriptor with O_NOFOLLOW, so
    a folder swapped for a symlink after any check still cannot redirect the
    write out of the project.
    """
    directory = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(Path(root).resolve(), directory)
    try:
        for part in parts:
            try:
                os.mkdir(part, 0o755, dir_fd=fd)
            except FileExistsError:
                pass
            try:
                child = os.open(part, directory, dir_fd=fd)
            except OSError as exc:
                raise OSError(f"staged build log folder {part!r} may not be a symlink "
                              f"or a file: {exc.strerror or exc}") from exc
            os.close(fd)
            fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


def _write_all(fd: int, data: bytes) -> None:
    while data:
        written = os.write(fd, data)
        if written <= 0:
            raise OSError("staged build log write made no progress")
        data = data[written:]


def record_staged(cfg: Config, root: Path, record: dict) -> None:
    """Append one durable staged-build record while holding its sibling lock."""
    if fcntl is None:
        raise OSError("staged build records need a POSIX file lock")
    relative = Path(str(cfg.get("reviews.staged_log")))
    folder_fd = _open_log_folder(root, relative.parts[:-1])
    try:
        nofollow = getattr(os, "O_NOFOLLOW", 0)
        lock_fd = os.open(".staged-builds.lock", os.O_CREAT | os.O_RDWR | nofollow, 0o600,
                          dir_fd=folder_fd)
        try:
            fcntl.flock(lock_fd, fcntl.LOCK_EX)
            log_fd = os.open(relative.name, os.O_CREAT | os.O_RDWR | os.O_APPEND | nofollow,
                             0o600, dir_fd=folder_fd)
            try:
                metadata = os.fstat(log_fd)
                if not stat.S_ISREG(metadata.st_mode):
                    raise OSError("staged build log must be a regular file")
                data = (json.dumps(record, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
                # A write that failed midway left a line with no end; close it
                # so this record starts on a line of its own.
                if metadata.st_size and os.pread(log_fd, 1, metadata.st_size - 1) != b"\n":
                    data = b"\n" + data
                _write_all(log_fd, data)
            finally:
                os.close(log_fd)
        finally:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            os.close(lock_fd)
    finally:
        os.close(folder_fd)


def staged_builds(cfg: Config, root: Path, release: str | None = None) -> dict[str, dict]:
    """Return the newest well-formed staging event for each Story.

    With ``release``, only events staged for that release (or whose release was
    unknown at launch) count. The log is append-only, so among events with the
    same stamp the later line is the newer one.
    """
    path = _staged_log_path(cfg, root)
    if not path.is_file() or path.is_symlink():
        return {}
    latest: dict[str, dict] = {}
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeError):
        return {}
    for line in lines:
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if (not isinstance(record, dict)
                or not all(isinstance(record.get(field), str) for field in _REQUIRED_RECORD_FIELDS)):
            continue
        if release is not None and record.get("release") not in (None, release):
            continue
        previous = latest.get(record["story"])
        if previous is None or record["stagedAt"] >= previous["stagedAt"]:
            latest[record["story"]] = record
    return latest


def _release_from_checked_in_graph(root: Path, story_id: object) -> str | None:
    """Read the launch Story's release from the checked-in graph without a CLI cycle."""
    if not isinstance(story_id, str):
        return None
    path = Path(root) / "vizzer" / "vizzer-graph.json"
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        return None
    items = payload.get("items") if isinstance(payload, dict) else None
    if not isinstance(items, list):
        return None
    for item in items:
        if isinstance(item, dict) and item.get("id") == story_id:
            release = item.get("release")
            return release if isinstance(release, str) else None
    return None


def staged_record_for_launch(root: Path, row: dict, record: dict, build: dict | None) -> dict:
    """Project the successful launch state into its durable guide event."""
    story_id = row.get("source", {}).get("itemId") if isinstance(row.get("source"), dict) else None
    event = {
        "story": story_id,
        "release": _release_from_checked_in_graph(root, story_id),
        "planId": record["planId"],
        "rowId": record["rowId"],
        "launchId": record["launchId"],
        "stagedAt": record["startedAt"],
    }
    if build is not None:
        event["build"] = build
    return event


def _review_checks(cfg: Config, root: Path) -> dict[str, list[str]]:
    """Definition-of-Done lines per Story, loading each review plan once."""
    if not cfg.get("reviews.enabled", False):
        return {}
    try:
        paths = review_paths(cfg, root)
        candidates = _plan_candidates(paths)
        registry = load_adapter_registry(cfg, root)
    except (OSError, ValueError, ReviewServiceError):
        return {}
    checks: dict[str, list[str]] = {}
    for candidate in candidates:
        try:
            plan = _load_plan_file(candidate, registry, root)
        except (OSError, ValueError, ReviewServiceError):
            continue
        for row in plan.get("rows", []):
            if (isinstance(row, dict) and isinstance(row.get("source"), dict)
                    and isinstance(row["source"].get("itemId"), str)):
                checks.setdefault(row["source"]["itemId"], []).extend(value for value in row.get("definitionOfDone", [])
                              if isinstance(value, str))
    return checks


def _acceptance_checks(item: Item, root: Path) -> list[str]:
    raw_path = item.source.get("path")
    if not isinstance(raw_path, str) or not raw_path:
        return []
    try:
        project = Path(root).resolve()
        path = (project / raw_path).resolve()
        path.relative_to(project)
        acceptance = canonical_story_sections(path.read_text(encoding="utf-8")).get(
            "acceptance", ""
        )
    except (OSError, UnicodeError, ValueError):
        return []
    return [line[2:].strip() for line in acceptance.splitlines()
            if line.startswith(("- ", "* ")) and line[2:].strip()]


def _checks(item: Item, root: Path, review_checks: dict[str, list[str]]) -> list[str]:
    result: list[str] = []
    for value in _acceptance_checks(item, root) + review_checks.get(item.id, []):
        if value not in result:
            result.append(value)
    return result


def _item_data(item: Item, graph: Graph, cfg: Config, root: Path,
               staged: dict[str, dict], review_checks: dict[str, list[str]]) -> dict:
    record = staged.get(item.id)
    result = {"id": item.id, "title": item.title, "status": item.status,
              "testable": record is not None, "build": None, "where": "",
              "check": _checks(item, root, review_checks), "waitsOn": "", "reviewLink": ""}
    if record is not None:
        build = record.get("build")
        build_id = build.get("id") if isinstance(build, dict) and isinstance(build.get("id"), str) else None
        result["build"] = build_id
        location = f"Reviews › {record['planId']} › {record['rowId']} · build "
        result["where"] = location + (build_id if build_id is not None else "not recorded")
        result["reviewLink"] = ("constellation.html#reviews?plan="
                                f"{quote(record['planId'], safe='')}&row="
                                f"{quote(record['rowId'], safe='')}")
        return result
    item_map = graph.item_map()
    waiting = []
    for dependency in item.deps:
        dependency_item = item_map.get(dependency)
        dependency_status = dependency_item.status if dependency_item is not None else "unknown"
        if dependency_status not in cfg.done_statuses():
            waiting.append(f"{dependency} ({dependency_status})")
    result["waitsOn"] = (", ".join(waiting) if waiting
                         else f"a build staged for review (now {item.status})")
    return result


def _target(graph: Graph, cfg: Config, root: Path, release_id: str) -> str | None:
    targets = release_targets(cfg)
    if release_id not in targets:
        return None
    anchor = forecast_anchor(graph, cfg, root)
    if anchor is None:
        target = targets[release_id]
        return f"Target {target['target']} ({target['state']}) · no history yet"
    return target_line(release_forecasts(graph, cfg, root, today=anchor)[release_id])


def build_release_guide(graph: Graph, cfg: Config, root: Path) -> dict:
    """Build deterministic renderer-neutral data for the owner release guide."""
    groups = {group.id: group for group in graph.groups}
    review_checks = _review_checks(cfg, root)
    stories = _stories(graph)
    # Exit conditions are journey metadata. Existing release-guide grouping
    # remains the original stage id/title shape for callers that compare it.
    declared_stages = [
        {"id": stage["id"], "title": stage["title"]}
        for stage in cfg.stages()
    ]
    readiness = journey_readiness(graph, cfg)
    releases = []
    for release_id in cfg.get("render.releases", []):
        release_stories = [item for item in stories if item.release == release_id]
        staged = staged_builds(cfg, root, release_id)
        stage_buckets: list[tuple[dict | None, list[Item]]] = []
        if declared_stages:
            for stage in declared_stages:
                selected = [item for item in release_stories
                            if item.facets.get("stage", [None])[0] == stage["id"]]
                if selected:
                    stage_buckets.append((stage, selected))
            unstaged = [item for item in release_stories if not item.facets.get("stage")]
            if unstaged:
                stage_buckets.append(({"id": "unstaged", "title": "Unstaged"}, unstaged))
        else:
            stage_buckets.append((None, release_stories))
        grouped = []
        for stage, selected in stage_buckets:
            by_capability: dict[str, list[Item]] = {}
            for item in selected:
                by_capability.setdefault(capability_for(item, groups), []).append(item)
            capabilities = []
            for capability_id in sorted(by_capability):
                items = sorted(by_capability[capability_id], key=lambda item: item.id)
                title = groups[capability_id].title if capability_id in groups else capability_id
                shipped = sum(item.status in cfg.done_statuses() for item in items)
                capabilities.append({"id": capability_id, "title": title,
                                     "status": f"{shipped} of {len(items)} shipped",
                                     "items": [_item_data(item, graph, cfg, root, staged, review_checks)
                                               for item in items]})
            if capabilities:
                grouped.append({"stage": stage, "capabilities": capabilities})
        release = {"id": release_id, "target": _target(graph, cfg, root, release_id),
                   "groups": grouped}
        if readiness:
            release["readiness"] = readiness[release_id]
        releases.append(release)
    return {"releases": releases}
