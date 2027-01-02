"""Run collecting independently of the hub's request and refresh threads."""
from __future__ import annotations

import logging
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from .hub_refresh import stop_groups

SKIPPING = "agent-time: skipping "


def collect_apart(roots, *, stop, throttle, on_config_error):
    """Collect every registered project in a process of its own, behind other work.

    A first round reads months of records. In the hub itself that would delay
    its pages and keep the memory until the hub ends.
    """
    command = [sys.executable, "-m", "vizzer", "agent-time", "collect", "--all"]
    nice = shutil.which("nice") if throttle else None
    if nice:
        command = [nice, "-n", "10", *command]
    environment = {**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1])}
    with tempfile.TemporaryFile() as output:
        child = subprocess.Popen(command, cwd=Path.home(), env=environment, stdin=subprocess.DEVNULL,
                                 stdout=output, stderr=subprocess.DEVNULL, start_new_session=True)
        while True:
            try:
                code = child.wait(timeout=0.2)
                break
            except subprocess.TimeoutExpired:
                if stop.is_set():
                    stop_groups([child])
                    return
        output.seek(0)
        for line in output.read().decode("utf-8", "replace").splitlines():
            if line.startswith(SKIPPING):
                name, _, reason = line[len(SKIPPING):].partition(": ")
                on_config_error(name, reason)
    if code:
        raise RuntimeError("the collector ended with an error")


def run(stop, projects, collector=collect_apart, first_delay=120, interval=3600):
    logger = logging.getLogger(__name__)
    if stop.wait(first_delay):
        return
    while not stop.is_set():
        try:
            collector([project.root for project in projects()], stop=stop, throttle=True,
                      on_config_error=lambda name, exc: logger.warning("Agent-time skipping project %s", name))
        except Exception as exc:
            # Logs must not include session data or paths from parsing failures.
            logger.error("Agent-time collection failed (%s); will retry next round", type(exc).__name__)
        if stop.wait(interval):
            return
