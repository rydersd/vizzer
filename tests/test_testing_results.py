"""Machine state, merge ancestry, blind spots and refresh inputs."""
from datetime import datetime, timedelta, timezone
import copy
import hashlib
import json

from conftest import run_git
from test_testing_page import TODAY, OLD, CHANGE, row
from vizzer.config import Config, DEFAULTS
from vizzer.hub_watch import source_signature
from vizzer.model import Graph, Item
from vizzer.render import testing
from vizzer.test_results import RECORD
from vizzer.testing_facts import FAIL_REASON, NO_RUN_REASON, REASONS, ResultIndex, TestIndex as Index, area_totals, story_facts
from vizzer.velocity import Merge

FILE = "tests/test_draw.py"
COMMIT = "a" * 40
BLOB = "b" * 40
ITEM = Item(id="story:draw", title="Draw", status="shipped", source={"path": "draw.md"})
TEXT = f"## Tests\n`{FILE}::test_line`"
INDEX = Index({FILE: "def test_line(): pass\ndef test_save(): pass"})
MERGE = Merge(7, CHANGE, True, stories=(ITEM.id,))


def result(name="test_line", outcome="passed", target="mac", commit=COMMIT, blob=BLOB):
    return {"file": FILE, "name": name, "target": target, "result": outcome,
            "commit": commit, "blob": blob, "at": OLD.isoformat(), "seconds": 1.2}


def facts(entries=(), text=TEXT, index=INDEX, merges=(MERGE,), covered=None, blobs=None, rows=()):
    return story_facts(ITEM, text, index, list(rows), list(merges), OLD, True, True, {}, TODAY,
                       results=ResultIndex(entries), covered={COMMIT: {7}} if covered is None else covered,
                       blobs={FILE: BLOB} if blobs is None else blobs)


def test_each_machine_state_and_its_near_miss():
    assert facts([result()], "## Tests")["machine"] == "not checked"
    assert facts([result()], index=Index({}))["machine"] == "test missing"
    assert facts([result(outcome="failed")])["machine"] == "failed"
    assert facts([result("test_save")])["machine"] == "not run"
    assert facts([result(outcome="skipped")])["machine"] == "not run"
    assert facts([result()], covered={COMMIT: set()})["machine"] == "out of date"
    assert facts([result()], blobs={FILE: "c" * 40})["machine"] == "out of date"
    assert facts([result()], covered={COMMIT: {7}}, blobs={FILE: BLOB})["machine"] == "passed"
    assert facts([result()], covered={COMMIT: "no commit"})["machine"] == "unknown"
    assert facts([result()], blobs={})["machine"] == "unknown"
    assert facts([result()], index=Index({FILE: None}))["machine"] == "unknown"
    # An unnamed failure cannot turn a named passing test red.
    assert facts([result(), result("test_save", "failed")])["machine"] == "passed"
    assert facts([result(), result("test_save", "failed")], f"## Tests\n`{FILE}`")["machine"] == "failed"
    assert facts([result("test_save", "failed")], text=TEXT)["machine"] == "not run"
    cls = Index({FILE: "class TestDraw:\n    def test_line(self): pass\n    def test_save(self): pass"})
    assert facts([result("TestDraw::test_line")], f"## Tests\n`{FILE}::TestDraw`", cls)["machine"] == "not run"
    assert facts([result("TestDraw::test_line"), result("TestDraw::test_save")],
                 f"## Tests\n`{FILE}::TestDraw`", cls)["machine"] == "passed"
    swift_path = "Tests/DrawTests.swift"
    swift = Index({swift_path: "struct DrawTests {\n    @Test func draws() {}\n}"})
    swift_result = {**result("DrawTests::draws"), "file": swift_path}
    assert facts([swift_result], "## Tests\n`DrawTests`", swift, blobs={swift_path: BLOB})["machine"] == "passed"
    assert facts([swift_result], "## Tests\n`DrawTests/drawsMore`", swift)["machine"] == "test missing"
    objective_path = "Tests/CutTests.mm"
    objective = Index({objective_path: "@implementation CutTests\n- (void)testCuts {\n}\n@end"})
    objective_result = {**result("CutTests::testCuts"), "file": objective_path}
    assert facts([objective_result], "## Tests\n`CutTests`", objective, blobs={objective_path: BLOB})["machine"] == "passed"


def test_an_unknown_commit_casts_no_doubt_on_the_test_itself():
    away = facts([result()], covered={COMMIT: "tested commit unavailable"})
    assert away["machine"] == "unknown" and REASONS[1] not in away["uncertainReasons"]
    assert REASONS[1] in facts([result()], index=Index({FILE: None}))["uncertainReasons"]


def commit(root, subject):
    run_git(root, "add", "-A")
    run_git(root, "commit", "--allow-empty", "-m", subject,
            env={"GIT_AUTHOR_DATE": "2026-12-10T12:00:00Z", "GIT_COMMITTER_DATE": "2026-12-10T12:00:00Z"})
    return run_git(root, "rev-parse", "HEAD").stdout.strip()


def test_a_check_just_before_the_merge_stays_current(tmp_path):
    root = tmp_path
    run_git(root, "init", "-b", "main")
    (root / "base").write_text("base")
    commit(root, "base")
    run_git(root, "checkout", "-b", "feature")
    (root / "feature").write_text("feature")
    tested = commit(root, "feature")
    run_git(root, "checkout", "main")
    (root / "unrelated").write_text("unrelated")
    commit(root, "unrelated (#6)")
    run_git(root, "merge", "--no-ff", "feature", "-m", "Merge pull request #7")
    records = [result(commit=tested)]
    coverage = testing._covered_merges(root, records, [MERGE, Merge(6, OLD, False)], "main", OLD)
    assert coverage[tested] == {7}
    assert facts(records, covered=coverage)["machine"] == "passed"
    assert facts(records, merges=(Merge(6, CHANGE, True),), covered=coverage)["machine"] == "out of date"
    # A squash with the same tree is also current, even without branch ancestry.
    run_git(root, "checkout", "-b", "squash", tested + "^")
    (root / "feature").write_text("feature")
    commit(root, "feature (#8)")
    coverage = testing._covered_merges(root, records, [Merge(8, CHANGE, True)], "squash", OLD)
    assert coverage[tested] == {8}
    (root / "feature").write_text("different")
    commit(root, "change (#9)")
    coverage = testing._covered_merges(root, records, [Merge(8, CHANGE, True), Merge(9, CHANGE, True)], "squash", OLD)
    assert coverage[tested] == {8}


def test_targets_are_never_mixed():
    entries = [result(), result(outcome="failed", target="linux"), result("test_save", target="linux")]
    story = facts(entries)
    assert story["machine"] == "failed"
    assert {key: value["state"] for key, value in story["machineTargets"].items()} == {"mac": "passed", "linux": "failed"}
    assert story["tests"][0]["results"] == entries[:2]
    partial = facts([result(), result("test_save", target="linux")], f"## Tests\n`{FILE}`")
    assert partial["machine"] == "not run"
    assert {value["state"] for value in partial["machineTargets"].values()} == {"not run"}
    assert set(facts([result()])["machineTargets"]) == {"mac"}
    totals = area_totals([story, partial, facts([result()])], ["mac", "linux"])
    assert totals["machineTargets"] == {"mac": {"passed": 2, "not run": 1},
                                       "linux": {"failed": 1, "not run": 2}}


def test_what_git_cannot_tell_is_unknown(tmp_path, monkeypatch):
    run_git(tmp_path, "init", "-b", "main")
    tested = commit(tmp_path, "initial")
    entries = [result(commit=tested), result("test_save", commit=COMMIT)]
    coverage = testing._covered_merges(tmp_path, entries, [MERGE], "main", OLD)
    assert isinstance(coverage[COMMIT], str)
    assert facts([result(commit=COMMIT)], covered=coverage)["machine"] == "unknown"
    assert coverage[tested] == {7}
    future = datetime(2099, 1, 1, tzinfo=timezone.utc)
    short = testing._covered_merges(tmp_path, entries, [MERGE], "main", future)
    story = facts([result(commit=tested)], covered=short)
    assert story["machine"] == "unknown" and "does not reach" in story["machineTargets"]["mac"]["detail"]
    assert facts(entries[:1], covered=coverage)["machine"] == "passed"
    # Hash raw CRLF bytes, even though the index decodes them into text.
    path = tmp_path / FILE
    path.parent.mkdir()
    raw = b"def test_line(): pass\r\n"
    path.write_bytes(raw)
    blobs = {}
    testing._test_index(tmp_path, blobs)
    assert blobs[FILE] == hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    recent = [{**result(commit=f"{number:040x}"), "at": (OLD + timedelta(seconds=number)).isoformat()}
              for number in range(51)]
    selected = []

    def metadata(root, commits, deadline):
        selected.extend(commits)
        return {}

    monkeypatch.setattr(testing, "_commit_metadata", metadata)
    bounded = testing._covered_merges(tmp_path, recent, [MERGE], "main", OLD)
    assert selected == [entry["commit"] for entry in reversed(recent[1:])]
    assert "limit" in bounded[recent[0]["commit"]]
    assert bounded[recent[1]["commit"]] == "tested commit unavailable"


def test_a_fail_and_a_missing_run_are_blind_spots():
    text = TEXT + f"\n`{FILE}::test_save`"
    story = facts([result(outcome="failed")], text=text, merges=())
    assert story["reasons"] == [FAIL_REASON, NO_RUN_REASON]
    assert FAIL_REASON not in facts([result(), result("test_save", "failed")], merges=())["reasons"]
    assert NO_RUN_REASON not in facts([result(outcome="skipped")], merges=())["reasons"]
    assert FAIL_REASON in facts([result()], rows=[row("fail")], merges=())["reasons"]
    noted = row("fail")
    noted["latest"]["owner"]["note"] = "Reproduced and filed."
    assert FAIL_REASON not in facts([result()], rows=[noted], merges=())["reasons"]
    assert FAIL_REASON not in facts([result()], rows=[row("fail")], merges=(MERGE,))["reasons"]
    stale = facts([result()], covered={COMMIT: set()}, rows=[row("pass")])
    assert REASONS[3] in stale["reasons"]


def test_before_the_first_results_one_line_says_so(tmp_path, monkeypatch):
    (tmp_path / "draw.md").write_text(TEXT)
    monkeypatch.setattr(testing, "_test_index", lambda *_: INDEX)
    monkeypatch.setattr(testing, "_merges", lambda *_: ([], None, []))
    cfg = Config(data=copy.deepcopy(DEFAULTS))
    graph = Graph(items=[ITEM])
    empty, _ = testing.collect(graph, cfg, tmp_path)
    assert empty["resultStatus"] == "empty"
    assert not {FAIL_REASON, NO_RUN_REASON} & {group["reason"] for group in empty["blindGroups"]}
    assert NO_RUN_REASON not in empty["stories"][ITEM.id]["reasons"]
    path = tmp_path / RECORD
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps({"schema": 1, "results": [result("test_save")]}))
    recorded, _ = testing.collect(graph, cfg, tmp_path)
    assert recorded["resultStatus"] == "recorded"
    assert next(group for group in recorded["blindGroups"] if group["reason"] == NO_RUN_REASON)["stories"] == [ITEM.id]
    path.write_text("damaged")
    damaged, _ = testing.collect(graph, cfg, tmp_path)
    assert damaged["resultStatus"] == "unknown" and damaged["stories"][ITEM.id]["machine"] == "unknown"


def test_a_new_record_starts_a_refresh(tmp_path, make_repo):
    root = make_repo(tmp_path, "mixed_proj")
    before = source_signature(root)
    path = root / RECORD
    path.parent.mkdir(parents=True, exist_ok=True)
    (path.parent / "unrelated.json").write_text("{}")
    assert source_signature(root) == before
    path.write_text(json.dumps({"schema": 1, "results": [result()]}))
    after = source_signature(root)
    assert after != before
    path.write_text(json.dumps({"schema": 1, "results": [result(), result("test_save")]}))
    assert source_signature(root) != after
