"""Testing-page facts and their nearest counterexamples."""
from datetime import date, datetime, timezone
import copy
import json
import os
import time

from vizzer.config import Config, DEFAULTS
from vizzer.model import Graph, Group, Item
from vizzer import testing_facts as facts
from vizzer.render import testing
from vizzer.review_service import review_testing_state
from vizzer.testing_facts import (
    REASONS, TestIndex as Index, blind_spots, machine_state, named_tests,
    is_test_file, owner_state, ready_dates, recorded_rows, story_facts,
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
    assert machine_state("## Tests\n`tests/test_draw.py::First::test_line`", index)[0] == "not run"
    assert machine_state("## Tests\nNo names", index)[0] == "not checked"


def test_text_in_strings_and_comments_is_no_test():
    index = Index({"tests/test_a.py": 'SAMPLE = """\ndef test_quoted(): pass\n"""\nif True:\n    def test_real(): pass\ndef helper():\n    def test_inner(): pass\n',
                   "web/tests/a.spec.ts": '// test("in a line", () => {});\n/* test("in a block", () => {}); */\n'
                                          'const code = `test("in a string", () => {})`;\ntest("it\'s \\"real\\"", () => {});\n',
                   "Tests/ATests.swift": "struct ATests {\n // @Test func commented() {}\n @Test func real() {}\n}",
                   "tests/test_broken.py": "def test_line(:"})
    assert index.match("tests/test_a.py::test_real") == "named"
    assert index.match("tests/test_a.py::test_quoted") == index.match("tests/test_a.py::test_inner") == "missing"
    assert index.match("web/tests/a.spec.ts") == "named"
    assert index.declared("web/tests/a.spec.ts")[0] == {'it\'s \\"real\\"': 1}
    assert index.match("Tests/ATests.swift::real") == "named"
    assert index.match("Tests/ATests.swift::commented") == "missing"
    assert index.match("tests/test_broken.py::test_line") == "unknown"


def test_objective_c_tests_are_found():
    chamfer = """#import <XCTest/XCTest.h>
static NSString *kText = @"/* no comment";
@interface ChamferTests : XCTestCase
- (void)testOnlyDeclared;
@end
@implementation ChamferHelper
- (void)make { }
@end
@implementation ChamferTests
- (void)setUp { [super setUp]; }
- (void)testCutsACorner
{
}
- (void)testKeepsTheWidth { [self cut]; }
// - (void)testInALine { }
/*
- (void)testInABlock { }
*/
- (void)testTakesAValue:(int)value { }
static const char *continued = "first \\
- (void)testInAContinuedString { }
";
static const char *code = R"(
- (void)testInAString { }
)";
@end
"""
    index = Index({"tests/claude/ChamferTests.mm": chamfer, "tests/claude/ChamferTests+Round.inc.mm":
                   "@implementation ChamferTests (Round)\n- (void)testRoundsACorner {\n}\n@end\n",
                   "tests/PlainTests.m": "@implementation PlainTests\n-(void) testPlain {}\n@end"})
    for name in ("ChamferTests", "AppTests/ChamferTests", "tests/claude/ChamferTests.mm", "claude/ChamferTests.mm", "PlainTests/testPlain",
                 "AppTests/ChamferTests/testCutsACorner", "ChamferTests/testKeepsTheWidth", "ChamferTests/testRoundsACorner",
                 "tests/claude/ChamferTests.mm::testCutsACorner", "tests/PlainTests.m"):
        assert index.match(name) == "named", name
    for name in ("testOnlyDeclared", "testInALine", "testInABlock", "testTakesAValue", "testInAString", "testInAContinuedString", "testGone"):
        assert index.match("ChamferTests/" + name) == "missing", name
    assert named_tests("## Tests\nRun `tests/ChamferTests.mm` and tests/PlainTests.m, as tests/notes.md says.") == [
        "tests/ChamferTests.mm", "tests/PlainTests.m"]


def test_a_file_included_into_a_class_belongs_to_it():
    index = Index({"tests/ShapeTests.mm": '@implementation ShapeTests\n- (void)testDraws {\n}\n#include "ShapeTests+Cut.inc.mm"\n@end',
                   "test-support/ShapeTests/ShapeTests+Cut.inc.mm": "- (void)testCuts\n{\n}\n",
                   "test-support/Loose.inc.mm": "- (void)testLoose\n{\n}\n"})
    assert index.match("ShapeTests") == index.match("AppTests/ShapeTests/testCuts") == index.match("ShapeTests/testDraws") == "named"
    assert index.match("ShapeTests/testLoose") == "missing"
    # A class passes only when the tests in its included files passed too.
    assert {name for _, name in machine_state("## Tests\n`ShapeTests`", index)[1][0]["classMethods"]} == {
        "ShapeTests::testDraws", "ShapeTests::testCuts"}
    only = Index({"tests/ShapeTests.mm": '@implementation ShapeTests\n#include "ShapeTests+Cut.inc.mm"\n@end',
                  "Sources/ShapeTests+Cut.inc.mm": "@protocol Cutter;\n@interface Knife\n- (void)testDeclared /* later */;\n@end\n- (void)testCuts {\n}\n"})
    assert is_test_file("Sources/ShapeTests+Cut.inc.mm") and not is_test_file("Sources/Shape+Cut.mm")
    assert only.match("ShapeTests") == only.match("ShapeTests/testCuts") == "named"
    assert only.match("ShapeTests/testDeclared") == "missing"


def test_a_bundle_of_tests_is_no_test():
    index = Index({"tests-ui/ToolTests.swift": "class ToolTests {\n    func testOpens() {}\n}"})
    bundle = "## Tests\nRun in `AppUITests`."
    assert machine_state(bundle, index)[0] == "test missing"  # nothing says yet that this is a bundle
    index.bundles = facts.test_bundles([bundle, None, "## Tests\n`AppUITests/ToolTests/testOpens`"])
    assert index.bundles == {"AppUITests"}
    assert machine_state(bundle, index) == ("not checked", [])
    assert [test["name"] for test in machine_state(bundle + " `ToolTests`, `GoneTests`", index)[1]] == ["ToolTests", "GoneTests"]


def test_a_hostile_test_file_is_read_in_line_with_its_length():
    started = time.perf_counter()
    for text in ('test("' + "\\" * 200_000, "/*" * 200_000, 'test("' * 100_000, "`" * 200_001, "test(" + " " * 200_000,
                 "test " * 100_000, '"\\' * 100_000):
        Index({"web/tests/a.spec.ts": text}).match("web/tests/a.spec.ts::draws")
    for text in ("/*" * 200_000, '"\\' * 100_000, 'R"(' * 100_000, "- (void)test" * 50_000, "\n" * 300_000, "-" + " " * 200_000,
                 "@implementation " * 50_000, "@implementation A\n" * 20_000, "R" * 200_000):
        Index({"tests/ATests.mm": text}).match("tests/ATests.mm::testDraws")
    assert time.perf_counter() - started < 5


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
    method = " {\n    @Test func %s() {}\n}"
    spread = Index({"PadTests/Wet.swift": "struct WetTests" + method % "dries", "PadTests/Wet+Salt.swift": "extension WetTests" + method % "salts",
                    "macTests/Dry.swift": "struct DryTests" + method % "dusts", "PadTests/Dry.swift": "struct DryTests" + method % "dusts"})
    assert spread.match("PadTests/WetTests") == "named"  # one class in two files of a folder
    assert spread.match("DryTests") == spread.match("DryTests/dusts") == "unknown"  # two classes with one name
    assert spread.match("WetTests/salts") == "named" and spread.match("WetTests/dusts") == "missing"


def test_planned_names_are_not_tests():
    text = "## Named tests\n- (planned) `tests/test_draw.py::test_line`\n- `tests/test_draw.py::test_save`"
    assert named_tests(text) == ["tests/test_draw.py::test_save"]
    assert named_tests("## Tests\n- (planned) `tests/test_draw.py`") == []
    assert named_tests("## Tests\n- `tests/test_draw.py` (already planned last week)") == ["tests/test_draw.py"]
    assert named_tests("## Tests\nXCTest and the UnitTests run `BrushTests`, latest first.") == ["BrushTests"]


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
    def reasons(machine="not run", owner="held", rows=(), merges=(), dates=None):
        return blind_spots(machine, owner, rows, merges, VERDICT_AT, dates or {}, TODAY)
    assert reasons(machine="not checked") == [REASONS[0]]
    assert reasons(machine="unknown") == []
    assert reasons(machine="test missing") == [REASONS[1]]
    assert reasons(owner="nothing to judge", merges=[visible]) == [REASONS[2]]
    assert reasons(owner="nothing to judge", merges=[infra]) == []
    assert reasons(owner="nothing to judge", merges=[Merge(1, OLD, True)]) == []
    assert reasons(owner="held", rows=[row()], merges=[visible]) == []
    assert reasons(owner="out of date", merges=[visible]) == [REASONS[3]]
    assert reasons(owner="failed", merges=[visible]) == [REASONS[3]]
    assert reasons(owner="failed", merges=[Merge(1, OLD, True)]) == []
    assert reasons(owner="skipped", merges=[visible]) == []  # a skip is no check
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
    assert [group["also"] for group in props["blindGroups"]] == [0, 0, 1, 0, 0]  # never "none found"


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
    assert testing._ready_history(tmp_path) == {"rows": {"row": "2026-12-20"}, "unknownSince": [], "recorded": []}
    outside = tmp_path.parent / "outside-ready.json"
    outside.write_text(path.read_text())
    path.unlink()
    path.symlink_to(outside)
    assert testing._ready_history(tmp_path) is None
    path.unlink()
    os.mkfifo(path)
    assert testing._ready_history(tmp_path) is None  # and does not wait for a writer
    (tmp_path / "huge.md").write_text("x" * (testing.MAX_TEXT_BYTES + 1))
    assert testing._read_text(tmp_path, "huge.md") is None


def test_a_record_that_is_gone_says_unknown_and_not_held():
    item = Item(id="story:draw", title="Draw")
    now = [{**row(), "ownerChecked": False}]
    seen = recorded_rows({"story:a": [row("pass")]}, set())
    assert seen == {now[0]["key"]} and recorded_rows({"story:a": now}, seen) == seen
    assert recorded_rows({"story:a": now}, set()) == set()
    def facts(recorded):
        return story_facts(item, "## Tests", Index({}), now, [], OLD, True, True, {}, TODAY, recorded=recorded)
    assert (facts(())["owner"], facts(())["checked"]) == ("held", False)
    assert (facts(seen)["owner"], facts(seen)["checked"]) == ("unknown", None)


def test_a_late_start_of_the_merge_record_is_said(tmp_path, monkeypatch):
    config = copy.deepcopy(DEFAULTS)
    config["reviews"]["enabled"] = True
    item = Item(id="story:draw", title="Draw", status="shipped", source={"path": "draw.md"})
    (tmp_path / "draw.md").write_text("## Tests")
    plan = {"id": "plan", "fingerprint": "f", "rows": [{"id": "row", "source": {"itemId": item.id},
            "latest": row("fail")["latest"], "ownerChecked": True}]}
    monkeypatch.setattr(testing, "review_testing_state", lambda *_: {"plans": [plan], "warnings": []})
    for first, known in ((OLD, True), (CHANGE, False)):
        monkeypatch.setattr(testing, "_merges", lambda *_, at=first: ([Merge(2, at, True)], "main", []))
        props, _ = testing.collect(Graph(items=[item]), Config(data=config), tmp_path, today=TODAY)
        assert props["mergeHistoryKnown"] is known
        assert (REASONS[3] in props["stories"][item.id]["uncertainReasons"]) is not known
        assert props["blindGroups"][3]["unknown"] is not known


def test_plans_that_are_gone_are_no_empty_record(tmp_path):
    config = copy.deepcopy(DEFAULTS)
    config["reviews"]["enabled"] = True
    cfg = Config(data=config)
    assert review_testing_state(cfg, tmp_path) == {"plans": [], "warnings": []}
    runs = tmp_path / config["reviews"]["runs_dir"] / "plan"
    runs.mkdir(parents=True)
    (runs / "f.json").write_text("{}")
    assert review_testing_state(cfg, tmp_path)["warnings"]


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
    assert props["areas"][0]["machines"] == {"not run": 1}
    assert props["areas"][0]["you"] == {}
    assert testing._test_index(repo).match("tests/test_untracked.py::test_line") == "named"  # written, not yet added
    (repo / "tests/test_draw.py").unlink()
    assert testing._test_index(repo).match("tests/test_draw.py::test_line") == "missing"
    hidden = story_facts(item, "> Visible: no\n## Tests\n", Index({}), [row("pass")], [], OLD, True, True, {}, TODAY)
    assert hidden["owner"] is None and hidden["reasons"] == [REASONS[0]]


def test_a_name_is_found_wherever_a_text_holds_it():
    texts = {"b/LineTests.swift": "class LineTests { func testLine_größer() {} }", "a/Other.swift": "// testLine_x and LineTestsHelper",
             "c/unread.swift": None, "d/empty.swift": "", "e/line.py": "def test_line(): pass"}
    index = Index(texts)
    for word in ("LineTests", "testLine", "Line", "größer", "line", "missing", "Tests Helper"):
        assert index.holders(word) == [path for path, text in texts.items() if text is None or word in text], word
