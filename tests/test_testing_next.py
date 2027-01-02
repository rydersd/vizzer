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
from vizzer.review_service import append_review_event, load_review_plans, review_state
from vizzer.testing_facts import ResultIndex, TestIndex as Index, owner_state, rows_on_target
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
          questions=(), known=True, reviews=True):
    state = {"plans": plans}
    results = ResultIndex(entries)
    builds = build_facts(state, results)
    if items is None:
        items = {r["source"]["itemId"]: Item(id=r["source"]["itemId"], title=r["title"], status="shipped")
                 for p in plans for r in p["rows"]}
    stories = {key: {"visible": key not in (visible or set()), "machineTargets": {}, "machineWithoutResult": "not checked"}
               for key in items}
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
    check(row("draw", runs={"mac": {}}), "An agent has not recorded this row on this target.", entries=recorded)
    older = row("draw", runs={"mac": {"agent": event(build=999, at=OLD)}})
    newer = row("new", runs={"mac": {"agent": event(build=1)}})
    result_list = queue([plan("jobs", [older, newer], main=True)])["lists"][0]
    assert result_list["newest"] == {"build": 1}
    assert result_list["held"] == {"An agent has not recorded this row on the newest build.": 1}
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


def test_recorded_results_offer_the_rows_and_a_story_edit_changes_nothing(tmp_path, capsys):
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
    # A changed list starts again and keeps the page readable.
    path = root / "vizzer/reviews/plans/jobs.json"
    path.write_text(path.read_text().replace('"title": "Jobs"', '"title": "My jobs"'))
    assert not page()["rows"]
    assert "2 review rows" in record(case(), failed)
    assert [row["title"] for row in page()["rows"]] == ["line", "feel"]
