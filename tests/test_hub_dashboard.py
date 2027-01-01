"""The hub opens on each project's figures and to-dos. Story: hub-project-dashboard.md."""
import json
import time

import pytest

from test_hub import figures_project, rows_of, served, supervisor, work  # noqa: F401
from test_hub_questions import question
from vizzer import hub_facts, hub_registry
from vizzer.hub_page import render_page

GATE = '\n[[gates]]\nitem = "story:gated"\nreason = "waiting on the owner"\n'
STORIES = [{"id": "story:idle", "status": "idea"}, {"id": "story:gated", "status": "idea"},
           {"id": "story:active", "status": "building"}, {"id": "story:done", "status": "shipped"}]


def asked(root, *questions):
    (root / "vizzer/active-work.json").write_text(json.dumps(
        {"schema": 1, "work": [], "questions": list(questions)}))


def page_with(root, *views, route=True):
    """A built map that names its views and how it addresses one story."""
    (root / "vizzer/views").mkdir(exist_ok=True)
    (root / "vizzer/views/constellation.html").write_text(
        ('<meta name="vizzer-story-route" content="#constellation?story=">' if route else "")
        + f'<meta name="vizzer-views" content="{" ".join(views)}">')


def running(made, monkeypatch, url="http://127.0.0.1:1/constellation.html"):
    from vizzer.hub_servers import ServerStatus
    monkeypatch.setattr(made.supervisor, "status",
                        lambda project: ServerStatus("running", url=url, port=1))


def test_projects_come_before_the_question_list():
    page = render_page("token")
    # The list opens from a count in the header; closed, the projects are the first thing in the page.
    assert page.index('id="questions"') < page.index("</header>") < page.index('id="projects"')
    fold = page[:page.index('id="question-groups"')].rsplit("<details", 1)[1]
    assert "</details>" not in fold and " open" not in fold.split(">", 1)[0]


def test_todos_put_blocking_questions_first_and_count_the_rest(tmp_path, served, monkeypatch):
    made, _ = served
    root = figures_project(tmp_path, "Busy", STORIES, config=GATE)
    page_with(root, "constellation")
    asked(root,
          question("question:undated", "story:idle", raisedAt=None),
          question("question:new", "story:idle", raisedAt="2026-12-20T12:00:00Z"),
          question("question:old", "story:idle", raisedAt="2026-12-01T12:00:00Z"),
          question("question:done", "story:done", raisedAt="2026-11-01T12:00:00Z"),
          question("question:holds-active", "story:active", raisedAt="2026-12-25T12:00:00Z"),
          question("question:holds-gated", "story:gated", raisedAt="2026-12-24T12:00:00Z"))
    running(made, monkeypatch)

    row = rows_of(made)[0]["Busy"]

    # What holds up current work first, oldest of those first; then the oldest of the rest.
    assert [todo["id"] for todo in row["todos"]] == [
        "question:holds-gated", "question:holds-active", "question:done"]
    assert [todo["blocking"] for todo in row["todos"]] == [True, True, False]
    assert row["todos"][0]["prompt"] == "Choose for question:holds-gated?"
    assert row["todos"][0]["url"].endswith("#constellation?story=story%3Agated")
    assert row["moreQuestions"] == 3 and row["openQuestions"] == 6


def test_no_questions_and_unreadable_questions_are_told_apart(tmp_path, served):
    made, _ = served
    figures_project(tmp_path, "Quiet", work("building"))
    broken = figures_project(tmp_path, "Broken", work("building"))
    (broken / "vizzer/active-work.json").write_text("{")

    rows = rows_of(made)[0]

    assert rows["Quiet"]["todos"] == [] and rows["Quiet"]["moreQuestions"] == 0
    assert rows["Broken"]["todos"] == [] and rows["Broken"]["moreQuestions"] is None


def test_a_question_that_cannot_open_says_why(tmp_path, served, monkeypatch):
    made, _ = served
    root = figures_project(tmp_path, "Lost", work("building"))
    page_with(root, "constellation")
    asked(root, question("question:lost", "story:nowhere"))
    running(made, monkeypatch)

    todo = rows_of(made)[0]["Lost"]["todos"][0]

    assert todo["id"] == "question:lost" and todo["url"] is None
    assert "unknown story: story:nowhere" in todo["reason"]


def test_only_views_the_page_has_are_linked(tmp_path, served, monkeypatch):
    made, _ = served
    page_with(figures_project(tmp_path, "Some", work("building")),
              "constellation", "dashboard", "reviews", "not-a-view-the-hub-knows")
    old = figures_project(tmp_path, "Older", work("building"))
    (old / "vizzer/views").mkdir()
    # An engine from before the page said so itself, as minified and as written.
    (old / "vizzer/views/constellation.html").write_text(
        "x=new Set([`a`,`b`]);y=new Set(['constellation','dashboard','velocity','bugs','roadmap','table'])")
    figures_project(tmp_path, "Unbuilt", work("building"))

    stopped = rows_of(made)[0]
    assert [(view["id"], view["label"], view["url"]) for view in stopped["Some"]["views"]] == [
        ("constellation", "Map", None), ("dashboard", "Dashboard", None),
        ("reviews", "Reviews", None)]
    assert [view["label"] for view in stopped["Older"]["views"]] == [
        "Map", "Dashboard", "Roadmap", "Velocity", "Bug pulse", "Table"]
    assert stopped["Unbuilt"]["views"] == []

    running(made, monkeypatch)
    made.scan_facts()
    some = next(row for row in made.payload()["projects"] if row["name"] == "Some")
    assert [view["url"] for view in some["views"]] == [
        "http://127.0.0.1:1/constellation.html#" + name
        for name in ("constellation", "dashboard", "reviews")]


def test_the_view_names_this_engine_writes_are_the_ones_its_page_opens(tmp_path):
    from vizzer.config import DEFAULTS, Config
    from vizzer.model import Graph
    from vizzer.render import render_all

    config = Config(data=DEFAULTS)
    page = render_all(Graph(items=[], groups=[], vocab=config.vocab), config, tmp_path,
                      only={"constellation"})["constellation.html"].encode()

    named = hub_facts.page_views(page)
    assert "constellation" in named and "dashboard" in named
    # The older way of finding them reads the page's own script, so the two must agree.
    without = page.replace(b'name="vizzer-views"', b'name="other"')
    assert without != page and hub_facts.page_views(without) == named


def test_a_project_with_a_forest_keeps_one_map_link(tmp_path, served):
    made, _ = served
    page_with(figures_project(tmp_path, "Wooded", work("building")), "constellation", "forest", "peaks", "dashboard")
    assert [view["label"] for view in rows_of(made)[0]["Wooded"]["views"]] == ["Map", "Dashboard"]


@pytest.mark.parametrize("families, expected", [
    ({}, ["Asks", "Current", "Stale"]),
    # A family stays together; the one that needs the owner comes first.
    ({"Current": "Alpha", "Asks": "Beta", "Stale": "Beta"}, ["Asks", "Stale", "Current"]),
])
def test_projects_that_need_the_owner_come_first(tmp_path, served, families, expected):
    made, _ = served
    figures_project(tmp_path, "Current", work("building"))
    figures_project(tmp_path, "Stale", work("building"), age=49)
    asked(figures_project(tmp_path, "Asks", work("building")), question("question:q", "story:0"))
    for name, family in families.items():
        hub_registry.set_family(name, family)

    assert list(rows_of(made)[0]) == expected


def test_reading_a_broken_page_stays_quick():
    """A page is up to 128 MB of someone else's text; nothing in it may stall the hub."""
    for broken in (b"<meta " + b"a" * 200_000, b"new Set([" * 40_000,
                   b"<meta " * 40_000, b'<meta name="vizzer-views" content="' + b"a " * 100_000):
        started = time.monotonic()
        assert hub_facts.page_views(broken) == set() and hub_facts.story_route(broken) is None
        assert time.monotonic() - started < 0.5, broken[:20]


def test_failing_checks_count_only_when_known(tmp_path, served):
    from test_checks import git
    from vizzer import checks

    made, _ = served
    failed = figures_project(tmp_path, 'Failed', work('building'), config='\n[ci]\ngithub = false\n')
    quiet = figures_project(tmp_path, 'Quiet', work('building'))
    git(failed, 'init', '-b', 'main')
    git(failed, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com',
        'commit', '--allow-empty', '-m', 'Initial')
    run = checks.start(failed, git(failed, 'rev-parse', 'HEAD'), ['lint', 'unit'])
    checks.set_check(failed, run, 'lint', 'failed')
    checks.set_check(failed, run, 'unit', 'failed')
    rows = rows_of(made)[0]
    assert rows['Failed']['failingChecks'] == 2
    assert rows['Quiet']['failingChecks'] is None
    checks.set_check(failed, run, 'lint', 'passed')
    checks.set_check(failed, run, 'unit', 'passed')
    checks.finish(failed, run)
    assert rows_of(made)[0]['Failed']['failingChecks'] == 0
