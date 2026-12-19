"""Run the programs a project declared for its review operations.

A review plan names an operation; it can never say what to run. The program and
its arguments come only from ``[[review_operation]]`` in the project's own
configuration, and only while ``reviews.run_operations`` is true. Arguments are
passed as a list (there is no shell), and a value from a plan can only fill a
whole argument that the configuration reserved for it.
"""
from __future__ import annotations

import json
import os
import signal
import subprocess
import tempfile
import time
from pathlib import Path

from .config import Config
from .review_contract import ReviewContractError


_MAX_OUTPUT_BYTES = 64 * 1024
_STOP_GRACE_SECONDS = 1.0


class ReviewOperationError(ReviewContractError):
    """A review operation was refused or did not produce a usable answer."""


def declared_operation(cfg: Config, step: dict) -> dict | None:
    """The program declared for this step, or None when there is none."""
    if "adapter" not in step:
        return None
    return cfg.review_operations().get((step["adapter"], step["operation"]))


def require_operation(cfg: Config, step: dict, action: str) -> dict:
    if cfg.get("reviews.run_operations", False) is not True:
        raise ReviewOperationError("reviews.run_operations is off in vizzer.toml")
    declared = declared_operation(cfg, step)
    if declared is None or declared["action"] != action:
        name = f"{step.get('adapter', 'none')}/{step.get('operation', 'none')}"
        raise ReviewOperationError(
            f"no {action} program is declared for review operation {name}"
        )
    return declared


def expand_argv(argv: list[str], values: dict[str, object]) -> list[str]:
    """Fill whole-argument placeholders; refuse anything that could be an option."""
    expanded = []
    for argument in argv:
        if not argument.startswith("{"):
            expanded.append(argument)
            continue
        name = argument[1:-1]
        value = values.get(name)
        if isinstance(value, bool) or not isinstance(value, (str, int)):
            raise ReviewOperationError(f"review operation needs a text or number for {name}")
        text = str(value)
        if not text or text.startswith("-") or "\0" in text:
            raise ReviewOperationError(f"review operation refuses the value given for {name}")
        expanded.append(text)
    return expanded


def start_group(argv: list[str], root: Path, *, stdin, stdout) -> subprocess.Popen:
    """Start a program in its own process group, so only it can be stopped later."""
    try:
        return subprocess.Popen(
            argv, cwd=root, stdin=stdin, stdout=stdout, stderr=subprocess.STDOUT,
            start_new_session=True, close_fds=True,
        )
    except OSError as exc:
        raise ReviewOperationError(f"could not start {argv[0]}: {exc.strerror or exc}") from exc


def group_alive(group: int) -> bool:
    """Whether any process of a group started here is still running."""
    try:
        os.killpg(group, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True  # Something is there; never treat doubt as "closed".
    return True


def _stop_group(process: subprocess.Popen) -> None:
    """Stop a program we started and have not reaped, so its id is still ours."""
    for number in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(process.pid, number)
        except (ProcessLookupError, PermissionError):
            pass
        if number == signal.SIGTERM:
            time.sleep(_STOP_GRACE_SECONDS)
    process.wait()


def run_bounded(argv: list[str], root: Path, *, timeout: float, request: dict | None = None,
                on_start=None) -> tuple[int, bytes]:
    """Run to completion and return (exit code, bounded output)."""
    with tempfile.TemporaryFile() as given, tempfile.TemporaryFile() as output:
        if request is not None:
            given.write(json.dumps(request, ensure_ascii=False).encode("utf-8"))
            given.seek(0)
        process = start_group(argv, root, stdin=given, stdout=output)
        try:
            if on_start is not None:
                on_start(process.pid)
            code = process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            _stop_group(process)
            raise ReviewOperationError(
                f"{argv[0]} did not finish within {timeout:g} seconds and was stopped"
            ) from None
        except BaseException:
            _stop_group(process)
            raise
        output.seek(0)
        payload = output.read(_MAX_OUTPUT_BYTES + 1)
    if len(payload) > _MAX_OUTPUT_BYTES:
        raise ReviewOperationError(f"{argv[0]} printed more than {_MAX_OUTPUT_BYTES} bytes")
    return code, payload


def json_answer(argv: list[str], code: int, payload: bytes) -> dict:
    if code != 0:
        tail = payload[-400:].decode("utf-8", "replace").strip()
        raise ReviewOperationError(f"{argv[0]} exited with {code}" + (f": {tail}" if tail else ""))
    try:
        value = json.loads(payload.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise ReviewOperationError(f"{argv[0]} did not print JSON") from exc
    if not isinstance(value, dict):
        raise ReviewOperationError(f"{argv[0]} must print a JSON object")
    return value


def build_identity(cfg: Config, root: Path, declared: dict, *, enforce: bool) -> dict | None:
    """Ask the project which build would run, and apply its branch policy."""
    argv = declared.get("build_identity", [])
    if not argv:
        return None
    answer = json_answer(argv, *run_bounded(argv, root, timeout=20))
    build = {}
    for field, required in (("id", True), ("branch", True), ("reason", False)):
        value = answer.get(field, "")
        if not isinstance(value, str) or len(value) > 200 or (required and not value.strip()):
            raise ReviewOperationError(f"build identity needs a short text {field}")
        if value.strip():
            build[field] = value.strip()
    allowed = cfg.get("reviews.build_branches", [])
    if enforce and allowed and build["branch"] not in allowed and "reason" not in build:
        raise ReviewOperationError(
            f"build {build['id']} is from {build['branch']}, not {' or '.join(allowed)}, "
            "and records no reason"
        )
    return build
