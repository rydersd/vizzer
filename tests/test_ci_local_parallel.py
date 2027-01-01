"""Contract tests for local CI's Python-version fan-out."""
from __future__ import annotations

import threading
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Optional

from scripts import ci_local


def _run_local_ci(monkeypatch, tmp_path, *, failure: Optional[str] = None,
                  serial: bool = False, barrier: Optional[threading.Barrier] = None):
    """Run main with its worktree and processes replaced by deterministic fakes."""
    root = tmp_path / "ci-run"
    started: list[str] = []
    completed: list[str] = []
    environments: dict[str, Path] = {}
    calls: list[str] = []
    commands: dict[str, list[list[str]]] = {}
    active = 0
    maximum_active = 0
    lock = threading.Lock()
    posted: list[list[str]] = []
    reported: dict[str, str] = {}
    finished: list[str] = []

    class FakeRunner:
        def __init__(self, src, logs):
            self.env = {}

        def steps(self, name, commands_arg):
            nonlocal active, maximum_active
            assert reported[name] == "running"
            calls.append(name)
            commands[name] = [list(c) for c in commands_arg]
            if not name.startswith("test ("):
                return True, 1.0
            environments[name] = Path(self.env["UV_PROJECT_ENVIRONMENT"])
            started.append(name)
            with lock:
                active += 1
                maximum_active = max(maximum_active, active)
            try:
                if barrier is not None:
                    barrier.wait(timeout=2)
                else:
                    time.sleep(0.02)
                completed.append(name)
                return name != f"test ({failure})", 1.0
            finally:
                with lock:
                    active -= 1

    def fake_mkdtemp(prefix):
        root.mkdir()
        return str(root)

    def fake_git(*args):
        if args == ("rev-parse", "HEAD"):
            return "a" * 40
        if args == ("status", "--porcelain", "--untracked-files=no"):
            return ""
        if args == ("branch", "-r", "--contains", "a" * 40):
            return "origin/main"
        return ""

    def report_start(root, sha, names):
        assert sha == "a" * 40
        reported.update(dict.fromkeys(names, "unknown"))
        return "run"

    def report_set(root, run, name, state, seconds=None):
        assert run == "run" and name in reported
        reported[name] = state

    monkeypatch.setattr(ci_local.checks, "start", report_start)
    monkeypatch.setattr(ci_local.checks, "set_check", report_set)
    monkeypatch.setattr(ci_local.checks, "finish", lambda root, run: finished.append(run))
    monkeypatch.setattr(ci_local, "Runner", FakeRunner)
    monkeypatch.setattr(ci_local.tempfile, "mkdtemp", fake_mkdtemp)
    monkeypatch.setattr(ci_local, "_git", fake_git)
    monkeypatch.setattr(ci_local, "_node_version", lambda: "v24.0.0")
    monkeypatch.setattr(ci_local.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(returncode=0))
    monkeypatch.setattr(ci_local, "_post", lambda sha, results, node: posted.append(list(results)))

    argv = ["--post"]
    if serial:
        argv.append("--serial")
    code = ci_local.main(argv)
    return SimpleNamespace(code=code, started=started, completed=completed,
                           environments=environments, calls=calls, commands=commands,
                           maximum_active=maximum_active, posted=posted, reported=reported, finished=finished)


def test_default_parallel_jobs_start_together_with_distinct_environments(monkeypatch, tmp_path):
    result = _run_local_ci(monkeypatch, tmp_path, barrier=threading.Barrier(5))

    expected = [f"test ({version})" for version in ci_local.PYTHONS]
    assert result.code == 0
    assert set(result.started) == set(expected)
    assert set(result.completed) == set(expected)
    assert len(set(result.environments.values())) == len(ci_local.PYTHONS)
    assert all(path.parent.name == "venvs" for path in result.environments.values())


def test_failure_keeps_summary_and_status_order_and_skips_pyz(monkeypatch, tmp_path):
    result = _run_local_ci(monkeypatch, tmp_path, failure="3.11", barrier=threading.Barrier(5))

    expected = ["react-views", *[f"test ({version})" for version in ci_local.PYTHONS], "pyz"]
    assert result.code == 1
    assert result.posted == [expected]
    assert "pyz" not in result.calls


def test_serial_runs_only_one_python_job_at_a_time(monkeypatch, tmp_path):
    result = _run_local_ci(monkeypatch, tmp_path, serial=True)

    assert result.code == 0
    assert result.maximum_active == 1
    assert result.started == [f"test ({version})" for version in ci_local.PYTHONS]


def test_python_jobs_leave_the_vite_bundle_build_to_the_web_job(monkeypatch, tmp_path):
    # Vite refuses a second concurrent build of one project ("Found another Vite
    # build process"), and every Python job shares one worktree. Only the web
    # job, which runs before the fan-out, may build the bundles.
    result = _run_local_ci(monkeypatch, tmp_path, barrier=threading.Barrier(5))

    bundle_test = "tests/test_web_bundles.py"
    assert any(bundle_test in command for command in result.commands["react-views"])
    for version in ci_local.PYTHONS:
        (pytest_command,) = result.commands[f"test ({version})"]
        assert f"--ignore={bundle_test}" in pytest_command


def test_jobs_report_while_they_run(monkeypatch, tmp_path):
    result = _run_local_ci(monkeypatch, tmp_path, failure="3.11", barrier=threading.Barrier(5))
    assert result.reported == {
        "react-views": "passed", "test setup": "passed", "test (3.9)": "passed",
        "test (3.10)": "passed", "test (3.11)": "failed", "test (3.12)": "passed",
        "test (3.13)": "passed", "pyz": "skipped",
    }
    assert result.finished == ["run"]
