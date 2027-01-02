"""Import real runner formats, preserving only source-bound test outcomes."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import threading

import pytest

from conftest import run_git
from vizzer import hub_registry, test_results as results
from vizzer.cli import main


def repository(tmp_path):
    root = tmp_path / "project"
    root.mkdir()
    run_git(root, "init", "-b", "main")
    for relative, text in {
        "tests/test_draw.py": "def test_line(): pass\nclass TestDraw:\n    def test_save(self): pass\n",
        "web/tests/draw.test.ts": 'test("draws", () => {});',
        "web/tests/save.spec.ts": 'test("saves", () => {});',
        "Tests/Brush.swift": "struct BrushTests {\n    @Test func paints() {}\n    @Test func skips() {}\n}",
        "tests/Cut.mm": "@implementation CutTests\n- (void)testCuts {\n}\n@end",
        "tests/CutTests.py": "VALUE = 1\n",
        "tests/BrushTests.m": "@implementation BrushTests\n- (void)paints {\n}\n- (void)testFills {\n}\n@end",
        "tests/Fill.swift": "class BrushTests {\n    func testFills() {}\n}",
        "other/tests/draw.test.ts": 'test("duplicate", () => {});',
    }.items():
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    run_git(root, "add", ".")
    run_git(root, "commit", "-m", "tests")
    return root, run_git(root, "rev-parse", "HEAD").stdout.strip()


def junit(tmp_path, name="run.xml", cases="", stamp="2026-12-31T12:00:00-08:00", suite="pytest", runner=""):
    path = tmp_path / name
    path.write_text(f'<testsuites name="{runner}"><testsuite name="{suite}" timestamp="{stamp}">{cases}</testsuite></testsuites>',
                    encoding="utf-8")
    return path


def case(name="test_line", result="", classname="tests.test_draw", seconds="0.25"):
    return f'<testcase classname="{classname}" name="{name}" time="{seconds}">{result}</testcase>'


def by_name(root):
    return {(entry["name"], entry["target"]): entry for entry in results.read_record(root)}


def test_real_files_of_each_runner_are_read(tmp_path):
    root, commit = repository(tmp_path)
    # Changes in the working copy are immaterial to resolution at the tested commit.
    (root / "Tests/Brush.swift").unlink()
    (root / "tests/test_draw.py").unlink()
    py = junit(tmp_path, "pytest.xml", case("test_line[1]") + case("test_save", classname="tests.test_draw.TestDraw")
               + case(classname="tests.test_missing"))
    vi = junit(tmp_path, "vitest.xml", case("suite > draws", classname="tests/draw.test.ts"), runner="vitest tests")
    pw = junit(tmp_path, "playwright.xml", case("group › saves", classname="save.spec.ts")
               + case("ambiguous", classname="draw.test.ts"), suite="save.spec.ts")
    apple = tmp_path / "apple.json"
    apple.write_text(json.dumps({"testNodes": [{"nodeType": "Unit test bundle", "name": "UnitTests", "children": [
        {"nodeType": "Test Case", "name": "paints", "nodeIdentifier": "BrushTests/paints()",
         "result": "Expected Failure", "durationInSeconds": 1.5},
        {"nodeType": "Test Case", "name": "skips", "nodeIdentifier": "BrushTests/skips()",
         "result": "unknown"},
        {"nodeType": "Test Case", "name": "testCuts", "nodeIdentifier": "CutTests/testCuts", "result": "Passed"},
        {"nodeType": "Test Case", "name": "testFills()", "nodeIdentifier": "BrushTests/testFills()", "result": "Passed"},
        {"nodeType": "Test Case", "name": "testFills", "nodeIdentifier": "BrushTests/testFills", "result": "Failed"},
        {"nodeType": "Test Case", "name": "testGone", "nodeIdentifier": "GoneTests/testGone", "result": "Passed"},
    ]}]}))
    counts, unmatched = results.add(root, [py, vi, pw, apple], commit[:10], "mac")
    assert counts == {"passed": 7, "failed": 1} and unmatched == 3
    entries = by_name(root)
    assert entries["test_line", "mac"]["file"] == "tests/test_draw.py"
    assert entries["TestDraw::test_save", "mac"]["at"].startswith("2026-12-31T20:00:00")
    assert entries["suite > draws", "mac"]["file"] == "web/tests/draw.test.ts"
    assert entries["group › saves", "mac"]["file"] == "web/tests/save.spec.ts"
    assert entries["BrushTests::paints", "mac"]["seconds"] == 1.5
    assert ("BrushTests::skips", "mac") not in entries
    assert entries["CutTests::testCuts", "mac"]["file"] == "tests/Cut.mm"
    assert {(entry["file"], entry["result"]) for entry in results.read_record(root) if entry["name"] == "BrushTests::testFills"} == {
        ("tests/Fill.swift", "passed"), ("tests/BrushTests.m", "failed")}
    assert {entry["commit"] for entry in entries.values()} == {commit}
    assert entries["test_line", "mac"]["blob"] == run_git(root, "rev-parse", f"{commit}:tests/test_draw.py").stdout.strip()


def test_cases_and_files_of_one_run_are_joined(tmp_path):
    root, commit = repository(tmp_path)
    one = junit(tmp_path, "one.xml", case("test_line[1]") + case("test_line[2]", "<skipped/>")
                + case("test_save[1]", "<failure>secret</failure>", "tests.test_draw.TestDraw")
                + case("test_save[2]", "", "tests.test_draw.TestDraw"))
    two = junit(tmp_path, "two.xml", case("test_save", classname="tests.test_draw.TestDraw"))
    results.add(root, [one, two], commit, "mac")
    entries = by_name(root)
    assert entries["test_line", "mac"]["result"] == "skipped"
    assert entries["TestDraw::test_save", "mac"]["result"] == "failed"
    assert entries["TestDraw::test_save", "mac"]["seconds"] == 0.5
    assert "secret" not in (root / results.RECORD).read_text()
    three = junit(tmp_path, "three.xml", case("test_line"))
    results.add(root, [one, three], commit, "linux")
    assert by_name(root)["test_line", "linux"]["result"] == "passed"
    # Cases add up; the same test in a second file ran beside the first.
    assert by_name(root)["test_line", "linux"]["seconds"] == 0.5
    apple = tmp_path / "devices.json"
    apple.write_text(json.dumps({"testNodes": [{"nodeType": "Test Case", "name": "paints",
        "nodeIdentifier": "BrushTests/paints()", "result": "Passed", "children": [
            {"nodeType": "Device", "name": "one", "children": [
                {"nodeType": "Repetition", "name": "1", "result": "Failed", "durationInSeconds": 0.5}]},
            {"nodeType": "Device", "name": "two", "result": "Passed", "duration": "1.5s"},
        ]}]}))
    results.add(root, [apple], commit, "mac")
    assert by_name(root)["BrushTests::paints", "mac"]["result"] == "failed"
    assert by_name(root)["BrushTests::paints", "mac"]["seconds"] == 2.0


def test_newest_result_stays_for_each_test_and_target(tmp_path):
    root, commit = repository(tmp_path)
    new = junit(tmp_path, "new.xml", case() + case("test_save", classname="tests.test_draw.TestDraw"))
    old = junit(tmp_path, "old.xml", case(result="<failure/>"), stamp="2026-12-31T19:59:59Z")
    results.add(root, [new], commit, "mac")
    before = (root / results.RECORD).read_bytes()
    counts, _ = results.add(root, [old], commit, "mac")
    assert not counts and (root / results.RECORD).read_bytes() == before
    results.add(root, [old], commit, "linux")
    assert by_name(root)["test_line", "linux"]["result"] == "failed"
    later = junit(tmp_path, "later.xml", case(result="<failure/>"), stamp="2027-01-01T00:00:00Z")
    results.add(root, [later], commit, "mac")
    assert by_name(root)["test_line", "mac"]["result"] == "failed"
    assert by_name(root)["TestDraw::test_save", "mac"]["result"] == "passed"


def test_a_renamed_test_leaves_the_record_and_a_partial_run_keeps_the_others(tmp_path):
    root, first = repository(tmp_path)
    full = junit(tmp_path, "full.xml", case() + case("test_save", classname="tests.test_draw.TestDraw"))
    results.add(root, [full], first, "mac")
    results.add(root, [full], first, "ipad")
    path = root / "tests/test_draw.py"
    path.write_text(path.read_text().replace("def test_line", "def test_curve"))
    run_git(root, "commit", "-am", "rename")
    later = junit(tmp_path, "later.xml", case("test_curve"), stamp="2026-12-31T13:00:00-08:00")
    results.add(root, [later], run_git(root, "rev-parse", "HEAD").stdout.strip(), "mac")
    # The old name is gone where the run was; the test that was only left out stays.
    assert set(by_name(root)) == {("test_curve", "mac"), ("TestDraw::test_save", "mac"),
                                  ("test_line", "ipad"), ("TestDraw::test_save", "ipad")}


def test_what_cannot_be_trusted_is_refused_and_changes_nothing(tmp_path, monkeypatch, capsys):
    root, commit = repository(tmp_path)
    good = junit(tmp_path, cases=case())
    assert main(["results", "add", str(good), "--commit", commit, "--target", "mac", "--root", str(root)]) == 0
    before = (root / results.RECORD).read_bytes()
    bad = tmp_path / "bad.xml"
    for document in ('<!DOCTYPE testsuite [<!ENTITY e "hi">]><testsuite>' + case() + '</testsuite>',
                     '<testsuite>' + '<a>' * 65 + case() + '</a>' * 65 + '</testsuite>',
                     '<testsuite/>', '<testsuite>'):
        # UTF-16 also reaches the parser's own declaration handler.
        bad.write_bytes(document.encode("utf-16"))
        assert main(["results", "add", str(good), str(bad), "--commit", commit, "--target", "mac", "--root", str(root)]) == 2
        assert (root / results.RECORD).read_bytes() == before
    assert "results:" in capsys.readouterr().out
    for files, sha, target in (([tmp_path / "absent.xml"], commit, "mac"),
                               ([good], "0" * 40, "mac"), ([good], commit, "../bad")):
        with pytest.raises((OSError, ValueError)):
            results.add(root, files, sha, target)
        assert (root / results.RECORD).read_bytes() == before
    with monkeypatch.context() as patch:
        patch.setattr(results, "MAX_BYTES", 50)
        with pytest.raises(ValueError, match="64 MB"):
            results.add(root, [good], commit, "mac")
    with monkeypatch.context() as patch:
        patch.setattr(results, "MAX_ENTRIES", 1)
        with pytest.raises(ValueError, match="50,000"):
            results.add(root, [good], commit, "linux")
    with monkeypatch.context() as patch:
        patch.setattr(results, "MAX_CASES", 1)
        two = junit(tmp_path, "too-many.xml", case() + case())
        with pytest.raises(ValueError, match="too many"):
            results.add(root, [two], commit, "mac")
    assert (root / results.RECORD).read_bytes() == before
    harmless = junit(tmp_path, "harmless.xml", case(result="<system-out>DOCTYPE ENTITY</system-out>"))
    assert results.add(root, [harmless], commit, "linux")[0] == {"passed": 1}


def test_a_worktree_records_where_the_hub_reads(tmp_path, monkeypatch):
    root, commit = repository(tmp_path)
    checkout = tmp_path / "worktree"
    run_git(root, "worktree", "add", "--detach", str(checkout), commit)
    project = hub_registry.Project("p", "Project", root)
    file = junit(tmp_path, cases=case())
    monkeypatch.setattr(hub_registry, "load", lambda: [])
    results.add(checkout, [file], commit, "unregistered")
    assert ("test_line", "unregistered") in by_name(root)
    monkeypatch.setattr(hub_registry, "load", lambda: [project])
    results.add(checkout, [file], commit, "mac")
    assert (root / results.RECORD).exists() and not (checkout / results.RECORD).exists()
    clone = tmp_path / "clone"
    run_git(root, "remote", "add", "origin", "https://github.com/example/project.git")
    run_git(root, "clone", str(root), str(clone))
    run_git(clone, "remote", "set-url", "origin", "git@github.com:example/project.git")
    results.add(clone, [file], commit, "linux")
    assert ("test_line", "linux") in by_name(root) and not (clone / results.RECORD).exists()
    monkeypatch.setattr(hub_registry, "load", lambda: [project, hub_registry.Project("q", "Other", checkout)])
    with pytest.raises(ValueError, match="several"):
        results.add(checkout, [file], commit, "other")
    results.add(checkout, [file], commit, "other", project="q")
    assert ("test_line", "other") in by_name(checkout)
    assert ("test_line", "other") not in by_name(root)


def test_two_runs_at_once_lose_nothing(tmp_path):
    root, commit = repository(tmp_path)
    one = junit(tmp_path, "one.xml", case())
    two = junit(tmp_path, "two.xml", case("test_save", classname="tests.test_draw.TestDraw"))
    results.add(root, [one], commit, "linux")
    barrier = threading.Barrier(2)

    def record(file):
        barrier.wait(timeout=5)
        return results.add(root, [file], commit, "mac")

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.submit(record, one), pool.submit(record, two)
        assert first.result(timeout=20)[0] == second.result(timeout=20)[0] == {"passed": 1}
    assert set(by_name(root)) == {("test_line", "mac"), ("TestDraw::test_save", "mac"), ("test_line", "linux")}
