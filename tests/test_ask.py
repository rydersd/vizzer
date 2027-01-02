"""`vizzer ask` validates one question and files it in the registered main tree."""
import json
import os
import subprocess

from vizzer.cli import main


def run_git(root, *args):
    return subprocess.run(
        ["git", "-C", str(root), "-c", "user.name=Fixture",
         "-c", "user.email=fixture@example.invalid", *args],
        check=True, capture_output=True, text=True,
    )


def candidate(story="story:known"):
    return {
        "id": "question:new-choice",
        "storyId": story,
        "owner": "Ryder",
        "prompt": "Which complete path should the agent take?",
        "options": [
            {"id": "small", "label": "Small", "tradeoff": "Less change, less reach."},
            {"id": "whole", "label": "Whole", "tradeoff": "More reach, more work."},
        ],
        "recommendation": {"optionId": "small", "rationale": "It is reversible."},
        "default": "Take the small path while waiting.",
        "falsifier": "The small path cannot reach the acceptance criteria.",
        "evidence": ["product-spec/stories/known.md"],
    }


def test_ask_refuses_what_would_hide_a_question_and_files_the_rest(
        tmp_path, monkeypatch, capsys):
    root = tmp_path / "main"
    (root / "vizzer").mkdir(parents=True)
    (root / "vizzer/vizzer.toml").write_text(
        '[project]\nname = "Main"\n\n[activity]\npath = "vizzer/active-work.json"\n')
    existing = candidate()
    existing["id"] = "question:existing"
    source = ('{\n  "schema": 1,\n  "work": [],\n  "keepSpacing" : true,\n'
              '  "questions": [\n    ' + json.dumps(existing, ensure_ascii=False) + '\n  ]\n}\n')
    activity = root / "vizzer/active-work.json"
    activity.write_text(source)
    (root / "vizzer/vizzer-graph.json").write_text(json.dumps({
        "items": [{"id": "story:known", "status": "building"}],
    }))
    run_git(root, "init", "-b", "main")
    run_git(root, "add", "-A")
    run_git(root, "commit", "-m", "fixture")
    side = tmp_path / "side"
    run_git(root, "worktree", "add", "-b", "side", str(side))

    assert main(["hub", "add", str(root)]) == 0
    bad_file = tmp_path / "bad.json"
    bad_file.write_text(json.dumps(candidate("story:missing")))
    before = activity.read_bytes()
    monkeypatch.chdir(side)
    assert main(["ask", str(bad_file)]) == 2
    assert "storyId" in capsys.readouterr().out
    assert activity.read_bytes() == before

    good_file = tmp_path / "good.json"
    good_file.write_text(json.dumps(candidate(), indent=2))
    assert main(["ask", str(good_file)]) == 0
    assert "http://127.0.0.1:8470/" in capsys.readouterr().out
    written = activity.read_text()
    assert '"keepSpacing" : true' in written
    document = json.loads(written)
    assert [entry["id"] for entry in document["questions"]] == [
        "question:existing", "question:new-choice",
    ]
    assert (side / "vizzer/active-work.json").read_text() == source

    flat = '{"schema":1,"work":[],"questions":[]}'
    activity.write_text(flat)
    good_file.write_text(json.dumps({**candidate(), "id": "question:flat"}))
    assert main(["ask", str(good_file)]) == 0
    assert "\n" not in activity.read_text(), "a one-line file was reformatted"
    os.mkfifo(tmp_path / "pipe.json")
    assert main(["ask", str(tmp_path / "pipe.json")]) == 2


def test_check_lists_every_hidden_question_and_the_example_can_be_filed(tmp_path, capsys):
    def project(name, *questions):
        root = tmp_path / name
        (root / "vizzer").mkdir(parents=True)
        (root / "vizzer/vizzer.toml").write_text(
            f'[project]\nname = "{name}"\n\n[activity]\npath = "vizzer/active-work.json"\n')
        (root / "vizzer/active-work.json").write_text(
            json.dumps({"schema": 1, "work": [], "questions": list(questions)}))
        (root / "vizzer/vizzer-graph.json").write_text(json.dumps({
            "items": [{"id": "story:known-story", "status": "building"}]}))
        assert main(["hub", "add", str(root)]) == 0
        return root

    clean = project("Clean")
    lost = project("Lost", candidate("story:missing"), {**candidate("story:known-story"), "id": "question:seen"})
    capsys.readouterr()

    assert main(["ask", "--example"]) == 0
    example = capsys.readouterr().out
    good_file = tmp_path / "example.json"
    good_file.write_text(example)
    assert main(["ask", "--project", "Clean", str(good_file)]) == 0
    filed = json.loads((clean / "vizzer/active-work.json").read_text())["questions"]
    assert filed == [json.loads(example)]
    assert main(["ask", "--project", "Clean", str(good_file)]) == 2, "an id is used once"
    assert main(["ask", "--project", "Nobody", str(good_file)]) == 2
    capsys.readouterr()

    assert main(["ask", "--check"]) == 1
    hidden = capsys.readouterr().out.splitlines()
    assert len(hidden) == 1, hidden
    assert hidden[0].startswith("Lost: question:new-choice: ") and "story:missing" in hidden[0]
    (lost / "vizzer/active-work.json").write_text('{"schema":1,"work":[],"questions":[]}')
    assert main(["ask", "--check"]) == 0
    assert capsys.readouterr().out == ""
