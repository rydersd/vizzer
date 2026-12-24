"""The only place the hub runs a project's refresh.

The watcher and an opening project share one Refresher, so a project is never
refreshed twice at once and stopping the hub stops whatever it is running.
"""
from __future__ import annotations

import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import threading
import time
from typing import Callable, Dict, Iterable

from .hub_engine import own_engine


STOPPING = "the hub is stopping"
GRACE = 5.0  # seconds a process gets to end by itself before it is killed


def engine_environment() -> Dict[str, str]:
    """An engine runs from its own folder, never this process's import path."""
    environment = dict(os.environ)
    environment.pop("PYTHONPATH", None)
    return environment


def stop_groups(children: Iterable[subprocess.Popen]) -> None:
    """Stop process groups this hub created, together; never any other process.

    Only the thread that owns a child may call this or wait for it. Another
    thread waiting at the same time could reap it between the check and the
    signal, and its id could by then belong to something else.
    """
    children = list(children)
    for signum in (signal.SIGTERM, signal.SIGKILL):
        children = [child for child in children if child.poll() is None]
        for child in children:
            try:
                os.killpg(child.pid, signum)
            except OSError:
                pass
        deadline = time.monotonic() + GRACE
        for child in children:
            try:
                child.wait(timeout=max(0.0, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                pass


class _Run:
    def __init__(self):
        self.done = threading.Event()
        self.reason = ""


class Refresher:
    def __init__(self, engine: Callable[[Path], Path] = own_engine):
        self._engine = engine  # the engine folder to run for a project folder
        self._lock = threading.Lock()  # protects _active, and starting against closing
        self._active: Dict[Path, _Run] = {}
        self._closed = threading.Event()

    def run(self, root, *, join: bool = False, timeout: float = 600.0) -> str:
        """Refresh one project and return "" or a one-line reason.

        When that project is already refreshing, wait for it. ``join`` then
        accepts its result, for a caller that only needs the views to exist;
        otherwise run again, because the caller saw a change it may have missed.
        """
        root = Path(root).resolve()
        try:
            engine = self._engine(root)
        except Exception as exc:  # an unreadable list, or no room for the snapshot
            return "could not prepare Vizzer: {}".format(exc)
        while True:
            with self._lock:
                if self._closed.is_set():
                    return STOPPING
                current = self._active.get(root)
                if current is None:
                    output = tempfile.TemporaryFile()
                    current = _Run()
                    try:
                        child = subprocess.Popen(
                            [sys.executable, "-u", str(engine), "refresh",
                             "--root", str(root)],
                            cwd=str(root), env=engine_environment(), stdin=subprocess.DEVNULL,
                            stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
                    except OSError as exc:
                        output.close()
                        return "could not refresh: {}".format(exc)
                    self._active[root] = current
                    break
            if not current.done.wait(timeout):
                return "still refreshing; try again"
            if join:
                return current.reason
        try:
            with output:
                current.reason = self._wait(child, output, timeout)
        finally:
            with self._lock:
                self._active.pop(root, None)
            current.done.set()
        return current.reason

    def _wait(self, child: subprocess.Popen, output, timeout: float) -> str:
        """Own the child until it ends: only this thread waits for or signals it."""
        deadline = time.monotonic() + timeout
        while True:
            try:
                code = child.wait(timeout=0.2)
                break
            except subprocess.TimeoutExpired:
                if self._closed.is_set() or time.monotonic() >= deadline:
                    stop_groups([child])
                    return STOPPING if self._closed.is_set() else "refresh timed out"
        if code == 0:
            return ""
        output.seek(0, os.SEEK_END)
        output.seek(max(0, output.tell() - 65536))
        lines = output.read().decode("utf-8", "replace").splitlines()
        return next((line.strip() for line in reversed(lines) if line.strip()),
                    "refresh exited {}".format(code))

    def close(self, wait: bool = True) -> None:
        """Refuse new refreshes and have each one under way stop its own process."""
        with self._lock:
            self._closed.set()
            active = list(self._active.values())
        deadline = time.monotonic() + 2 * GRACE + 2.0
        for run in active if wait else ():
            run.done.wait(max(0.0, deadline - time.monotonic()))


def run_refresh(root) -> str:
    return Refresher().run(root)
