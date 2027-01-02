"""The testing page follows a verdict and new results without a refresh."""
import http.client
import json
import os
import re
import threading

import pytest

from test_hub_testing import project_with_checks
from test_review_service import _request
from test_results_record import case, junit
from vizzer import testing_page
from vizzer.cli import _make_serve_server, _read_graph, main
from vizzer.config import Config
from vizzer.review_contract import plan_fingerprint
from vizzer.review_service import load_review_plans, review_testing_state


@pytest.fixture
def project(tmp_path):
    root, commit, _ = project_with_checks(tmp_path, manual=1)
    return root, commit


def page(root):
    return root / "vizzer/views/testing.html"


def ready(root):
    props = json.loads(re.search(r'id="vizzer-props" type="application/json">(.*?)</script>',
                                 page(root).read_text()).group(1))
    return sum(len(group["rows"]) + group["waiting"] for group in props["nextReview"]["lists"])


def owner_event(root):
    cfg = Config.load(root)
    plan, = load_review_plans(cfg, root)
    row = next(row for row in review_testing_state(cfg, root)["plans"][0]["rows"] if row["id"] == "check-0")
    return {
        "eventId": "owner-check", "recordedAt": "2030-01-02T12:00:00Z", "actor": {"kind": "owner", "id": "owner"},
        "planId": "jobs", "rowId": "check-0", "planFingerprint": plan_fingerprint(plan),
        "basedOnAgentEventId": row["latestByTarget"]["desktop"]["agent"]["eventId"], "evidence": [], "verdict": "pass",
        "stepResults": [{"stepId": "try", "outcome": "pass"}]}


def serve_verdict(root, event):
    server = _make_serve_server(root, _read_graph(root), root / "vizzer/views", 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    connection = http.client.HTTPConnection(*server.server_address[:2], timeout=20)
    try:
        token = json.loads(_request(connection, "GET", "/api/reviews")[1])["csrfToken"]
        host = f"{connection.host}:{connection.port}"
        response, raw = _request(connection, "POST", "/api/reviews/runs", {"expectedRevision": 3, "event": event},
                                 {"Origin": f"http://{host}", "Host": host, "X-Vizzer-CSRF": token})
        return response.status, json.loads(raw)
    finally:
        connection.close()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def finish():
    for worker in threading.enumerate():
        if worker.name == "vizzer-testing-page":
            worker.join(20)


def test_a_served_verdict_rewrites_the_testing_page(project, monkeypatch):
    root, _ = project
    assert testing_page.rewrite(root) and ready(root) == 3
    assert not testing_page.rewrite(root), "nothing changed, so nothing is written"
    entered, release = threading.Event(), threading.Event()
    real = testing_page.render

    def slow(*args):
        entered.set()
        assert release.wait(20)
        return real(*args)

    monkeypatch.setattr(testing_page, "render", slow)
    try:
        status, answer = serve_verdict(root, owner_event(root))
        assert status == 200 and answer["revision"] == 4, "the answer does not wait for the page"
        assert entered.wait(10) and ready(root) == 3
    finally:
        release.set()
        finish()
    assert ready(root) == 2


def test_recorded_results_rewrite_the_testing_page(project, tmp_path, capsys):
    root, commit = project
    assert testing_page.rewrite(root) and ready(root) == 3
    failed = junit(tmp_path, "failed.xml", cases=case("test_save", "<failure/>", classname="tests.test_draw.TestDraw"),
                   stamp="2027-01-01T12:00:00Z")
    assert main(["results", "add", str(failed), "--root", str(root), "--commit", commit, "--target", "desktop"]) == 0
    assert ready(root) == 2, capsys.readouterr()


def test_a_page_that_cannot_be_written_never_fails_the_record(project, monkeypatch, capsys):
    root, commit = project

    def broken(*args):
        raise OSError("disk full")

    monkeypatch.setattr(testing_page, "atomic_write", broken)
    assert serve_verdict(root, owner_event(root))[0] == 200
    finish()
    assert "recorded, but the testing page was not updated: disk full" in capsys.readouterr().err
    page(root).unlink()
    assert not testing_page.rewrite(root) and not page(root).exists(), "the first page comes from a refresh"


def test_facts_that_change_meanwhile_are_read_again(project, monkeypatch):
    root, _ = project
    real, graph = testing_page.render, root / "vizzer/vizzer-graph.json"
    calls = []

    def changing(*args):
        calls.append(1)
        text = real(*args)
        if len(calls) == 1:
            graph.write_text(graph.read_text() + "\n")
            os.utime(graph, ns=(1, 1))
        return text

    monkeypatch.setattr(testing_page, "render", changing)
    assert testing_page.rewrite(root) and len(calls) == 2 and ready(root) == 3
