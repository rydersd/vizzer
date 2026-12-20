"""Open a project's app on a staged copy of a review fixture.

The original is only ever read. Each launch gets one named folder below
``reviews.staging_dir`` holding the copy, the brief and a launch record. A
folder is removed only when nothing can still be using it: no process of the
group started here is running, and the project's declared liveness program (if
any) says the copy is closed. When that cannot be known, the folder stays until
someone releases it by name.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from .config import Config
from .review_contract import _atomic_json, _relative_path, plan_fingerprint
from .review_operations import (
    ReviewOperationError, build_identity, declared_operation, expand_argv, group_alive,
    require_operation, run_bounded, start_group,
)
from .review_service import _configured_directory, _regular_json, load_review_plan, review_paths
from .release_guide import record_staged, staged_record_for_launch

try:
    import fcntl
except ImportError:  # pragma: no cover - no process groups or file locks there
    fcntl = None


_LAUNCH_ID_RE = re.compile(r"[a-z0-9][a-z0-9._-]{0,79}--[a-z0-9][a-z0-9._-]{0,79}"
                           r"--\d{8}T\d{6}Z-[0-9a-f]{8}")
_MAX_FIXTURE_FILES = 20_000
_MAX_FIXTURE_BYTES = 1024 * 1024 * 1024
_START_GRACE_SECONDS = 1.0
_LIVENESS_SECONDS = 10


def _collect_when_closed(process: subprocess.Popen) -> None:
    """Reap the app as soon as it exits; until then every process sees it as alive."""
    threading.Thread(target=process.wait, daemon=True, name="vizzer-review-app").start()


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def staging_root(cfg: Config, root: Path, *, create: bool = False) -> Path:
    if fcntl is None:
        raise ReviewOperationError("review operations need a POSIX system")
    staging = _configured_directory(cfg, root, "staging_dir")
    if create:
        staging.mkdir(parents=True, exist_ok=True)
        ignore = staging / ".gitignore"
        if not ignore.exists():
            ignore.write_text("*\n", encoding="utf-8")
    return staging


# ---- copying a fixture ----

def _fixture_files(source: Path) -> list[tuple[str, Path]]:
    """Every file of a fixture (a file or a folder), refusing links and devices."""
    found: list[tuple[str, Path]] = []
    total = 0
    pending = [("", source)]
    while pending:
        relative, path = pending.pop()
        metadata = path.lstat()
        if stat.S_ISDIR(metadata.st_mode):
            with os.scandir(path) as entries:
                for entry in entries:
                    pending.append((f"{relative}/{entry.name}" if relative else entry.name,
                                    Path(entry.path)))
            found.append((relative + "/", path))
        elif stat.S_ISREG(metadata.st_mode):
            found.append((relative, path))
            total += metadata.st_size
        else:
            raise ReviewOperationError("a review fixture may not contain links or devices")
        if len(found) > _MAX_FIXTURE_FILES or total > _MAX_FIXTURE_BYTES:
            raise ReviewOperationError("the review fixture is too large to copy")
    return sorted(found)


def _open_fixture_file(path: Path):
    return os.fdopen(os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)), "rb")


def fixture_digest(source: Path) -> str:
    """One digest over the names and bytes of a file or a folder."""
    digest = hashlib.sha256()
    for relative, path in _fixture_files(source):
        digest.update(relative.encode("utf-8", "surrogateescape") + b"\0")
        if not relative.endswith("/"):
            content = hashlib.sha256()
            with _open_fixture_file(path) as handle:
                for block in iter(lambda: handle.read(1024 * 1024), b""):
                    content.update(block)
            digest.update(content.digest())
    return digest.hexdigest()


def _fixture_source(cfg: Config, root: Path, value: object) -> Path:
    relative = PurePosixPath(_relative_path(value, "review fixture"))
    project = root.resolve()
    if relative.parts[0] == ".git":
        raise ReviewOperationError("a review fixture may not be inside .git")
    cursor = project
    for part in relative.parts:
        cursor = cursor / part
        try:
            if stat.S_ISLNK(cursor.lstat().st_mode):
                raise ReviewOperationError("a review fixture may not be reached through a link")
        except FileNotFoundError as exc:
            raise ReviewOperationError(f"review fixture does not exist: {relative}") from exc
    paths = review_paths(cfg, root)
    for storage in (staging_root(cfg, root), paths.plans, paths.runs, paths.evidence):
        if cursor == storage or storage in cursor.parents or cursor in storage.parents:
            raise ReviewOperationError("a review fixture may not overlap review storage")
    return cursor


def _texts(value: object):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _texts(item)
    elif isinstance(value, list):
        for item in value:
            yield from _texts(item)


def other_inputs(cfg: Config, root: Path, row: dict, step: dict, fixture_input: str) -> dict:
    """The inputs passed on as they are; none may lead back to a row's original fixture."""
    originals = []
    for item in row["steps"]:
        declared = declared_operation(cfg, item)
        name = (declared or {}).get("fixture_input", "")
        if name and isinstance(item["inputs"].get(name), str):
            originals.append((root / item["inputs"][name]).resolve())
    inputs = {name: value for name, value in step["inputs"].items() if name != fixture_input}
    project = root.resolve()
    for text in filter(None, _texts(inputs)):
        try:
            named = (root / text).resolve()
            leads_back = any(
                named == original or original in named.parents
                # A folder of this project that holds the original. Folders above
                # the project stay allowed: "/" is also an ordinary web route.
                or (named in original.parents and (named == project or project in named.parents))
                or (named.exists() and original.exists() and named.samefile(original))
                for original in originals
            )
        except (OSError, ValueError, RuntimeError):
            continue  # Not a path this system can name.
        if leads_back:
            raise ReviewOperationError(
                "an input names the original fixture or its folder; only the copy may be passed on"
            )
    return inputs


def stage_fixture(cfg: Config, root: Path, value: object, folder: Path, *,
                  slot: str = "fixture") -> tuple[Path, str]:
    """Copy a fixture into ``folder`` and prove both sides hold the same bytes."""
    source = _fixture_source(cfg, root, value)
    before = fixture_digest(source)
    target = folder / slot / source.name
    target.parent.mkdir()
    for relative, path in _fixture_files(source):
        destination = target / relative if relative else target
        if relative.endswith("/"):
            destination.mkdir()
            continue
        with _open_fixture_file(path) as given, destination.open("xb") as taken:
            shutil.copyfileobj(given, taken, 1024 * 1024)
            executable = os.fstat(given.fileno()).st_mode & 0o100
        destination.chmod(0o600 | executable)
    if fixture_digest(target) != before or fixture_digest(source) != before:
        raise ReviewOperationError("the review fixture changed while it was being copied")
    return target, before


# ---- launch folders ----

def find_row(plan: dict, row_id: object) -> dict:
    row = next((item for item in plan["rows"] if item["id"] == row_id), None)
    if row is None:
        raise ReviewOperationError(f"unknown review row {row_id!r}")
    return row


def write_record(folder: Path, record: dict) -> None:
    _atomic_json(folder / "launch.json", record)


@contextmanager
def launch_folder(cfg: Config, root: Path, plan: dict, row: dict, state: str):
    """Create a named folder and hold its lock while this process works in it."""
    staging = staging_root(cfg, root, create=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    launch_id = f"{plan['id']}--{row['id']}--{stamp}-{secrets.token_hex(4)}"
    folder = staging / launch_id
    folder.mkdir(mode=0o700)
    record = {
        "schema": 1, "launchId": launch_id, "planId": plan["id"], "rowId": row["id"],
        "planFingerprint": plan_fingerprint(plan), "startedAt": _now(), "state": state,
        "operations": [], "processGroups": [],
    }
    with (folder / ".hold").open("w") as hold:
        fcntl.flock(hold, fcntl.LOCK_EX)
        write_record(folder, record)
        yield folder, record


def write_brief(folder: Path, record: dict, plan: dict, row: dict, *,
                fixtures: dict[str, Path], build: dict | None) -> Path:
    """What the app shows the reviewer. It names the copy, never the original."""
    steps = []
    for step in row["steps"]:
        shown = {key: step[key] for key in ("id", "instruction", "expected", "mode")}
        if step["id"] in fixtures:
            shown["fixture"] = str(fixtures[step["id"]])
        steps.append(shown)
    brief = {
        "schema": 1, "launchId": record["launchId"], "planId": plan["id"],
        "planTitle": plan["title"], "planFingerprint": record["planFingerprint"],
        "rowId": row["id"], "title": row["title"], "setup": row.get("setup", ""),
        "definitionOfDone": row["definitionOfDone"], "steps": steps,
    }
    if build is not None:
        brief["build"] = build
    path = folder / "brief.json"
    _atomic_json(path, brief)
    return path


def operation_values(step: dict, *, launch_id: str, brief: Path,
                     fixture: Path | None) -> dict[str, object]:
    values: dict[str, object] = {
        f"inputs.{name}": value for name, value in step.get("inputs", {}).items()
    }
    values.update({"launch": launch_id, "brief": str(brief)})
    if fixture is not None:
        values["fixture"] = str(fixture)
    return values


# ---- who still holds a copy ----

def _liveness(cfg: Config, root: Path, folder: Path, record: dict) -> bool | None:
    """True: open. False: the project says closed. None: cannot be known."""
    answers = []
    for operation in record["operations"]:
        declared = cfg.review_operations().get((operation["adapter"], operation["operation"]))
        if declared is None or not declared.get("liveness"):
            answers.append(None)
            continue
        fixture = operation.get("fixture")
        values = {"launch": record["launchId"], "brief": str(folder / "brief.json"),
                  **{f"inputs.{name}": value
                     for name, value in operation.get("inputs", {}).items()}}
        if fixture:
            values["fixture"] = str(folder / fixture)
        try:
            code, _ = run_bounded(
                expand_argv(declared["liveness"], values), root, timeout=_LIVENESS_SECONDS
            )
        except ReviewOperationError:
            code = -1
        answers.append({0: True, 1: False}.get(code))
    if True in answers:
        return True
    return None if None in answers or not answers else False


def _holder(cfg: Config, root: Path, folder: Path, *, released: bool) -> str:
    """Why this folder must stay, or an empty string when it may be removed."""
    try:
        record = _regular_json(folder / "launch.json", "launch record", 64 * 1024)
        if record.get("schema") != 1 or record.get("launchId") != folder.name:
            raise ReviewOperationError("launch record does not match its folder")
        groups, operations = record["processGroups"], record["operations"]
        if not all(type(group) is int and group > 1 for group in groups) or not all(
            isinstance(item, dict) and {"adapter", "operation"} <= set(item)
            for item in operations
        ):
            raise ReviewOperationError("launch record is malformed")
    except (ReviewOperationError, ValueError, KeyError, TypeError):
        return "" if released else "its launch record cannot be read"
    if any(group_alive(group) for group in groups):
        return "the program started for it is still running"
    open_now = _liveness(cfg, root, folder, record)
    if open_now:
        return "the project reports it is still open"
    if open_now is False or released:
        return ""
    # With no liveness program, the exit of a program that stayed running after
    # it was started is proof enough; a quick hand-off to another program is not.
    if record["state"] in {"open", "checking"} and groups:
        return ""
    return "it was handed to another program, so closing it cannot be seen"


def prune(cfg: Config, root: Path, *, release: str = "") -> dict:
    """Remove copies nobody holds. ``release`` names one whose state is unknown."""
    if cfg.get("reviews.run_operations", False) is not True:
        raise ReviewOperationError("reviews.run_operations is off in vizzer.toml")
    staging = staging_root(cfg, root)
    result: dict = {"removed": [], "kept": []}
    if release and not (_LAUNCH_ID_RE.fullmatch(release) and (staging / release).is_dir()):
        raise ReviewOperationError(f"unknown staged copy {release!r}")
    if not staging.is_dir():
        return result
    for folder in sorted(staging.iterdir()):
        if (not _LAUNCH_ID_RE.fullmatch(folder.name) or folder.is_symlink()
                or not folder.is_dir()):
            continue
        try:
            with (folder / ".hold").open("a") as hold:
                try:
                    fcntl.flock(hold, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    reason = _holder(cfg, root, folder, released=folder.name == release)
                except BlockingIOError:
                    reason = "it is in use right now"
                if not reason:
                    shutil.rmtree(folder)
        except OSError as exc:
            reason = f"it could not be removed: {exc.strerror or exc}"
        if reason:
            result["kept"].append({"launchId": folder.name, "reason": reason})
        else:
            result["removed"].append(folder.name)
    return result


# ---- one click ----

def launch(cfg: Config, root: Path, *, plan_id: object, row_id: object, step_id: object,
           fingerprint: object) -> dict:
    """Open the app for one authored step and return what was opened."""
    plan = load_review_plan(cfg, root, plan_id)
    if plan_fingerprint(plan) != fingerprint:
        raise ReviewOperationError("the review plan changed; reload the page")
    row = find_row(plan, row_id)
    step = next((item for item in row["steps"] if item["id"] == step_id), None)
    if step is None:
        raise ReviewOperationError(f"unknown review step {step_id!r}")
    declared = require_operation(cfg, step, "launch")
    inputs = other_inputs(cfg, root, row, step, declared.get("fixture_input", ""))
    prune(cfg, root)
    build = build_identity(cfg, root, declared, enforce=True)
    staged_record_error = ""
    with launch_folder(cfg, root, plan, row, "staging") as (folder, record):
        process = None
        try:
            fixture = None
            operation = {"adapter": step["adapter"], "operation": step["operation"]}
            fixture_input = declared.get("fixture_input", "")
            if fixture_input:
                fixture, record["fixtureSha256"] = stage_fixture(
                    cfg, root, step["inputs"].get(fixture_input), folder
                )
                operation["fixture"] = fixture.relative_to(folder).as_posix()
            operation["inputs"] = inputs
            record["operations"] = [operation]
            if build is not None:
                record["build"] = build
            brief = write_brief(folder, record, plan, row, build=build,
                                fixtures={step["id"]: fixture} if fixture else {})
            argv = expand_argv(declared["argv"], operation_values(
                step, launch_id=record["launchId"], brief=brief, fixture=fixture
            ))
            write_record(folder, record)
            with (folder / "launch.log").open("wb") as log:
                process = start_group(argv, root, stdin=subprocess.DEVNULL, stdout=log)
            record["processGroups"] = [process.pid]
            write_record(folder, record)
            deadline = time.monotonic() + _START_GRACE_SECONDS
            while process.poll() is None and time.monotonic() < deadline:
                time.sleep(0.05)
            if process.returncode not in (None, 0):
                tail = (folder / "launch.log").read_bytes()[-400:].decode("utf-8", "replace")
                raise ReviewOperationError(
                    f"{argv[0]} exited with {process.returncode}: {tail.strip() or 'no output'}"
                )
            record["state"] = "open" if process.returncode is None else "handed-off"
            write_record(folder, record)
            try:
                record_staged(cfg, root, staged_record_for_launch(root, row, record, build))
            except OSError as exc:
                staged_record_error = f"not saved: {exc.strerror or str(exc)}"
        except BaseException:
            # Keep the copy if anything we started might still be using it.
            if process is None or (process.poll() is not None and not group_alive(process.pid)):
                shutil.rmtree(folder, ignore_errors=True)
            elif process.returncode is None:
                _collect_when_closed(process)
            raise
    if process.returncode is None:
        _collect_when_closed(process)
    result = {"launchId": record["launchId"], "state": record["state"],
              "startedAt": record["startedAt"]}
    if fixture is not None:
        result["copy"] = fixture.relative_to(root.resolve()).as_posix()
    if build is not None:
        result["build"] = build
    if staged_record_error:
        result["stagedRecord"] = staged_record_error
    return result
