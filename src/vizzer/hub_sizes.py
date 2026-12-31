"""One quiet, bounded size worker for the whole hub."""
from __future__ import annotations

from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from .hub_engine import own_engine
from .hub_refresh import engine_environment, stop_groups
from .hub_registry import atomic_write, registry_path
from .story_sizes import BUSY

PER_DAY = 200


def daily_limit():
    try:
        return max(0, int(os.environ.get("VIZZER_SIZES_PER_DAY", PER_DAY)))
    except ValueError:
        return PER_DAY


def _state(path, today):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        day, count = value["date"], value["count"]
        if type(count) is int and count >= 0 and date.fromisoformat(day).isoformat() == day:
            return count if day == today else 0
    except FileNotFoundError:
        return 0
    except (OSError, UnicodeError, ValueError, AttributeError, KeyError, TypeError):
        pass
    # An unreadable counter must not quietly reset the budget: today counts as spent.
    _write(path, today, daily_limit())
    return daily_limit()


def _write(path, today, count):
    atomic_write(path, (json.dumps({"date": today, "count": count}) + "\n").encode())


def run_project(project, limit, stop, engine=own_engine):
    try:
        folder = engine(Path(project.root))
    except Exception:  # an unreadable list, or no room for the snapshot
        return 2, None
    with tempfile.TemporaryFile() as output:
        try:
            child = subprocess.Popen([sys.executable, "-u", str(folder), "size", "--root", str(project.root), "--limit", str(limit), "--json"], cwd=str(project.root), env=engine_environment(), stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.DEVNULL, start_new_session=True)
        except OSError:
            return 2, None
        while True:
            try:
                code = child.wait(timeout=0.2)
                break
            except subprocess.TimeoutExpired:
                if stop.is_set():
                    stop_groups([child])
                    return -1, None
        output.seek(0)
        try:
            result = json.loads(output.read().decode("utf-8").splitlines()[-1])
        except (UnicodeError, ValueError, IndexError):
            result = None
        return code, result


def run_day(projects, path, stop, runner=run_project, today=None, limit=None, skipped=None):
    """Spend at most the remaining budget, returning whether the model needs a pause."""
    realtime = today is None
    today = today or datetime.now().date().isoformat()
    limit = daily_limit() if limit is None else limit
    skipped = skipped if skipped is not None else set()
    count = _state(path, today)
    for project in projects:
        if stop.is_set() or count >= limit:
            break
        if project.hidden or project.id in skipped:
            continue
        while not stop.is_set() and count < limit:
            if realtime and datetime.now().date().isoformat() != today:
                break
            asked = min(15, limit - count)
            count += asked
            _write(path, today, count)
            code, result = runner(project, asked, stop)
            spent = asked
            if code == 2 and result is None:  # nothing was started, or this Vizzer cannot estimate
                spent = 0
            elif isinstance(result, dict) and type(result.get("read")) is int and 0 <= result["read"] <= asked:
                spent = result["read"]
            count -= asked - spent
            now = datetime.now().date().isoformat() if realtime else today
            if now != today:  # asked before midnight, perhaps read after it: count it for the new day
                _write(path, now, _state(path, now) + spent)
                return False
            _write(path, today, count)
            error = result.get("error") if isinstance(result, dict) else None
            if code == 1 and isinstance(error, str) and error.startswith("the model"):
                return True
            if error == BUSY:  # somebody is estimating there right now: look again later
                break
            # Stories the model keeps answering badly stay in "left": without any progress, wait for tomorrow.
            if (code != 0 or not isinstance(result, dict) or not result.get("left")
                    or result.get("read", 0) <= result.get("skipped", 0)):
                skipped.add(project.id)
                break
    return False


def run(stop, projects, ready, engine=own_engine):
    if not ready.wait() or stop.is_set():
        return
    path = registry_path().with_name("hub-size-usage.json")
    day = None
    skipped = set()
    while not stop.is_set():
        now = datetime.now()
        if day != now.date():
            day = now.date()
            skipped.clear()
        tomorrow = datetime.combine(now.date() + timedelta(days=1), datetime.min.time())
        try:
            pause = run_day(projects(), path, stop, skipped=skipped,
                            runner=lambda *asked: run_project(*asked, engine=engine))
        except (OSError, ValueError):
            pause = True
        delay = min(3600.0 if pause else 300.0,
                    max(1.0, (tomorrow - datetime.now()).total_seconds()))
        stop.wait(delay)
