"""Testing-page facts and their nearest counterexamples."""
from datetime import date, datetime, timezone
import copy
import json

from vizzer.config import Config, DEFAULTS
from vizzer.model import Graph, Group, Item
from vizzer.render import testing
from vizzer.testing_facts import (
    REASONS, TestIndex as Index, blind_spots, machine_state, named_tests,
    owner_state, ready_dates, story_facts,
)
from vizzer.velocity import Merge


TODAY = date(2026, 12, 30)
OLD = datetime(2026, 12, 1, tzinfo=timezone.utc)
VERDICT_AT = datetime(2026, 12, 10, tzinfo=timezone.utc)
CHANGE = datetime(2026, 12, 20, tzinfo=timezone.utc)


def row(verdict=None, *, agent=False):
    latest = {}
    if verdict:
        latest["owner"] = {"actor": {"kind": "owner"}, "verdict": verdict,
                           "recordedAt": VERDICT_AT.isoformat()}
    if agent:
        latest["agent"] = {"actor": {"kind": "agent"}, "verdict": "pass",
                           "recordedAt": OLD.isoformat()}
    return {"key": "plan/fingerprint/row", "latest": latest}


def test_names_are_read_from_test_sections_only():
    text = """# Draw
## Implementation
- `tests/test_ignored.py::test_ignored`
## Named tests
- `tests/test_draw.py::test_line`
- `tests/test_draw.py::test_line`
### Browser
- `web/tests/draw.spec.ts::draws a line`
## Acceptance criteria
- `DrawTests/testLine`
- `tests/test_save.py`
## Other
- `tests/test_extra.py`
"""
    assert named_tests(text) == ["tests/test_draw.py::test_line", "web/tests/draw.spec.ts::draws a line",
                                 "DrawTests/testLine", "tests/test_save.py"]
    assert named_tests("## Implementation\n`tests/test_draw.py`") == []
    assert named_tests("## Tests\ntests/test_draw.py::test_line, tests/test_draw.py::test_save") == [
        "tests/test_draw.py::test_line", "tests/test_draw.py::test_save"]


def test_a_missing_and_an_ambiguous_test_are_told_apart():
    index = Index({"tests/test_draw.py": "class First:\n    def test_line(self): pass\nclass Second:\n    def test_line(self): pass\n",
                   "web/tests/draw.spec.ts": 'test("draws a line", () => {});\nit(`saves`, () => {});',
                   "Tests/DrawTests.swift": "struct DrawTests {\n @Test func line() {}\n func testSave() {}\n}",
                   "tests/test_generated.py": "@pytest.mark.parametrize('x', [1])\ndef test_case(x): pass"})
    assert index.match("tests/test_draw.py::test_line") == "unknown"
    assert index.match("tests/test_draw.py::First::test_line") == "named"
    assert index.match("tests/test_draw.py::test_missing") == "missing"
    assert index.match("tests/test_draw.py") == "named"
    assert index.match("web/tests/draw.spec.ts::draws a line") == "named"
    assert index.match("web/tests/draw.spec.ts::saves") == "named"
    assert index.match("DrawTests/testSave") == "named"
    assert index.match("DrawTests::line") == "named"
    assert index.match("tests/test_generated.py::test_case[1]") == "unknown"
    assert machine_state("## Tests\n`tests/test_draw.py::test_missing`", index)[0] == "test missing"
    assert machine_state("## Tests\n`tests/test_draw.py::test_line`", index)[0] == "unknown"
    assert machine_state("## Tests\n`tests/test_draw.py::First::test_line`", index)[0] == "named, no results yet"
    assert machine_state("## Tests\nNo names", index)[0] == "not checked"


def test_xcode_names_helper_types_and_line_numbers_find_their_test():
    index = Index({"ios/PadTests/LayerTests.swift": "final class LayerTests {\n    struct Helper {\n        func make() {}\n    }\n\n"
                                                    "    @Test func keepsPaint() {}\n}\nstruct OtherTests {\n    @Test func saves() {}\n}",
                   "tests/test_draw.py": "class TestDraw:\n    def test_line(self): pass\n    def test_save(self): pass\n"})
    assert index.match("LayerTests/keepsPaint") == "named"  # the helper type does not hide the class
    assert index.match("PadTests/LayerTests/keepsPaint") == "named"
    assert index.match("PadTests/LayerTests") == "named"
    assert index.match("PadTests/LayerTests.swift:5") == "named"
    assert index.match("tests/test_draw.py::TestDraw") == "named"
    assert index.match("OtherTests/keepsPaint") == "missing"
    assert index.match("PadTests/GoneTests") == "missing"
    assert index.match("macTests/LayerTests.swift") == "missing"


def test_planned_names_are_not_tests():
    text = "## Named tests\n- (planned) `tests/test_draw.py::test_line`\n- `tests/test_draw.py::test_save`"
    assert named_tests(text) == ["tests/test_draw.py::test_save"]
    assert named_tests("## Tests\n- (planned) `tests/test_draw.py`") == []
    assert named_tests("## Tests\n- `tests/test_draw.py` (already planned last week)") == ["tests/test_draw.py"]


def test_each_owner_state_and_its_near_miss():
    later = Merge(2, CHANGE, True)
    earlier = Merge(1, OLD, True)
    cases = [([], [], "nothing to judge"), ([row()], [], "held"),
             ([row(agent=True)], [], "ready"), ([row("fail")], [later], "failed"),
             ([row("pass")], [later], "out of date"), ([row("pass")], [earlier], "passed"),
             ([row("skipped")], [later], "skipped"), ([row("blocked")], [], "held")]
    for rows, merges, expected in cases:
        assert owner_state(rows, merges, OLD, True)[0] == expected
    assert owner_state([row("pass")], [], CHANGE, True)[0] == "unknown"
    assert owner_state([row(agent=True)], [], OLD, True)[0] != "passed"
    assert owner_state([row("pass"), row("fail")], [later], OLD, False)[0] == "unknown"
    item = Item(id="story:draw", title="Draw")
    skipped = row("skipped")
    assert story_facts(item, "## Tests", Index({}), [skipped], [], OLD, True, True, {}, TODAY)["checked"] is False
    skipped["ownerChecked"] = True
    assert story_facts(item, "## Tests", Index({}), [skipped], [], OLD, True, True, {}, TODAY)["checked"] is True


def test_each_blind_spot_and_its_near_miss():
    visible = Merge(2, CHANGE, True)
    infra = Merge(2, CHANGE, False)
    ready = [row(agent=True)]
    key = ready[0]["key"]
    def reasons(machine="named, no results yet", owner="held", rows=(), merges=(), dates=None):
        return blind_spots(machine, owner, rows, merges, VERDICT_AT, dates or {}, TODAY)
    assert reasons(machine="not checked") == [REASONS[0]]
    assert reasons(machine="unknown") == []
    assert reasons(machine="test missing") == [REASONS[1]]
    assert reasons(owner="nothing to judge", merges=[visible]) == [REASONS[2]]
    assert reasons(owner="nothing to judge", merges=[infra]) == []
    assert reasons(owner="nothing to judge", merges=[Merge(1, OLD, True)]) == []
    assert reasons(owner="held", rows=[row()], merges=[visible]) == []
    assert reasons(owner="out of date", merges=[visible]) == [REASONS[3]]
    assert reasons(owner="failed", merges=[visible]) == []
    assert reasons(owner="ready", rows=ready, dates={key: "2026-12-15"}) == [REASONS[4]]
    assert reasons(owner="ready", rows=ready, dates={key: "2026-12-16"}) == []
    assert reasons(owner="ready", rows=ready) == []
    assert ready_dates({"story:a": ready}, {}, TODAY) == {key: TODAY.isoformat()}
    assert ready_dates({"story:a": ready}, {key: "2026-12-15"}, TODAY) == {key: "2026-12-15"}
    assert ready_dates({"story:a": [row("pass", agent=True)]}, {key: "2026-12-15"}, TODAY) == {}
    item = Item(id="story:draw", title="Draw")
    first_seen = story_facts(item, "## Tests", Index({}), ready, [], OLD, True, True,
                             {key: "2026-12-16"}, TODAY, {key})
    assert REASONS[4] in first_seen["uncertainReasons"]
    known_old = story_facts(item, "## Tests", Index({}), ready, [], OLD, True, True,
                            {key: "2026-12-15"}, TODAY, {key})
    assert REASONS[4] in known_old["reasons"] and REASONS[4] not in known_old["uncertainReasons"]
    for product_known in (True, False):  # a project that does not say where its product source is
        unseen = story_facts(item, "## Tests", Index({}), [], [infra], OLD, True, True, {}, TODAY, product_known=product_known)
        assert REASONS[2] not in unseen["reasons"]
        assert (REASONS[2] in unseen["uncertainReasons"]) is not product_known


def test_a_story_appears_once_with_all_reasons_in_order(tmp_path, monkeypatch):
    config = copy.deepcopy(DEFAULTS)
    config["reviews"]["enabled"] = True
    cfg = Config(data=config)
    item = Item(id="story:draw", title="Draw", status="shipped", source={"path": "draw.md"})
    (tmp_path / "draw.md").write_text("## Tests\nNo names")
    graph = Graph(items=[item])
    monkeypatch.setattr(testing, "review_testing_state", lambda *_: {"plans": [], "warnings": []})
    monkeypatch.setattr(testing, "_merges", lambda *_: ([Merge(2, CHANGE, True, stories=(item.id,))], "main", []))
    props, _ = testing.collect(graph, cfg, tmp_path, today=TODAY)
    assert props["stories"][item.id]["reasons"] == [REASONS[0], REASONS[2]]
    assert [story_id for group in props["blindGroups"] for story_id in group["stories"]] == [item.id]
    assert props["areas"][0]["blindSpots"] == 1


def test_unreadable_records_say_unknown(tmp_path):
    assert machine_state(None, Index({}))[0] == "unknown"
    assert machine_state("## Tests\n`tests/test_draw.py`", Index(None))[0] == "unknown"
    assert Index({"tests/test_draw.py": None}).match("tests/test_draw.py::test_line") == "unknown"
    assert owner_state([row("pass")], [], None, True)[0] == "unknown"
    assert owner_state([row("pass")], [], OLD, False)[0] == "unknown"
    path = tmp_path / testing.READY_PATH
    path.parent.mkdir(parents=True)
    path.write_text("not json")
    assert testing._ready_history(tmp_path) is None
    path.write_text(json.dumps({"schema": 1, "rows": {"row": "2026-12-20"}}))
    assert testing._ready_history(tmp_path) == {"rows": {"row": "2026-12-20"}, "unknownSince": []}


def test_reviews_switched_off_leaves_the_machine_half(tmp_path, make_repo):
    from conftest import run_git
    repo = make_repo(tmp_path, "mixed_proj")
    (repo / "tests").mkdir()
    (repo / "tests/test_draw.py").write_text("def test_line(): pass")
    run_git(repo, "add", "tests/test_draw.py")
    (repo / "tests/test_untracked.py").write_text("def test_line(): pass")
    (repo / "draw.md").write_text("## Tests\n`tests/test_draw.py::test_line`")
    item = Item(id="story:draw", title="Draw", status="shipped", source={"path": "draw.md"}, group="capability:draw")
    graph = Graph(items=[item, Item(id="story:open", title="Open", status="ready")],
                  groups=[Group("capability:draw", "capability", "Draw")])
    cfg = Config(data=copy.deepcopy(DEFAULTS))
    props, entry = testing.collect(graph, cfg, repo, refresh=True, today=TODAY)
    assert entry is None and not props["reviews"]
    assert list(props["stories"]) == [item.id]
    assert props["stories"][item.id]["owner"] is None
    assert props["areas"][0]["machines"] == {"named, no results yet": 1}
    assert props["areas"][0]["you"] == {}
    assert testing._test_index(repo).match("tests/test_untracked.py::test_line") == "missing"
    hidden = story_facts(item, "> Visible: no\n## Tests\n", Index({}), [row("pass")], [], OLD, True, True, {}, TODAY)
    assert hidden["owner"] is None and hidden["reasons"] == [REASONS[0]]
