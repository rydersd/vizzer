"""Recording is end-of-run reporting, independent of the check's outcome."""
from pathlib import Path
from types import SimpleNamespace

from scripts import ci_local


def test_results_are_recorded_and_never_decide_the_check(tmp_path, monkeypatch, capsys):
    sha = "a" * 40
    monkeypatch.setattr(ci_local, "_node_version", lambda: "v24.0.0")
    monkeypatch.setattr(ci_local, "_git", lambda *args: sha if args == ("rev-parse", "HEAD") else "")
    monkeypatch.setattr(ci_local.checks, "start", lambda *_: "run")
    monkeypatch.setattr(ci_local.checks, "set_check", lambda *_: None)
    monkeypatch.setattr(ci_local.checks, "finish", lambda *_: None)
    monkeypatch.setattr(ci_local.subprocess, "run", lambda *a, **kw: SimpleNamespace(returncode=0))
    monkeypatch.setenv("VIZZER_TEST_TARGET", "custom")
    calls = []
    state = {"fail": False, "record_failure": False, "target": "custom"}

    class Runner:
        def __init__(self, src, logs):
            self.env = {}
            self.logs = logs

        def steps(self, name, commands):
            for command in commands:
                for arg in command:
                    if arg.startswith(("--junitxml=", "--outputFile.junit=")):
                        Path(arg.split("=", 1)[1]).write_text("<testsuite/>")
                if "test:views" in command:
                    assert command[-4:-1] == ["--", "--reporter=default", "--reporter=junit"]
                if "test:parity" in command:
                    assert command[-2:] == ["--", "--reporter=list,junit"]
                    Path(self.env["PLAYWRIGHT_JUNIT_OUTPUT_FILE"]).write_text("<testsuite/>")
            return not (state["fail"] and name == "test (3.11)"), 1.0

    def add(root, files, commit, target):
        assert commit == sha and target == state["target"]
        assert len(files) == 8 and all(file.is_file() for file in files)
        calls.append(tuple(files))
        if state["record_failure"]:
            raise ValueError("record is damaged")
        return {"passed": 1, "failed": 0, "skipped": 0}, 0

    monkeypatch.setattr(ci_local, "Runner", Runner)
    monkeypatch.setattr(ci_local.test_results, "add", add)
    for attempt, (fail, record_failure) in enumerate(((False, True), (True, False))):
        directory = tmp_path / str(attempt)
        directory.mkdir()
        monkeypatch.setattr(ci_local.tempfile, "mkdtemp", lambda **_: str(directory))
        state.update(fail=fail, record_failure=record_failure)
        if attempt:
            monkeypatch.delenv("VIZZER_TEST_TARGET")
            monkeypatch.setattr(ci_local.platform, "system", lambda: "Linux")
            state["target"] = "linux"
        assert ci_local.main(["--serial"]) == int(fail)
        assert len(calls) == attempt + 1
        assert all(file.exists() == fail for file in calls[-1])
    assert "test results not recorded: record is damaged" in capsys.readouterr().err
