"""Polling refresh watcher for projects registered with the local hub."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import threading
import time
from typing import Callable, Optional

from .config import Config
from . import hub_engine
from .hub_refresh import run_refresh


_SKIP_DIRS = {".git", "node_modules", ".build", "DerivedData"}
_RETRY_SECONDS = (15.0, 30.0, 60.0, 120.0, 300.0, 600.0)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _inside(root: Path, value: str) -> Optional[Path]:
    """Return an in-project configured path, without following a leaf symlink."""
    if not isinstance(value, str) or not value:
        return None
    candidate = Path(value)
    if candidate.is_absolute() or ".." in candidate.parts:
        return None
    return root / candidate


def _glob_prefix(pattern: str) -> Path:
    """The literal directory portion before the first glob metacharacter."""
    parts = []
    for part in PurePosixPath(pattern).parts:
        if any(mark in part for mark in "*?["):
            break
        parts.append(part)
    if parts and "." in parts:
        return Path(".")
    return Path(*parts) if parts else Path(".")


def _glob_re(pattern: str) -> re.Pattern[str]:
    """Match project-relative globs while making ``**/`` include zero folders."""
    pieces = []
    index = 0
    while index < len(pattern):
        char = pattern[index]
        if char == "*":
            if index + 1 < len(pattern) and pattern[index + 1] == "*":
                index += 2
                if index < len(pattern) and pattern[index] == "/":
                    pieces.append("(?:.*/)?")
                    index += 1
                else:
                    pieces.append(".*")
                continue
            pieces.append("[^/]*")
        elif char == "?":
            pieces.append("[^/]")
        elif char == "[":
            end = pattern.find("]", index + 1)
            if end != -1:
                raw = pattern[index + 1:end]
                pieces.append("[" + ("^" if raw.startswith("!") else "") +
                              (raw[1:] if raw.startswith("!") else raw) + "]")
                index = end
            else:
                pieces.append(re.escape(char))
        else:
            pieces.append(re.escape(char))
        index += 1
    return re.compile("^" + "".join(pieces) + "$")


def _excluded(path: Path, root: Path, excluded_paths: set[Path]) -> bool:
    try:
        relative = path.relative_to(root)
    except ValueError:
        return True
    if any(part in _SKIP_DIRS for part in relative.parts):
        return True
    return any(path == item or item in path.parents for item in excluded_paths)


def _glob_files(root: Path, pattern: str, excluded_paths: set[Path]) -> set[Path]:
    """Expand a configured glob without descending into ignored directories.

    This runs every few seconds for as long as the hub is open, so the walk
    compares plain strings: Path arithmetic cost ten times the disk reads.
    """
    if not isinstance(pattern, str) or not pattern or pattern.startswith("/") \
            or ".." in PurePosixPath(pattern).parts:
        return set()
    prefix = root / _glob_prefix(pattern)
    if _excluded(prefix, root, excluded_paths) or prefix.is_symlink() or not prefix.exists():
        return set()
    matches = _glob_re(pattern).fullmatch
    if prefix.is_file():
        return {prefix} if matches(prefix.relative_to(root).as_posix()) else set()
    start = len(str(root)) + 1
    excluded = {str(path) for path in excluded_paths}
    found: set[Path] = set()
    pending = [str(prefix)]
    while pending:
        try:
            entries = list(os.scandir(pending.pop()))
        except OSError:
            continue
        for entry in entries:
            if entry.name in _SKIP_DIRS or entry.path in excluded:
                continue
            if entry.is_dir(follow_symlinks=False):
                pending.append(entry.path)
            elif matches(entry.path[start:].replace(os.sep, "/")) and not entry.is_dir():
                found.add(Path(entry.path))
    return found


def _head(root: Path) -> str:
    try:
        result = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "HEAD"],
            capture_output=True, text=True, timeout=5, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    return result.stdout.strip() if result.returncode == 0 else ""


def _configured_files(root: Path, cfg: Config) -> set[Path]:
    """Files read by refresh's configured source adapters and overlays."""
    excluded = _generated_paths(root, cfg)
    paths: set[Path] = {root / "vizzer" / "vizzer.toml", root / ".vizzer/runtime/test-results.json"}
    source_globs = (
        ("spec_tree", "glob"),
        ("ledgers", "glob"),
    )
    for source, field in source_globs:
        if cfg.get(f"sources.{source}.enabled", False):
            paths.update(_glob_files(root, cfg.get(f"sources.{source}.{field}", ""), excluded))
    for source, field in (("loose_docs", "globs"), ("todos", "globs")):
        if cfg.get(f"sources.{source}.enabled", False):
            patterns = cfg.get(f"sources.{source}.{field}", [])
            if not isinstance(patterns, list):
                raise ValueError(f"sources.{source}.{field} must be a list")
            for pattern in patterns:
                paths.update(_glob_files(root, pattern, excluded))
    for area in cfg.source_areas():
        # "none" marks an area no refresh reads, such as a folder of code.
        if area["adapter"] != "none" and _inside(root, area["path"]) is not None:
            paths.update(_glob_files(root, area["path"].rstrip("/") + "/**", excluded))
    if cfg.get("sources.conflicts.enabled", False):
        conflict = _inside(root, cfg.get("sources.conflicts.path", ""))
        if conflict is not None:
            paths.add(conflict)
    if cfg.get("sources.spec_tree.enabled", False):
        for field in ("dag_import", "foundation_index"):
            configured = _inside(root, cfg.get(f"sources.spec_tree.{field}", ""))
            if configured is not None:
                paths.add(configured)
    for dotted in ("activity.path", "questions.answers_path", "planning.overlay_path"):
        configured = _inside(root, cfg.get(dotted, ""))
        if configured is not None and not _excluded(configured, root, excluded):
            paths.add(configured)
    if cfg.get("interface_copy.adapter") == "xcstrings":
        if not cfg.get("interface_copy.ref", ""):
            catalogs = cfg.data.get("copy_catalog", [])
            catalog_paths = ([catalog.get("path") for catalog in catalogs]
                             if catalogs else [cfg.get("interface_copy.catalog_path", "")])
            for catalog_path in catalog_paths:
                configured = _inside(root, catalog_path)
                if configured is not None:
                    paths.add(configured)
        ledger = _inside(root, cfg.get("interface_copy.confirmation_ledger_path", ""))
        if ledger is not None:
            paths.add(ledger)
        register = _inside(root, cfg.get("interface_copy.register_path", ""))
        if register is not None:
            paths.add(register)
    return paths


def _generated_paths(root: Path, cfg: Config) -> set[Path]:
    paths = {
        root / "vizzer" / "engine",
        root / "vizzer" / "vizzer-graph.json",
        root / "vizzer" / "RENDER_ID",
    }
    for dotted in ("render.output_dir", "velocity.merges_path"):
        configured = _inside(root, cfg.get(dotted, ""))
        if configured is not None:
            paths.add(configured)
    return paths


def source_signature(root) -> tuple:
    """Return a stable, read-only identity for refresh inputs at *root*."""
    project_root = Path(root).resolve()
    cfg = Config.load(project_root)
    entries = []
    for file_path in _configured_files(project_root, cfg):
        try:
            stat = file_path.stat()
        except OSError:
            continue
        if file_path.is_file():
            entries.append((str(file_path)[len(str(project_root)) + 1:],
                            stat.st_mtime_ns, stat.st_size))
    entries.sort()
    entries.append(("@git-head", _head(project_root), 0))
    copy_ref = cfg.get("interface_copy.ref", "")
    if copy_ref:
        try:
            result = subprocess.run(
                ["git", "-C", str(project_root), "rev-parse", "--verify", "--quiet",
                 "--end-of-options", f"{copy_ref}^{{commit}}"],
                capture_output=True, text=True, timeout=5, check=False,
            )
            commit = result.stdout.strip() if result.returncode == 0 else ""
        except (OSError, subprocess.SubprocessError):
            commit = ""
        entries.append(("@interface-copy-ref", commit, 0))
    return tuple(sorted(entries))


def _page_identity(root: Path) -> Optional[tuple]:
    try:
        output = Config.load(root).get("render.output_dir", "vizzer/views")
        found = (root / str(output) / "constellation.html").stat()
    except Exception:
        return None
    return (found.st_mtime_ns, found.st_size, found.st_ino)


@dataclass(frozen=True)
class WatchStatus:
    refreshing: bool = False
    last_refreshed: Optional[str] = None
    error: str = ""
    error_at: Optional[str] = None
    retry_at: Optional[str] = None


@dataclass
class _State:
    """One project's watch state.

    The scan owns these fields until it hands the project to a refresh by
    setting ``started``; the refresh then owns them until it clears it.
    """

    signature: Optional[tuple] = None
    changed_signature: Optional[tuple] = None
    changed_at: Optional[float] = None
    retry_deadline: Optional[float] = None
    retry_index: int = 0
    started: Optional[float] = None
    redrawn: Optional[tuple] = None  # the page left by the last try to redraw it
    status: WatchStatus = WatchStatus()


class Watcher:
    """Scan every project often, and refresh one changed project at a time.

    Scanning never waits for a refresh. A refresh that runs longer than
    ``stuck_after`` seconds no longer holds up the other projects.
    """

    def __init__(self, projects: Callable[[], list], *, refresh=None,
                 clock: Callable[[], float] = time.monotonic, interval: float = 5.0,
                 quiet: float = 3.0, stuck_after: float = 60.0,
                 shared: Optional[hub_engine.SharedEngine] = None):
        self._shared = shared
        self._projects = projects
        self._refresh = run_refresh if refresh is None else refresh
        self._clock = clock
        self.interval = interval
        self.quiet = quiet
        self.stuck_after = stuck_after
        self._states: dict[str, _State] = {}
        self._due: dict[str, object] = {}  # id -> project, oldest first
        self._lock = threading.Lock()  # protects _states, _due and each started/status

    def status(self, project_id: str) -> WatchStatus:
        with self._lock:
            state = self._states.get(project_id)
            return state.status if state is not None else WatchStatus()

    def _set_status(self, state: _State, **changes) -> None:
        with self._lock:
            state.status = WatchStatus(**{**state.status.__dict__, **changes})

    def _fail(self, state: _State, reason: str) -> None:
        delay = _RETRY_SECONDS[min(state.retry_index, len(_RETRY_SECONDS) - 1)]
        state.retry_index += 1
        state.retry_deadline = self._clock() + delay
        retry_at = (datetime.now(timezone.utc) + timedelta(seconds=delay)).isoformat(
            timespec="seconds").replace("+00:00", "Z")
        self._set_status(state, refreshing=False, error=reason.splitlines()[-1],
                         error_at=_utc_now(), retry_at=retry_at)

    def _settle(self, state: _State, signature: tuple) -> None:
        state.signature = signature
        state.changed_signature = None
        state.changed_at = None

    def _attempt(self, root: Path) -> str:
        try:
            return self._refresh(root) or ""
        except Exception as exc:  # one broken project must not stop the others
            return str(exc) or exc.__class__.__name__

    def _refresh_project(self, project, state: _State) -> None:
        root = Path(project.root)
        self._set_status(state, refreshing=True)
        try:
            before = source_signature(root)
            reason = self._attempt(root)
            after = source_signature(root)
            if not reason and after != before:
                # Something changed meanwhile: once more, never a queue.
                before = after
                reason = self._attempt(root)
                after = source_signature(root)
        except Exception as exc:
            self._fail(state, str(exc) or exc.__class__.__name__)
            return
        self._settle(state, after)
        state.redrawn = (getattr(project, "engine", hub_engine.OWN), _page_identity(root))
        if not reason:
            state.retry_deadline = None
            state.retry_index = 0
            self._set_status(state, refreshing=False, last_refreshed=_utc_now(), error="",
                             error_at=None, retry_at=None)
            return
        if after != before and state.retry_index == 0:
            # The change may be the repair, so try it once quiet. Only on the
            # first failure: a refresh that edits its own sources must back off.
            state.signature = before
            state.changed_signature = after
            state.changed_at = self._clock()
        self._fail(state, reason)

    def _drawn_by_another(self, project, state: _State) -> bool:
        """Whether the page is not the chosen engine's, and was not just redrawn."""
        root = Path(project.root)
        chosen = getattr(project, "engine", hub_engine.OWN)
        page = (chosen, _page_identity(root))
        if self._shared is None or page[1] is None or page == state.redrawn:
            return False
        if not hub_engine.page_is_foreign(root, chosen, self._shared):
            state.redrawn = page  # right already; read it again only when it changes
            return False
        return True

    def _needs_refresh(self, project, state: _State, now: float) -> bool:
        root = Path(project.root)
        if not root.is_dir():
            state.signature = None
            self._set_status(state, refreshing=False, error="folder not found",
                             error_at=_utc_now(), retry_at=None)
            return False
        try:
            signature = source_signature(root)
        except Exception as exc:
            if state.retry_deadline is None or now >= state.retry_deadline:
                self._fail(state, str(exc) or exc.__class__.__name__)
            return False
        if state.signature is None:
            self._settle(state, signature)
            graph = root / "vizzer" / "vizzer-graph.json"
            newest = max((entry[1] for entry in signature if isinstance(entry[1], int)), default=0)
            try:
                stale = not graph.is_file() or graph.stat().st_mtime_ns < newest
            except OSError:
                stale = True
            if not stale:
                state.retry_deadline = None
                state.retry_index = 0
                self._set_status(state, error="", error_at=None, retry_at=None)
            return self._drawn_by_another(project, state) or stale
        if signature != state.signature:
            if state.changed_signature != signature:
                state.changed_signature = signature
                state.changed_at = now
                return False
            return state.changed_at is not None and now - state.changed_at >= self.quiet
        state.changed_signature = None
        state.changed_at = None
        if state.retry_deadline is not None:
            return now >= state.retry_deadline
        return self._drawn_by_another(project, state)

    def _scan(self) -> None:
        """Mark the projects that need a refresh. Never runs one."""
        now = self._clock()
        try:
            projects = [p for p in self._projects() if getattr(p, "watch", True)]
        except Exception:
            return
        with self._lock:
            watched = {project.id for project in projects}
            for project_id in [i for i in self._due if i not in watched]:
                del self._due[project_id]
        for project in projects:
            with self._lock:
                state = self._states.setdefault(project.id, _State())
                if state.started is not None or project.id in self._due:
                    continue
            if self._needs_refresh(project, state, now):
                with self._lock:
                    self._due[project.id] = project

    def _take(self, now: float):
        """Hand over the oldest due project, unless another is refreshing."""
        with self._lock:
            if not self._due or any(
                    state.started is not None and now - state.started < self.stuck_after
                    for state in self._states.values()):
                return None
            project_id = next(iter(self._due))
            project, state = self._due.pop(project_id), self._states[project_id]
            state.started = now
            return project, state

    def _work(self, project, state: _State) -> None:
        try:
            self._refresh_project(project, state)
        finally:
            with self._lock:
                state.started = None

    def tick(self) -> None:
        """One synchronous pass: scan, then refresh what is due."""
        self._scan()
        while True:
            taken = self._take(self._clock())
            if taken is None:
                return
            self._work(*taken)

    def run(self, stop: threading.Event) -> None:
        """Scan until stopped, then wait for the refreshes under way to end."""
        workers = []
        next_scan = self._clock()
        while not stop.is_set():
            now = self._clock()
            if now >= next_scan:
                self._scan()
                next_scan = self._clock() + self.interval
            taken = self._take(self._clock())
            if taken is not None:
                worker = threading.Thread(target=self._work, args=taken,
                                          name="vizzer-hub-refresh", daemon=True)
                workers = [w for w in workers if w.is_alive()] + [worker]
                worker.start()
            stop.wait(min(0.5, self.interval))
        for worker in workers:
            worker.join(15)
