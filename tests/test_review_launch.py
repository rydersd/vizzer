"""Launch, check and prune against a neutral fixture app.

The fixture app writes down every path it was given and then edits its
document. That is the proof that an original is never opened: each recorded path
is inside the staging folder and the original still holds its first bytes.
"""
import http.client
import json
import os
import sys
import threading
import time
from pathlib import Path

import pytest

from test_review_service import PNG_1PX, _event, _prepare, _request
from vizzer.cli import _make_serve_server, _read_graph, main
from vizzer.config import Config, ConfigError
from vizzer.review_contract import plan_fingerprint
from vizzer.review_launch import launch, prune
from vizzer.review_operations import ReviewOperationError, group_alive


APP = '''
import json, pathlib, sys, time
seen, mode, fixture, brief = sys.argv[1:5]
with open(seen, "a") as log:
    log.write(json.dumps([fixture, json.load(open(brief))["steps"][0]["fixture"]]) + "\\n")
with open(fixture, "a") as document:
    document.write("edited by the app")
while mode == "stay" and not pathlib.Path(seen + ".close").exists():
    time.sleep(0.02)
sys.exit(3 if mode == "fail" else 0)
'''

CHECK = '''
import json, pathlib, sys
request = json.load(sys.stdin)
answer = json.loads(pathlib.Path(sys.argv[1]).read_text())
pathlib.Path(request["inputs"]["fixture"]).write_text("edited by the check")
if answer.pop("shoot", False):
    pathlib.Path(request["evidenceDir"], "shot.png").write_bytes(bytes.fromhex(sys.argv[2]))
print(json.dumps(answer))
'''
SHOT = [{"requirementId": "desktop-state", "file": "shot.png",
         "caption": "The preview after opening.", "redaction": "not-needed"}]


def _project(tmp_path, make_repo, *, action="launch", mode="stay", extra="", settings=""):
    """The shared review fixture, with its desktop row opening a real document."""
    repo, plan = _prepare(tmp_path, make_repo)
    document = repo / "fixtures/status.txt"
    document.parent.mkdir()
    document.write_text("original", encoding="utf-8")
    plan["rows"][1]["steps"][0]["inputs"] = {"fixture": "fixtures/status.txt"}
    (repo / "vizzer/reviews/plans/status-review.json").write_text(json.dumps(plan))
    program, seen = repo / "fixture_program.py", repo / "seen"
    if action == "launch":
        program.write_text(APP)
        argv = [sys.executable, program.name, str(seen), mode, "{fixture}", "{brief}"]
    else:
        program.write_text(CHECK)
        argv = [sys.executable, program.name, str(repo / "answer.json"), PNG_1PX.hex()]
    config = repo / "vizzer/vizzer.toml"
    config.write_text(config.read_text().replace(
        "[reviews]\n", f"[reviews]\nrun_operations = true\n{settings}\n"
    ) + f'''
[[review_operation]]
adapter = "desktop-fixture"
operation = "open-preview"
action = "{action}"
argv = {json.dumps(argv)}
fixture_input = "fixture"
{extra}
''')
    return repo, plan, document, seen


def _launch(repo, plan):
    return launch(Config.load(repo), repo, plan_id=plan["id"], row_id="desktop-status",
                  step_id="open-preview", fingerprint=plan_fingerprint(plan))


def _wait(condition):
    deadline = time.monotonic() + 10
    while not condition():
        assert time.monotonic() < deadline, "timed out"
        time.sleep(0.02)


def _staged(repo):
    return sorted((repo / "vizzer/reviews/staging").glob("*--*"))


def _preverify(repo, capsys, *identity):
    capsys.readouterr()
    code = main(["review", "preverify", "--root", str(repo), "--plan", "status-review",
                 "--row", "desktop-status", *identity])
    return code, capsys.readouterr().out


def test_launch_stages_a_copy_and_original_bytes_unchanged(tmp_path, make_repo):
    repo, plan, document, seen = _project(tmp_path, make_repo)
    try:
        opened = _launch(repo, plan)
        assert opened["state"] == "open"
        _wait(lambda: "edited" in (repo / opened["copy"]).read_text())
        for path in json.loads(seen.read_text()):
            assert Path(path) == (repo / opened["copy"]).resolve()
            assert _staged(repo)[0].resolve() in Path(path).parents
        assert document.read_bytes() == b"original"
    finally:
        Path(str(seen) + ".close").touch()


def test_undeclared_operation_is_refused(tmp_path, make_repo):
    repo, plan, _, seen = _project(tmp_path, make_repo)
    with pytest.raises(ReviewOperationError, match="no launch program is declared"):
        launch(Config.load(repo), repo, plan_id=plan["id"], row_id="web-status",
               step_id="open-status", fingerprint=plan_fingerprint(plan))
    config = repo / "vizzer/vizzer.toml"
    config.write_text(config.read_text().replace("run_operations = true", ""))
    with pytest.raises(ReviewOperationError, match="run_operations is off"):
        _launch(repo, plan)
    assert not seen.exists() and _staged(repo) == []


def test_prune_skips_a_copy_with_a_live_holder(tmp_path, make_repo):
    repo, plan, _, seen = _project(tmp_path, make_repo)
    cfg = Config.load(repo)
    try:
        launch_id = _launch(repo, plan)["launchId"]
        assert prune(cfg, repo, release=launch_id) == {"removed": [], "kept": [
            {"launchId": launch_id, "reason": "the program started for it is still running"}
        ]}
    finally:
        Path(str(seen) + ".close").touch()
    _wait(lambda: prune(cfg, repo)["removed"] == [launch_id])
    assert _staged(repo) == []


def test_a_closed_app_is_seen_as_closed_by_another_process(tmp_path, make_repo):
    """The server that opened the app must not leave it looking alive to the CLI."""
    repo, plan, _, seen = _project(tmp_path, make_repo)
    opened = _launch(repo, plan)
    group = json.loads((_staged(repo)[0] / "launch.json").read_text())["processGroups"][0]
    assert opened["state"] == "open" and group_alive(group)
    Path(f"{seen}.close").touch()
    _wait(lambda: not group_alive(group))


def test_a_handed_off_copy_stays_until_it_is_released(tmp_path, make_repo):
    repo, plan, _, _ = _project(tmp_path, make_repo, mode="exit")
    cfg, opened = Config.load(repo), _launch(repo, plan)
    assert opened["state"] == "handed-off"
    assert "cannot be seen" in prune(cfg, repo)["kept"][0]["reason"]
    assert prune(cfg, repo, release=opened["launchId"])["removed"] == [opened["launchId"]]


def test_declared_liveness_decides_for_a_handed_off_copy(tmp_path, make_repo):
    probe = [sys.executable, "-c",
             "import os, sys; sys.exit(0 if os.path.exists('still-open') else 1)"]
    repo, plan, _, _ = _project(
        tmp_path, make_repo, mode="exit", extra=f"liveness = {json.dumps(probe)}"
    )
    (repo / "still-open").touch()
    cfg, opened = Config.load(repo), _launch(repo, plan)
    assert prune(cfg, repo)["kept"][0]["reason"] == "the project reports it is still open"
    (repo / "still-open").unlink()
    assert prune(cfg, repo)["removed"] == [opened["launchId"]]


def test_a_program_that_fails_to_open_leaves_no_copy(tmp_path, make_repo):
    repo, plan, document, _ = _project(tmp_path, make_repo, mode="fail")
    with pytest.raises(ReviewOperationError, match="exited with 3"):
        _launch(repo, plan)
    assert _staged(repo) == [] and document.read_bytes() == b"original"


@pytest.mark.parametrize("value, message", [
    ("../outside.txt", "stay inside the project"),
    ("fixtures/link.txt", "through a link"),
    ("vizzer/reviews/evidence/status.png", "overlap review storage"),
    ("fixtures/missing.txt", "does not exist"),
])
def test_a_fixture_outside_the_rules_is_refused(tmp_path, make_repo, value, message):
    repo, plan, document, seen = _project(tmp_path, make_repo)
    (document.parent / "link.txt").symlink_to(document)
    plan["rows"][1]["steps"][0]["inputs"]["fixture"] = value
    (repo / "vizzer/reviews/plans/status-review.json").write_text(json.dumps(plan))
    with pytest.raises(Exception, match=message):
        _launch(repo, plan)
    assert not seen.exists() and _staged(repo) == []


@pytest.mark.parametrize("action", ["launch", "check"])
@pytest.mark.parametrize("value", ["fixtures/status.txt", "absolute", "hardlink.txt", "fixtures", "."])
def test_no_other_input_may_name_the_original(tmp_path, make_repo, capsys, action, value):
    repo, plan, document, seen = _project(tmp_path, make_repo, action=action)
    os.link(document, repo / "hardlink.txt")
    plan["rows"][1]["steps"][0]["inputs"]["output"] = (
        str(document) if value == "absolute" else value
    )
    (repo / "vizzer/reviews/plans/status-review.json").write_text(json.dumps(plan))
    registry = repo / "vizzer/reviews/adapters.json"
    adapters = json.loads(registry.read_text())
    for adapter in adapters["adapters"]:
        for operation in adapter["operations"]:
            if operation["id"] == "open-preview":
                operation.setdefault("optionalInputs", []).append("output")
    registry.write_text(json.dumps(adapters))
    if action == "launch":
        with pytest.raises(ReviewOperationError, match="names the original fixture"):
            _launch(repo, plan)
        assert not seen.exists()
    else:
        (repo / "answer.json").write_text(json.dumps({"schema": 1, "outcome": "pass"}))
        code, out = _preverify(repo, capsys)
        assert code == 1 and "names the original fixture" in out
    assert document.read_text() == "original"


def test_build_branch_policy_needs_the_branch_or_a_reason(tmp_path, make_repo):
    identity = [sys.executable, "-c", "print(open('build.json').read())"]
    repo, plan, _, seen = _project(
        tmp_path, make_repo, mode="exit", settings='build_branches = ["main"]',
        extra=f"build_identity = {json.dumps(identity)}",
    )
    build = {"id": "42", "branch": "lane"}
    (repo / "build.json").write_text(json.dumps(build))
    with pytest.raises(ReviewOperationError, match="from lane, not main"):
        _launch(repo, plan)
    assert not seen.exists()
    (repo / "build.json").write_text(json.dumps({**build, "reason": "only lane has it"}))
    assert _launch(repo, plan)["build"]["reason"] == "only lane has it"


@pytest.mark.parametrize("argv, message", [
    (["{fixture}"], "fixed program"),
    (["open", "--file={fixture}"], "whole-argument"),
    (["open", "{inputs.fixture}"], "original fixture"),
])
def test_configuration_refuses_unsafe_arguments(tmp_path, make_repo, argv, message):
    repo, _, _, _ = _project(tmp_path, make_repo)
    config = repo / "vizzer/vizzer.toml"
    lines = [f"argv = {json.dumps(argv)}" if line.startswith("argv = ") else line
             for line in config.read_text().splitlines()]
    config.write_text("\n".join(lines))
    with pytest.raises(ConfigError, match=message):
        Config.load(repo)


def test_served_launch_needs_csrf_and_the_current_plan(tmp_path, make_repo):
    repo, plan, document, _ = _project(tmp_path, make_repo, mode="exit")
    assert main(["refresh", "--root", str(repo)]) == 0
    server = _make_serve_server(repo, _read_graph(repo), repo / "vizzer/views", 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    connection = http.client.HTTPConnection("127.0.0.1", server.server_address[1])
    try:
        _, raw = _request(connection, "GET", "/api/reviews")
        state = json.loads(raw)
        rows = state["plans"][0]["rows"]
        assert "launchSteps" not in rows[0] and rows[1]["launchSteps"] == ["open-preview"]
        body = {"planId": plan["id"], "rowId": "desktop-status", "stepId": "open-preview",
                "planFingerprint": state["plans"][0]["fingerprint"]}
        origin = {"Origin": f"http://127.0.0.1:{server.server_address[1]}"}
        token = {**origin, "X-Vizzer-CSRF": state["csrfToken"]}
        path = "/api/reviews/launch"
        assert _request(connection, "POST", path, body, origin)[0].status == 403
        stale = {**body, "planFingerprint": "0" * 64}
        assert _request(connection, "POST", path, stale, token)[0].status == 409
        assert _request(connection, "POST", path, {**body, "argv": []}, token)[0].status == 400
        assert _staged(repo) == []
        response, raw = _request(connection, "POST", path, body, token)
        assert response.status == 200, raw
        assert "edited by the app" in (repo / json.loads(raw)["copy"]).read_text()
        assert document.read_bytes() == b"original"
    finally:
        connection.close()
        server.shutdown()
        server.server_close()


@pytest.mark.parametrize("built, typed, refused", [
    ("99", ["--build", "42"], True), ("42", ["--build", "42"], False), ("c" * 40, ["--commit", "HEAD"], True),
    ("nightly", ["--build", "42"], False)])
def test_preverify_refuses_a_build_that_is_not_the_one_it_checks(tmp_path, make_repo, capsys, built, typed, refused):
    repo, _, _, _ = _project(tmp_path, make_repo, action="check", extra="build_identity = " + json.dumps(
        [sys.executable, "-c", "print(open('build.json').read())"]))
    (repo / "build.json").write_text(json.dumps({"id": built, "branch": "main"}))
    (repo / "answer.json").write_text(json.dumps({"schema": 1, "outcome": "fail", "observation": "Wrong state"}))
    _, out = _preverify(repo, capsys, *typed)
    assert ("not the build you named" in out) is refused
    assert bool(list((repo / "vizzer/reviews/runs").rglob("*.json"))) is not refused


def test_preverify_records_an_agent_pass_with_its_evidence(tmp_path, make_repo, capsys):
    repo, _, document, _ = _project(tmp_path, make_repo, action="check")
    (repo / "answer.json").write_text(json.dumps({
        "schema": 1, "outcome": "pass", "observation": f"Read {repo.resolve()}/x",
        "evidence": SHOT, "shoot": True,
    }))
    code, out = _preverify(repo, capsys, "--build", "42", "--commit", "HEAD", "--target", "desktop")
    event = json.loads(out)["event"]
    assert code == 0 and event["actor"] == {"kind": "agent", "id": "preverify"}
    assert event["build"] == 42 and event["target"] == "desktop" and len(event["commit"]) == 40
    assert event["stepResults"][0]["observation"] == "Read ./x"
    assert (repo / event["evidence"][0]["path"]).read_bytes() == PNG_1PX
    assert document.read_bytes() == b"original" and _staged(repo) == []


@pytest.mark.parametrize("answer, verdict, message", [
    ({"schema": 1, "outcome": "pass"}, "blocked", "Required evidence is missing"),
    ({"schema": 1, "outcome": "pass", "evidence": SHOT}, "blocked", "cannot open evidence"),
    ({"schema": 1, "outcome": "fail", "observation": "Wrong state"}, "fail", "Wrong state"),
    ({"schema": 1, "outcome": "skipped"}, "blocked", "check format"),
])
def test_preverify_never_turns_a_gap_into_a_pass(
    tmp_path, make_repo, capsys, answer, verdict, message
):
    repo, _, _, _ = _project(tmp_path, make_repo, action="check")
    (repo / "answer.json").write_text(json.dumps(answer))
    code, out = _preverify(repo, capsys)
    event = json.loads(out)["event"]
    assert code == 1 and event["verdict"] == verdict
    assert message in event["stepResults"][0]["observation"]


def test_preverify_stops_a_program_that_runs_too_long(tmp_path, make_repo, capsys):
    repo, _, _, _ = _project(tmp_path, make_repo, action="check", extra="timeout_seconds = 1")
    (repo / "fixture_program.py").write_text(
        "import os, pathlib, time\npathlib.Path('pid').write_text(str(os.getpid()))\n"
        "time.sleep(60)\n"
    )
    code, out = _preverify(repo, capsys)
    assert code == 1 and "was stopped" in out
    with pytest.raises(ProcessLookupError):
        os.kill(int((repo / "pid").read_text()), 0)


def test_preverify_keeps_no_evidence_when_the_ledger_moved(tmp_path, make_repo, capsys):
    """Another run recorded during the check wins; this one is refused whole."""
    repo, plan, _, _ = _project(tmp_path, make_repo, action="check")
    (repo / "answer.json").write_text(json.dumps({
        "schema": 1, "outcome": "pass", "evidence": SHOT, "shoot": True,
    }))
    (repo / "other.json").write_text(json.dumps(_event(plan)))
    command = ["-m", "vizzer", "review", "record", "--root", str(repo), "--plan", plan["id"],
               "--file", str(repo / "other.json"), "--expected-revision", "0"]
    program = repo / "fixture_program.py"
    program.write_text(
        "import subprocess, sys\n"
        f"subprocess.run([sys.executable, *{command!r}], check=True, "
        "stdout=subprocess.DEVNULL, "
        f"env={{'PYTHONPATH': {str(Path(__file__).parents[1] / 'src')!r}}})\n"
        + program.read_text()
    )
    code, out = _preverify(repo, capsys)
    assert code == 3 and "stale" in out
    assert list((repo / "vizzer/reviews/evidence").glob("status-review/*")) == []
