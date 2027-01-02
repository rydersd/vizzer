"""Owner review queues are computed from records and keep targets independent."""
from collections import defaultdict
import json
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

from vizzer.config import Config
from vizzer.cli import main
from vizzer.model import Graph, Item
from vizzer.render.testing import collect
from vizzer.review_contract import plan_fingerprint
from vizzer.review_service import append_review_event, load_review_plans, review_state, review_testing_state
from vizzer.testing_facts import ResultIndex, TestIndex as Index, machine_selectors, owner_state, passed_on, rows_on_target
from vizzer.review_offer import offer
from vizzer.testing_next import build_facts, next_lists, unfinished_dependencies
from vizzer.velocity import Merge

from test_results_record import case, junit, repository
from test_testing_page import OLD, CHANGE
from test_testing_results import FILE, BLOB, COMMIT, result

SELECTOR = f"{FILE}::test_line"
INDEX = Index({FILE: "def test_line(): pass"})
DONE = {"shipped"}


def event(kind="agent", target="mac", build=42, at=CHANGE, verdict="pass"):
    value = {"actor": {"kind": kind}, "verdict": verdict, "recordedAt": at.isoformat()}
    if target is not None:
        value["target"] = target
    if build is not None:
        value["build"] = build
    return value


def row(name, *, runs=None, minutes=1, tests=None, manual=True):
    value = {"id": name, "title": name, "key": f"plan/fingerprint/{name}",
             "source": {"itemId": f"story:{name}"}, "latest": {}}
    if minutes is not None:
        value["minutes"] = minutes
    if tests is not None:
        value["tests"] = tests
    elif manual:
        value["machineCheck"] = "A person must judge the experience."
    if runs is None:
        runs = {"mac": {"agent": event()}}
    value["latestByTarget"] = runs
    value["latest"] = {actor: run for target in runs.values() for actor, run in target.items()}
    return value


def plan(name, rows, *, main=False):
    return {"id": name, "fingerprint": "f", "mainJobs": main, "rows": rows}


def queue(plans, *, entries=(), changes=None, items=None, visible=None, covered=None, blobs=None,
          questions=(), known=True, reviews=True, unread=()):
    state = {"plans": plans}
    results = ResultIndex(entries)
    builds = build_facts(state, results)
    if items is None:
        items = {r["source"]["itemId"]: Item(id=r["source"]["itemId"], title=r["title"], status="shipped")
                 for p in plans for r in p["rows"]}
    stories = {key: {"visible": key not in (visible or set()), "machineTargets": {}, "machineWithoutResult": "not checked"}
               for key in items if key not in unread}
    return next_lists(state, reviews, known, builds, stories, items, DONE, changes or {}, INDEX, results,
                      {COMMIT: {1}} if covered is None else covered,
                      {FILE: BLOB} if blobs is None else blobs, unfinished_dependencies(items, DONE, questions))


def test_main_jobs_come_before_changes_and_ten_rows_at_most():
    main = plan("jobs", [row("open", minutes=2), row("save", minutes=3)], main=True)
    changes = [row(f"change-{n}") for n in range(12)]
    hidden = row("hidden")
    judged = row("judged", runs={"mac": {"agent": event(), "owner": event("owner")}})
    dates = defaultdict(list, {r["source"]["itemId"]: [Merge(1, OLD + timedelta(days=n), True)]
                              for n, r in enumerate([*changes, hidden, judged])})
    plans = [plan("changes", [*changes, hidden, judged]), main]
    result_list = queue(plans, changes=dates, visible={"story:hidden"})["lists"][0]
    assert [r["title"] for r in result_list["rows"]] == ["open", "save", *[f"change-{n}" for n in range(11, 3, -1)]]
    assert result_list["waiting"] == 4 and result_list["minutes"] == 13
    assert result_list["rows"][0]["href"] == "constellation.html#reviews?plan=jobs&row=open&target=mac"
    main["rows"][0].pop("minutes")
    assert queue(plans, changes=dates, visible={"story:hidden"})["lists"][0]["minutes"] is None
    # A non-product merge does not qualify, nor does a change with no verdict after it if it is hidden.
    dates["story:change-11"] = [Merge(1, OLD, False)]
    assert "change-11" not in [r["title"] for r in queue(plans, changes=dates)["lists"][0]["rows"]]


def test_each_held_reason_and_its_near_miss():
    def check(candidate, reason, *, entries=(), **kwargs):
        answer = queue([plan("jobs", [candidate], main=True)], entries=entries, **kwargs)["lists"][0]
        assert not answer["rows"] and answer["held"] == {reason: 1}
    passing = row("draw", tests=[SELECTOR])
    recorded = [result()]
    assert queue([plan("jobs", [passing], main=True)], entries=recorded)["lists"][0]["rows"]
    check(row("draw", manual=False), "No test is named and no reason is given.")
    check(row("draw", tests=[f"{FILE}::test_missing"]), "A named test does not exist.", entries=recorded)
    check(passing, "A named test failed on this target.", entries=[result(outcome="failed")])
    check(passing, "A named test has not passed on this target.", entries=[result(outcome="skipped")])
    check(passing, "The tests passed before a recorded change.", entries=recorded, blobs={FILE: "c" * 40})
    check(passing, "The test results cannot be established.", entries=recorded, covered={})
    check(row("draw", runs={"mac": {}}), "No agent has tried it on this target yet.", entries=recorded)
    older = row("draw", runs={"mac": {"agent": event(build=999, at=OLD)}})
    newer = row("new", runs={"mac": {"agent": event(build=1)}})
    result_list = queue([plan("jobs", [older, newer], main=True)])["lists"][0]
    assert result_list["newest"] == {"build": 1}
    assert result_list["held"] == {"No agent has tried it on the newest build yet.": 1}
    assert [r["title"] for r in result_list["rows"]] == ["new"]
    item = Item(id="story:draw", title="Draw", status="ready")
    check(passing, "The story is not finished.", entries=recorded, items={item.id: item})
    item.status = "shipped"
    item.deps = ["story:dep"]
    changed = {item.id: [Merge(1, OLD, True)]}
    def check_change(reason, **kwargs):
        answer = queue([plan("changes", [passing])], entries=recorded, changes=changed, **kwargs)["lists"][0]
        assert not answer["rows"] and answer["held"] == {reason: 1}
    check_change("A story it needs is not finished.", items={item.id: item})
    # The page knows nothing about the tests of an unfinished story, and still says why its change is held.
    started = Item(id="story:draw", title="Draw", status="ready")
    check_change("The story is not finished.", items={started.id: started}, unread={started.id})
    # The owner named the main jobs: what else those stories wait for does not hold them.
    assert queue([plan("jobs", [passing], main=True)], entries=recorded, items={item.id: item})["lists"][0]["rows"]
    dep = Item(id="story:dep", title="Dependency", status="shipped")
    items = {item.id: item, dep.id: dep}
    asked = [SimpleNamespace(story_id=dep.id)]
    check_change("A question about this story or a story it needs is still open.", items=items, questions=asked)
    assert queue([plan("jobs", [passing], main=True)], entries=recorded, items=items, questions=asked)["lists"][0]["rows"]
    assert queue([plan("changes", [passing])], entries=recorded, changes=changed, items=items)["lists"][0]["rows"]
    assert queue([plan("jobs", [row("manual")], main=True)])["lists"][0]["rows"]


def test_targets_have_their_own_verdicts_and_lists():
    runs = {"mac": {"agent": event(), "owner": event("owner")},
            "ipad": {"agent": event(target="ipad", build=12)},
            "": {"owner": event("owner", target=None, build=None)}}
    candidate = row("draw", runs=runs)
    lists = {r["target"]: r for r in queue([plan("jobs", [candidate], main=True)])["lists"]}
    assert lists["mac"]["lastTested"] == {"build": 42} and not lists["mac"]["rows"]
    assert lists["ipad"]["lastTested"] == {} and lists["ipad"]["rows"][0]["title"] == "draw"
    assert lists[""]["lastTested"] == {}
    assert owner_state(rows_on_target([candidate], "mac"), [], OLD, True)[0] == "passed"
    assert owner_state(rows_on_target([candidate], "ipad"), [], OLD, True)[0] == "ready"
    assert owner_state(rows_on_target([candidate], "other"), [], OLD, True)[0] == "held"
    assert owner_state(rows_on_target([candidate], ""), [], OLD, True)[3] == [{"verdict": "pass", "at": CHANGE.isoformat()}]
    candidate.pop("machineCheck")
    candidate["tests"] = [SELECTOR]
    lists = {r["target"]: r for r in queue([plan("jobs", [candidate], main=True)], entries=[result()])["lists"]}
    assert not lists["ipad"]["rows"] and lists["ipad"]["held"] == {"A named test has not passed on this target.": 1}
    # A machine commit is the fallback for a target without any recorded review build.
    assert build_facts({"plans": []}, ResultIndex([result()])) == [
        {"target": "mac", "newest": {"commit": COMMIT}, "lastTested": {}}]


def test_a_newer_failed_run_and_a_verdict_on_an_older_build_are_noticed():
    newer = "b" * 40
    old = {**event(build=None), "commit": COMMIT}
    passed = {**event("owner", build=None, at=CHANGE + timedelta(hours=1)), "commit": COMMIT}
    candidate = row("draw", tests=[SELECTOR], runs={"mac": {"agent": old, "owner": passed}})
    later = {**result(outcome="failed", commit=newer), "at": (CHANGE + timedelta(minutes=5)).isoformat()}
    answer = queue([plan("jobs", [candidate], main=True)], entries=[later])["lists"][0]
    assert answer["newest"] == {"commit": newer} and answer["lastTested"] == {"commit": COMMIT}
    assert answer["held"] == {"A named test failed on this target.": 1}
    # The owner judged a build without the change, after the change was merged.
    agent = {**event(build=None, at=CHANGE + timedelta(hours=2)), "commit": newer}
    candidate = row("draw", runs={"mac": {"agent": agent, "owner": passed}})
    changes = {"story:draw": [Merge(2, CHANGE, True)]}
    shown = lambda covered: queue([plan("changes", [candidate])], changes=changes, covered=covered)["lists"][0]["rows"]
    assert shown({COMMIT: {1}}) and not shown({COMMIT: {1, 2}}) and not shown({COMMIT: "unavailable"})
    rows = rows_on_target([candidate], "mac")
    assert owner_state(rows, changes["story:draw"], OLD, True, {COMMIT: {1}})[0] == "out of date"
    assert owner_state(rows, changes["story:draw"], OLD, True, {COMMIT: {1, 2}})[0] == "passed"


def test_a_class_with_an_unrun_test_has_not_passed():
    index = Index({FILE: "class TestDraw:\n    def test_line(self): pass\n    def test_save(self): pass\n"})
    def passed(*names):
        results = ResultIndex([result(name) for name in names])
        return passed_on(machine_selectors([f"{FILE}::TestDraw"], index, results)[1], "mac", COMMIT)
    assert not passed("TestDraw::test_line")
    assert passed("TestDraw::test_line", "TestDraw::test_save")


def test_two_main_job_plans_are_said_and_not_used():
    a = plan("a", [row("a")], main=True)
    b = plan("b", [row("b")], main=True)
    change = plan("change", [row("c")])
    result_list = queue([a, b, change], changes={"story:c": [Merge(1, OLD, True)]})
    assert "More than one plan" in result_list["message"]
    assert [r["title"] for r in result_list["lists"][0]["rows"]] == ["c"]
    assert queue([a])["lists"][0]["rows"][0]["title"] == "a"


def test_vizzers_own_main_jobs_plan_is_valid():
    root = Path(__file__).resolve().parents[1]
    cfg = Config.load(root)
    assert cfg.get("reviews.enabled") is True
    plans = [p for p in load_review_plans(cfg, root) if p.get("mainJobs")]
    assert len(plans) == 1
    rows = plans[0]["rows"]
    assert [r["minutes"] for r in rows] == [1, 1, 3, 3, 1, 3, 1, 2, 10]
    assert [r["id"] for r in rows] == ["hub", "answer", "read-and-edit", "discuss", "next-steps",
                                      "follow-links", "theme", "tablet", "free-use"]
    paths = {selector.split("::")[0] for r in rows for selector in r.get("tests", [])}
    index = Index({path: (root / path).read_text() for path in paths})
    for r in rows:
        assert (root / f"product-spec/stories/{r['source']['itemId'].split(':')[1]}.md").is_file()
        assert bool(r.get("tests")) != bool(r.get("machineCheck"))
        assert all(index.match(selector) == "named" for selector in r.get("tests", []))


def test_recorded_results_offer_the_rows_and_a_story_edit_changes_nothing(tmp_path, capsys, monkeypatch):
    root, commit = repository(tmp_path)
    story = root / "stories/draw.md"
    for path, text in {
        root / "vizzer/vizzer.toml": '[sources.spec_tree]\nenabled = true\nglob = "stories/*.md"\n[reviews]\nenabled = true\n',
        story: "# Draw\n\n> Status: shipped\n",
        root / "vizzer/reviews/plans/jobs.json": json.dumps({"schema": 1, "id": "jobs", "title": "Jobs", "mainJobs": True, "rows": [
            {"id": name, "title": name, "source": {"itemId": "story:draw"}, "definitionOfDone": ["It feels right."],
             "steps": [{"id": "try", "instruction": "Draw.", "expected": "It feels right.", "mode": "manual"}],
             "evidenceRequirements": [], "minutes": 1, **check}
            for name, check in {"line": {"tests": ["tests/test_draw.py::test_line"]},
                                "save": {"tests": ["tests/test_draw.py::test_save"]},
                                "feel": {"machineCheck": "Only a person feels it."}}.items()]}),
    }.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    cfg = Config.load(root)
    graph = Graph(items=[Item(id="story:draw", title="Draw", status="shipped", source={"path": "stories/draw.md"})], vocab=cfg.vocab)

    def record(*cases):
        assert main(["results", "add", str(junit(tmp_path, cases="".join(cases))), "--commit", commit, "--target", "mac",
                     "--root", str(root)]) == 0
        return capsys.readouterr().out

    def page():
        next_review = collect(graph, cfg, root)[0]["nextReview"]
        assert not next_review["message"]
        only, = next_review["lists"]
        return only

    failed = case("test_save", "<failure/>", classname="tests.test_draw.TestDraw")
    assert "2 review rows are ready for the owner" in record(case(), failed)
    assert [row["title"] for row in page()["rows"]] == ["line", "feel"]
    assert page()["newest"] == {"commit": commit}
    assert "review row" not in record(case(), failed), "the same build is offered once"
    row = review_state(cfg, root)["plans"][0]["rows"][0]
    agent = row["latest"]["agent"]
    assert agent["verdict"] == "skipped" and agent["target"] == "mac"
    plan = load_review_plans(cfg, root)[0]
    append_review_event(cfg, root, "jobs", {
        "eventId": "owner-1", "recordedAt": "2030-01-02T12:00:00Z", "actor": {"kind": "owner", "id": "owner"}, "planId": "jobs",
        "rowId": "line", "planFingerprint": plan_fingerprint(plan), "basedOnAgentEventId": agent["eventId"], "evidence": [],
        "stepResults": [{"stepId": "try", "outcome": "pass"}], "verdict": "pass"}, expected_revision=2, allow_owner=True)
    story.write_text(story.read_text() + "\nA note about an answer.\n")
    assert [row["title"] for row in page()["rows"]] == ["feel"]
    assert page()["lastTested"] == {"commit": commit}
    # What the judged commit holds is looked up even without a test result of it.
    from vizzer.render import testing
    asked, real = [], testing._covered_merges
    monkeypatch.setattr(testing, "_covered_merges", lambda root, entries, *rest: asked.extend(entries) or real(root, entries, *rest))
    record_file = root / ".vizzer/runtime/test-results.json"
    kept = record_file.read_text()
    record_file.write_text('{"schema": 1, "results": []}')
    page()
    assert {entry["commit"] for entry in asked} == {commit}
    record_file.write_text(kept)
    # A changed list starts again and keeps the page readable.
    path = root / "vizzer/reviews/plans/jobs.json"
    path.write_text(path.read_text().replace('"title": "Jobs"', '"title": "My jobs"'))
    assert not page()["rows"]
    assert "2 review rows" in record(case(), failed)
    assert [row["title"] for row in page()["rows"]] == ["line", "feel"]


def test_an_offer_hides_no_agents_run_and_survives_another_writer(tmp_path, monkeypatch):
    from vizzer import review_offer
    root, commit = repository(tmp_path)
    plans = root / "vizzer/reviews/plans"
    plans.mkdir(parents=True)
    (root / "vizzer/vizzer.toml").write_text("[reviews]\nenabled = true\n")
    (plans / "jobs.json").write_text(json.dumps({"schema": 1, "id": "jobs", "title": "Jobs", "mainJobs": True, "rows": [
        {"id": name, "title": name, "source": {"itemId": "story:draw"}, "definitionOfDone": ["It feels right."],
         "steps": [{"id": "try", "instruction": "Draw.", "expected": "It feels right.", "mode": "manual"}],
         "evidenceRequirements": [], "machineCheck": "Only a person feels it."} for name in ("one", "two")]}))
    cfg = Config.load(root)
    plan, = load_review_plans(cfg, root)

    def agent(name, target, at, revision):
        append_review_event(cfg, root, "jobs", {
            "eventId": name, "recordedAt": at, "actor": {"kind": "agent", "id": "tester"}, "planId": "jobs", "rowId": "one",
            "planFingerprint": plan_fingerprint(plan), "evidence": [], "verdict": "fail", "target": target, "build": 7,
            "stepResults": [{"stepId": "try", "outcome": "fail"}]}, expected_revision=revision, allow_owner=False)

    def latest():
        return {row["id"]: {target: runs["agent"]["actor"]["id"] for target, runs in row["latestByTarget"].items()}
                for row in review_state(cfg, root)["plans"][0]["rows"]}

    record = root / ".vizzer/runtime/test-results.json"
    record.parent.mkdir(parents=True, exist_ok=True)
    def results(*runs):
        record.write_text(json.dumps({"schema": 1, "results": [
            {**result(f"test_{n}", commit=sha, target=target), "file": "tests/test_draw.py", "at": at}
            for n, (sha, target, at) in enumerate(runs)]}))

    agent("real", "mac", "2026-12-20T12:00:00Z", 0)
    results((commit, "mac", "2026-12-20T12:00:00+00:00"))
    assert offer(root, commit, "mac") == 1
    assert latest() == {"one": {"mac": "tester"}, "two": {"mac": "test-run"}}, "results hide no run of an agent from the same moment or later"
    # The offer came last, and the newest build is still the one the agent ran after the tests.
    newest = lambda: build_facts(review_testing_state(cfg, root), ResultIndex(json.loads(record.read_text())["results"]))[0]["newest"]
    results((commit, "mac", "2026-12-19T12:00:00+00:00"))
    assert newest() == {"build": 7}
    results((commit, "mac", "2026-12-19T12:00:00+00:00"), ("f" * 40, "mac", "2026-12-21T12:00:00+00:00"))
    assert offer(root, commit, "mac") == 0, "a newer commit was tested since"

    # Somebody else writes between reading the records and writing the offer.
    results((commit, "ipad", "2026-12-22T12:00:00+00:00"))
    real, calls = review_offer.append_run, []
    def interrupted(*args, **kwargs):
        if not calls:
            calls.append(1)
            agent("meanwhile", "linux", "2026-12-22T13:00:00Z", kwargs["expected_revision"])
        return real(*args, **kwargs)
    monkeypatch.setattr(review_offer, "append_run", interrupted)
    assert offer(root, commit, "ipad") == 2
    assert latest()["one"] == {"mac": "tester", "linux": "tester", "ipad": "test-run"}
    # That writer tested a newer commit: the older one is no longer offered.
    def overtaken(*args, **kwargs):
        if len(calls) == 1:
            calls.append(1)
            results((commit, "web", "2026-12-23T12:00:00+00:00"), ("f" * 40, "web", "2026-12-24T12:00:00+00:00"))
            agent("overtaken", "linux", "2026-12-24T13:00:00Z", kwargs["expected_revision"])
        return real(*args, **kwargs)
    monkeypatch.setattr(review_offer, "append_run", overtaken)
    results((commit, "web", "2026-12-23T12:00:00+00:00"))
    assert offer(root, commit, "web") == 0 and "web" not in latest()["one"]


def test_a_commit_made_during_the_recording_is_not_the_one_offered(tmp_path, monkeypatch, capsys):
    from vizzer import review_offer, test_results
    root, commit = repository(tmp_path)
    real, offered = test_results.add, []
    def add(*args, **kwargs):
        recorded = real(*args, **kwargs)
        monkeypatch.setattr(test_results, "tested_commit", lambda *_: "e" * 40)
        return recorded
    monkeypatch.setattr(test_results, "add", add)
    monkeypatch.setattr(review_offer, "offer", lambda _, sha, target: offered.append((sha, target)) or 0)
    assert main(["results", "add", str(junit(tmp_path, cases=case())), "--commit", "HEAD", "--target", "mac", "--root", str(root)]) == 0
    assert offered == [(commit, "mac")]
