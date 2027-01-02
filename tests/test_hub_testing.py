"""The hub reads the testing page's queue without refreshing a project."""
from copy import deepcopy
import hashlib
import json
import shutil
import subprocess
import threading
import time

import pytest

from conftest import run_git
from test_hub import figures_project, snapshot
from test_hub_families import listed, served
from test_results_record import case, junit, repository
from vizzer import hub_computers, hub_registry, hub_servers, hub_testing, review_offer, test_results
from vizzer.config import Config
from vizzer.model import Graph, Item
from vizzer.render.testing import collect
from vizzer.review_contract import plan_fingerprint
from vizzer.review_service import append_review_event, load_review_plans, review_testing_state
from vizzer.velocity import merge_ledger_text


def add_page(root):
    page = root / "vizzer/views/testing.html"
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text("")


def write_graph(root, *items):
    cfg = Config.load(root)
    graph = Graph(items=list(items), vocab=cfg.vocab)
    (root / "vizzer/vizzer-graph.json").write_text(json.dumps(graph.to_dict()))
    return graph


def project_with_checks(tmp_path, manual=11):
    root, commit = repository(tmp_path)
    plans = root / "vizzer/reviews/plans"
    plans.mkdir(parents=True)
    (root / "vizzer/vizzer.toml").write_text('[project]\nname = "Checks"\n[reviews]\nenabled = true\n')
    (root / "draw.md").write_text("# Draw\n\n> Status: shipped\n")
    graph = write_graph(root, Item(id="story:draw", title="Draw", status="shipped", source={"path": "draw.md"}))
    checks = {f"check-{n}": {"machineCheck": "Only a person can try it."} for n in range(manual)}
    checks["save"] = {"tests": ["tests/test_draw.py::test_save"]}
    (plans / "jobs.json").write_text(json.dumps({"schema": 1, "id": "jobs", "title": "Jobs", "mainJobs": True, "rows": [
        {"id": name, "title": name, "source": {"itemId": "story:draw"}, "definitionOfDone": ["It works."],
         "steps": [{"id": "try", "instruction": "Try it.", "expected": "It works.", "mode": "manual"}],
         "evidenceRequirements": [], "minutes": 2, **check} for name, check in checks.items()]}))
    for target, cases in (("desktop", case("test_save", classname="tests.test_draw.TestDraw")), ("tablet", case())):
        test_results.add(root, [junit(tmp_path, target + ".xml", cases=cases)], commit, target)
        assert review_offer.offer(root, commit, target) == manual + (target == "desktop")
    add_page(root)
    hub_registry.add(root)
    return root, commit, graph


def scan_testing(made):
    now = made.testing._clock() + hub_testing.INTERVAL
    made.testing._clock = lambda: now
    made.testing.scan(hub_registry.load(), threading.Event())


def scan(made):
    made.scan_facts()
    scan_testing(made)
    return made.payload()["projects"][0]["testing"]


def test_the_count_is_the_testing_pages_own(tmp_path, served, monkeypatch):
    made, port = served
    root, _, graph = project_with_checks(tmp_path)
    cfg = Config.load(root)
    page = collect(graph, cfg, root, refresh=False)[0]["nextReview"]
    groups = page["lists"]
    assert len(groups) == 2 and all(len(group["rows"]) == 10 and group["waiting"] for group in groups)
    ready = sum(len(group["rows"]) + group["waiting"] for group in groups)
    held = sum(sum(group["held"].values()) for group in groups)
    assert (ready, held) == (23, 1)
    assert scan(made) == {"ready": ready, "held": held, "minutes": 46, "error": "", "url": None, "page": None}
    summary = made.payload()["summary"]
    monkeypatch.setattr(made.supervisor, "status", lambda _: hub_servers.ServerStatus(
        "running", "http://127.0.0.1:9000/constellation.html"))
    payload, rows = listed(port)
    assert rows["Checks"]["testing"]["url"] == "http://127.0.0.1:9000/testing.html"
    assert payload["summary"] == summary


def test_a_verdict_or_new_results_change_the_count_and_nothing_is_written(tmp_path, served, monkeypatch):
    made, _ = served
    root, commit, _ = project_with_checks(tmp_path, manual=1)
    cfg = Config.load(root)
    real = hub_testing.collect
    calls = []

    def counted(*args, **kwargs):
        calls.append(args[2])
        return real(*args, **kwargs)

    monkeypatch.setattr(hub_testing, "collect", counted)
    before = snapshot(root)
    assert scan(made) == {"ready": 3, "held": 1, "minutes": 6, "error": "", "url": None, "page": None}
    assert scan(made)["ready"] == 3
    assert calls == [root] and snapshot(root) == before
    with monkeypatch.context() as quiet:
        def unexpected_git(*args, **kwargs):
            pytest.fail("an unchanged testing count started a process")

        quiet.setattr(subprocess, "run", unexpected_git)
        scan_testing(made)
    assert made.testing.value(root)["ready"] == 3 and calls == [root]
    plan, = load_review_plans(cfg, root)
    state = review_testing_state(cfg, root)
    row = next(row for row in state["plans"][0]["rows"] if row["id"] == "check-0")
    agent = row["latestByTarget"]["desktop"]["agent"]
    append_review_event(cfg, root, "jobs", {
        "eventId": "owner-check", "recordedAt": "2030-01-02T12:00:00Z", "actor": {"kind": "owner", "id": "owner"},
        "planId": "jobs", "rowId": row["id"], "planFingerprint": plan_fingerprint(plan),
        "basedOnAgentEventId": agent["eventId"], "evidence": [], "verdict": "pass",
        "stepResults": [{"stepId": "try", "outcome": "pass"}]}, expected_revision=3, allow_owner=True)
    before = snapshot(root)
    assert scan(made) == {"ready": 2, "held": 1, "minutes": 4, "error": "", "url": None, "page": None}
    assert len(calls) == 2 and snapshot(root) == before
    failed = junit(tmp_path, "failed.xml", cases=case("test_save", "<failure/>", classname="tests.test_draw.TestDraw"),
                   stamp="2027-01-01T12:00:00Z")
    test_results.add(root, [failed], commit, "desktop")
    before = snapshot(root)
    assert scan(made) == {"ready": 1, "held": 2, "minutes": 2, "error": "", "url": None, "page": None}
    assert len(calls) == 3 and snapshot(root) == before

    # Replacing a plan, advancing HEAD and moving a packed main-line ref each invalidate it.
    path = root / "vizzer/reviews/plans/jobs.json"
    path.write_text(path.read_text().replace('"title": "Jobs"', '"title": "Other jobs"'))
    assert scan(made)["ready"] == 0 and len(calls) == 4
    run_git(root, "commit", "--allow-empty", "-m", "new build")
    scan(made)
    assert len(calls) == 5
    (root / "vizzer/velocity-merges.json").write_text(merge_ledger_text([], "origin/main"))
    run_git(root, "update-ref", "refs/remotes/origin/main", commit)
    run_git(root, "pack-refs", "--all")
    scan(made)
    assert len(calls) == 6
    run_git(root, "update-ref", "refs/remotes/origin/main", "HEAD")
    before = snapshot(root)
    scan(made)
    assert len(calls) == 7 and snapshot(root) == before
    scan(made)
    assert len(calls) == 7


def test_the_source_a_row_is_pinned_to_changes_the_count(tmp_path, served):
    made, _ = served
    root, _, _ = project_with_checks(tmp_path, manual=1)
    pinned = root / "pinned.txt"
    pinned.write_text("It works.\n")
    path = root / "vizzer/reviews/plans/jobs.json"
    plan = json.loads(path.read_text())
    del plan["mainJobs"]  # main jobs follow their story and pin nothing
    for row in plan["rows"]:
        row["source"].update(path="pinned.txt", fingerprint=hashlib.sha256(pinned.read_bytes()).hexdigest())
    path.write_text(json.dumps(plan))
    shutil.rmtree(root / "vizzer/reviews/runs")  # they belong to the plan as it was
    assert not scan(made)["error"]
    pinned.write_text("It works differently.\n")
    assert scan(made)["error"] == hub_testing.ERROR, "the testing page cannot use that plan any more either"


def test_off_unreadable_and_empty_are_different(tmp_path, served, monkeypatch):
    made, _ = served
    root = figures_project(tmp_path, "Empty")
    write_graph(root)
    cfg = root / "vizzer/vizzer.toml"
    real = hub_testing.collect
    calls = []
    monkeypatch.setattr(hub_testing, "collect", lambda *a, **kw: calls.append(1) or real(*a, **kw))
    assert made.testing.value(root) is None
    assert scan(made) is None and not calls
    cfg.write_text(cfg.read_text() + "\n[reviews]\nenabled = true\n")
    assert scan(made) is None and not calls, "an older engine has no testing page"
    add_page(root)
    assert scan(made) == {"ready": 0, "held": 0, "minutes": None, "error": "", "url": None, "page": None}
    assert len(calls) == 1
    record = root / test_results.RECORD
    record.parent.mkdir(parents=True, exist_ok=True)
    record.write_text("broken")
    assert scan(made)["error"] == hub_testing.ERROR
    assert len(calls) == 2
    record.unlink()
    assert not scan(made)["error"] and len(calls) == 3
    plans = root / "vizzer/reviews/plans"
    plans.mkdir(parents=True)
    (plans / "broken.json").write_text("broken")
    assert scan(made)["error"] == hub_testing.ERROR
    cfg.write_text(cfg.read_text().replace("enabled = true", "enabled = false"))
    assert scan(made) is None and len(calls) == 4


def test_a_slow_project_delays_neither_the_page_nor_the_others(tmp_path, served, monkeypatch):
    made, port = served
    fast = figures_project(tmp_path, "Fast", config="[reviews]\nenabled = true\n")
    slow = figures_project(tmp_path, "Slow", config="[reviews]\nenabled = true\n")
    for root in (fast, slow):
        write_graph(root, Item(id="story:one", title="One", status="building"))
        add_page(root)
    made.scan_facts()
    entered, release, stop = threading.Event(), threading.Event(), threading.Event()
    real = hub_testing.collect

    def collect_slowly(graph, cfg, root, **kwargs):
        if root == slow:
            entered.set()
            assert release.wait(10)
        return real(graph, cfg, root, **kwargs)

    monkeypatch.setattr(hub_testing, "collect", collect_slowly)
    projects = sorted(hub_registry.load(), key=lambda p: p.name)
    thread = threading.Thread(target=made.testing.run, args=(stop, lambda: projects), daemon=True)
    thread.start()
    try:
        assert entered.wait(10)
        start = time.monotonic()
        rows = listed(port)[1]
        assert time.monotonic() - start < 1
        assert rows["Fast"]["testing"]["ready"] == 0 and rows["Slow"]["testing"] is None
        write_graph(fast, Item(id="story:one", title="One", status="building"),
                    Item(id="story:two", title="Two", status="building"))
        made.scan_facts()
        assert listed(port)[1]["Fast"]["inProgress"] == 2
        assert not release.is_set()
    finally:
        stop.set()
        release.set()
        thread.join(10)
    assert not thread.is_alive()


def test_a_list_without_the_count_is_accepted(tmp_path, served):
    made, _ = served
    figures_project(tmp_path, "Other")
    made.scan_facts()
    payload = made.payload()
    payload["projects"][0]["testing"] = {"ready": 3, "held": 2, "minutes": 12, "error": "",
                                           "url": "http://127.0.0.1:9000/testing.html"}
    document = hub_computers.own_list(payload)
    row = hub_computers.checked_list(document)[0]
    assert row["testing"] == {"ready": 3, "held": 2, "minutes": 12, "error": "", "url": None}
    for key, bad in (("ready", True), ("held", -1), ("minutes", 2**53), ("error", "x" * 301),
                     ("url", "http://127.0.0.1:9000/testing.html")):
        invalid = deepcopy(document)
        invalid["projects"][0]["testing"][key] = bad
        with pytest.raises(ValueError):
            hub_computers.checked_list(invalid)
    for impossible in ({"ready": 0, "held": 0, "minutes": 5, "error": ""},
                       {"ready": 3, "held": 0, "minutes": 2, "error": ""},
                       {"ready": 3, "held": 0, "minutes": None, "error": "Broken."},
                       {"ready": 0, "held": 1, "minutes": None, "error": "Broken."}):
        invalid = deepcopy(document)
        invalid["projects"][0]["testing"] = impossible
        with pytest.raises(ValueError):
            hub_computers.checked_list(invalid)
    del document["projects"][0]["testing"]
    assert hub_computers.checked_list(document)[0]["testing"] is None
