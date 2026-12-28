"""A project that takes no owner questions, such as a strings-only side folder.

Story: product-spec/stories/interface-copy-many-catalogs.md
"""
import json
import subprocess
from types import SimpleNamespace

import pytest

from vizzer import ask, hub_questions, hub_registry

from test_hub_questions import make_project, question


def _strings_project(root):
    project = make_project(root, [])
    config = root / "vizzer/vizzer.toml"
    config.write_text(config.read_text() + "\n[questions]\nenabled = false\n")
    (root / "vizzer/active-work.json").unlink()
    return hub_registry.Project("strings", "Strings", root)


def _args(**changes):
    return SimpleNamespace(**{"example": False, "check": False, "file": None, "project": None, **changes})


def test_it_lists_nothing_even_beside_a_checkout_full_of_questions(tmp_path):
    main = make_project(tmp_path / "main", [question("question:open")])
    strings = _strings_project(tmp_path / "strings")
    reader = hub_questions.QuestionReader(worktrees=lambda _root: [main.root, strings.root])

    scan = reader.read(strings)
    assert (scan.questions, scan.error, scan.readable) == ([], "", True)
    listed = reader.read(main)
    assert [q["id"] for q in listed.questions] == ["question:open"]
    assert listed.error == ""


def test_ask_refuses_it_by_name_and_by_path_but_never_blocks_the_main_project(tmp_path, monkeypatch, capsys):
    main = make_project(tmp_path / "main", [])
    strings = _strings_project(tmp_path / "strings")
    monkeypatch.setattr(hub_questions.QuestionReader, "worktrees",
                        lambda _self, _root: [main.root, strings.root])
    monkeypatch.setattr(hub_registry, "load", lambda: [strings, main])
    candidate = tmp_path / "question.json"
    candidate.write_text(json.dumps(question("question:new")))

    for named in ("Strings", str(strings.root)):
        assert ask.run(_args(project=named, file=str(candidate))) == 2
        assert "takes no questions" in capsys.readouterr().out
    # The strings folder is registered first and lists the main folder as a sibling.
    assert ask.run(_args(project=str(main.root), file=str(candidate))) == 0
    filed = json.loads((main.root / "vizzer/active-work.json").read_text())
    assert [q["id"] for q in filed["questions"]] == ["question:new"]


def test_the_setting_must_be_true_or_false(tmp_path):
    from vizzer.config import Config, ConfigError

    project = make_project(tmp_path / "main", [])
    config = project.root / "vizzer/vizzer.toml"
    config.write_text(config.read_text() + '\n[questions]\nenabled = "no"\n')
    with pytest.raises(ConfigError, match="questions.enabled"):
        Config.load(project.root)


def test_a_strings_folder_inside_another_projects_repository_is_still_refused(tmp_path, monkeypatch, capsys):
    main = make_project(tmp_path / "main", [])
    subprocess.run(["git", "-C", str(main.root), "init", "-q"], check=True)
    strings = _strings_project(main.root / "strings")
    monkeypatch.setattr(hub_registry, "load", lambda: [main, strings])
    candidate = tmp_path / "question.json"
    candidate.write_text(json.dumps(question("question:new")))

    assert ask.run(_args(project=str(strings.root), file=str(candidate))) == 2
    assert "takes no questions" in capsys.readouterr().out
    assert json.loads((main.root / "vizzer/active-work.json").read_text())["questions"] == []
