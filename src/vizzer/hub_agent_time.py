"""Run collecting independently of the hub's request and refresh threads."""
from __future__ import annotations

import logging

from . import agent_time


def run(stop, projects, collector=agent_time.collect, first_delay=120, interval=3600):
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
