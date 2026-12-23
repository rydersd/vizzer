"""Vizzer must start, and keep its planning writes safe, without Unix file locks.

Windows has no fcntl. Blocking the import in a child process reproduces that on
every platform, so CI on Linux catches a module that imports it unguarded at
module level. Imports inside functions are not covered.
"""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

import vizzer

SRC = Path(vizzer.__file__).resolve().parents[1]
MODULES = sorted(
    ".".join(path.relative_to(SRC).with_suffix("").parts)
    for path in (SRC / "vizzer").rglob("*.py")
    if path.name not in {"__init__.py", "__main__.py"}
)


def _run_without_fcntl(code, *args, **env):
    return subprocess.run(
        [sys.executable, "-c", "import sys; sys.modules['fcntl'] = None\n" + code, *map(str, args)],
        capture_output=True, text=True, encoding="utf-8", timeout=60,
        env={**os.environ, "PYTHONPATH": str(SRC), "PYTHONIOENCODING": "utf-8", **env},
    )


def test_every_module_imports_without_fcntl():
    code = """
import importlib, json
failed = {}
for name in json.loads(sys.argv[1]):
    try:
        importlib.import_module(name)
    except ImportError as error:
        failed[name] = str(error)
print(json.dumps(failed))
"""
    result = _run_without_fcntl(code, json.dumps(MODULES))
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == {}


def test_command_line_starts_without_fcntl():
    result = _run_without_fcntl("from vizzer.cli import main; sys.exit(main(['--help']))")
    assert result.returncode == 0, result.stderr
    assert "usage" in result.stdout.lower()


@pytest.mark.parametrize("module", ["feedback", "area_chat"])
def test_writers_exclude_each_other_within_one_process_without_fcntl(tmp_path, module):
    """No fcntl still means no lost updates between the server's own threads."""
    code = """
import json, subprocess, threading, time
from pathlib import Path
root = Path(sys.argv[1])
subprocess.run(["git", "init", "-q", str(root)], check=True)
errors = []
def guarded(call):
    try:
        call()
    except Exception as error:
        errors.append(repr(error))
if sys.argv[2] == "feedback":
    from vizzer import feedback
    from vizzer.config import DEFAULTS, Config
    cfg, inside, most = Config(data=DEFAULTS), [], []
    def work():
        with feedback._ledger_lock(cfg, root):
            inside.append(1); most.append(len(inside)); time.sleep(0.02); inside.pop()
    jobs = [work] * 6
else:
    from vizzer import area_chat
    index = root / area_chat.BASE / "index.json"
    index.parent.mkdir(parents=True)
    index.write_text(json.dumps([{"id": "area", "title": "Area", "kind": "area"}]))
    jobs = [lambda n=n: area_chat.append_message(root, "area", f"message-{n}", f"text {n}") for n in range(6)]
threads = [threading.Thread(target=guarded, args=(job,)) for job in jobs]
[t.start() for t in threads]; [t.join() for t in threads]
if sys.argv[2] == "feedback":
    print(json.dumps({"errors": errors, "count": len(most), "most": max(most, default=0)}))
else:
    print(json.dumps({"errors": errors, "count": len(area_chat.read_area(root, "area")["messages"]), "most": 1}))
"""
    result = _run_without_fcntl(code, tmp_path, module)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == {"errors": [], "count": 6, "most": 1}


@pytest.mark.parametrize("module", ["feedback", "area_chat"])
def test_separate_processes_never_lose_each_others_writes(tmp_path, module):
    """An agent appends from its own process while the server saves owner messages.

    Runs with the platform's own lock: fcntl on Unix, msvcrt on Windows.
    """
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    index = tmp_path / "product-spec/planning/areas/index.json"
    index.parent.mkdir(parents=True)
    index.write_text(json.dumps([{"id": "area", "title": "Area", "kind": "area"}]))
    count = tmp_path / "count.txt"
    count.write_text("0")
    code = """
import sys, time
from pathlib import Path
root, module, worker = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
from vizzer import area_chat, feedback
from vizzer.config import DEFAULTS, Config
(root / f"ready-{worker}").touch()
while len(list(root.glob("ready-*"))) < 3:
    time.sleep(0.005)
for n in range(10):
    if module == "area_chat":
        area_chat.append_message(root, "area", f"message-{worker}-{n}", "text")
    else:
        with feedback._ledger_lock(Config(data=DEFAULTS), root):
            value = int((root / "count.txt").read_text())
            time.sleep(0.002)
            (root / "count.txt").write_text(str(value + 1))
"""
    workers = [subprocess.Popen(
        [sys.executable, "-c", code, str(tmp_path), module, str(worker)],
        stderr=subprocess.PIPE, text=True, env={**os.environ, "PYTHONPATH": str(SRC)},
    ) for worker in range(3)]
    try:
        errors = [worker.communicate(timeout=60)[1] for worker in workers]
    finally:
        for worker in workers:
            worker.kill()
    assert errors == ["", "", ""]
    if module == "area_chat":
        saved = len(json.loads((index.parent / "area/messages.json").read_text(encoding="utf-8")))
    else:
        saved = int(count.read_text())
    assert saved == 30


def test_planning_chat_is_utf8_whatever_the_locale(tmp_path):
    """Windows defaults to a legacy code page; a plain C locale reproduces it on Unix."""
    code = """
import json
from pathlib import Path
from vizzer import area_chat
root = Path(sys.argv[1])
folder = root / area_chat.BASE / "area"
folder.mkdir(parents=True)
index = json.dumps([{"id": "area", "title": "Caf\\u00e9", "kind": "area"}], ensure_ascii=False)
(folder.parent / "index.json").write_bytes(index.encode("utf-8"))
(folder / "purpose.md").write_bytes("\\u201cquoted\\u201d".encode("utf-8"))
area_chat.append_message(root, "area", "m1", "caf\\u00e9 \\U0001f680")
saved = json.loads((folder / "messages.json").read_bytes().decode("utf-8"))
area = area_chat.read_area(root, "area")
print(json.dumps([saved[0]["text"], area["messages"][0]["text"], area["purpose"], area["title"]]))
"""
    result = _run_without_fcntl(code, tmp_path, LC_ALL="C", PYTHONUTF8="0", PYTHONCOERCECLOCALE="0")
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == ["caf\u00e9 \U0001f680"] * 2 + ["\u201cquoted\u201d", "Caf\u00e9"]


def test_default_utc_needs_no_timezone_database():
    """A stock Windows Python has no zone data, and Vizzer installs no tzdata."""
    code = """
sys.modules["tzdata"] = None
from vizzer.config import DEFAULTS, Config
from vizzer.render import velocity
from datetime import datetime, timedelta
zone = velocity._zone(Config(data=DEFAULTS))
assert datetime(2026, 1, 2, tzinfo=zone).utcoffset() == timedelta(0)
"""
    result = _run_without_fcntl(code, PYTHONTZPATH="")
    assert result.returncode == 0, result.stderr
