import json
import os
from pathlib import Path
import threading
from types import SimpleNamespace

from vizzer import cli, hub_sizes, story_sizes
from vizzer.config import Config
from vizzer.hub_registry import Project
from vizzer.model import Graph, Item


def setup_project(tmp_path, monkeypatch, answer=None):
    root = tmp_path / "project"
    (root / "vizzer").mkdir(parents=True)
    (root / "story.md").write_text("A story to build.\n", encoding="utf-8")
    cfg = Config.load(root)
    item = Item(id="story:one", title="One", status="unknown", source={"path": "story.md"})
    graph = Graph(items=[item], vocab=cfg.vocab)
    (root / "vizzer" / "vizzer-graph.json").write_text(graph.dumps(), encoding="utf-8")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    codex = bin_dir / "codex"
    codex.write_text('''#!/usr/bin/env python3
import json, os, pathlib, sys
prompt = sys.stdin.read()
pathlib.Path(os.environ["SIZE_PROMPT"]).write_text(prompt)
response = json.loads(os.environ["SIZE_RESPONSE"])
pathlib.Path(sys.argv[sys.argv.index("-o") + 1]).write_text(json.dumps(response))
''', encoding="utf-8")
    codex.chmod(0o755)
    monkeypatch.setenv("PATH", str(bin_dir) + os.pathsep + os.environ.get("PATH", ""))
    monkeypatch.setenv("SIZE_PROMPT", str(tmp_path / "prompt"))
    monkeypatch.setenv("SIZE_RESPONSE", json.dumps({"stories": [answer or valid_answer()]}))
    monkeypatch.setattr(cli, "_refresh", lambda *args: 0)
    return root, cfg, graph, item


def valid_answer(**changes):
    value = {"id": "s0", "canTell": True, "effort": 2, "complexity": 2, "risk": 2,
             "reason": "One change", "open": []}
    value.update(changes)
    return value


def command(root, *, dry=False):
    return cli._size_command(SimpleNamespace(root=str(root), limit=None, dry_run=dry, json=False))


def test_a_written_size_wins_over_an_estimate(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    assert command(root) == 0
    item.appetite = "small to medium"
    story_sizes.apply_sizes(graph, cfg, root)
    entry = graph.sizes["items"][item.id]
    assert entry["source"] == "written" and entry["size"] == 3
    assert entry["effort"] is None and entry["reason"] == ""
    for raw, size in (("Small-to-medium", 3), ("XS", 1), ("extra large", 5), ("S / L", 4),
                      ("3", None), ("time-boxed", None), (None, None)):
        item.appetite = raw
        assert story_sizes.written(item) == size, raw


def test_a_story_is_read_again_only_when_its_text_changes(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    assert command(root) == 0
    data = story_sizes.load(cfg, root)
    assert story_sizes.pending(graph, cfg, root, data["items"]) == ([], [])
    (root / "story.md").write_text("Changed story\n", encoding="utf-8")
    story_sizes.apply_sizes(graph, cfg, root)
    assert graph.sizes["items"][item.id]["stale"] is True
    assert len(story_sizes.pending(graph, cfg, root, data["items"])[1]) == 1
    assert command(root) == 0
    assert story_sizes.pending(graph, cfg, root, story_sizes.load(cfg, root)["items"]) == ([], [])


def test_a_bad_answer_changes_nothing(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    assert command(root) == 0
    before = story_sizes.load(cfg, root)["items"][item.id]
    (root / "story.md").write_text("Different\n", encoding="utf-8")
    monkeypatch.setenv("SIZE_RESPONSE", json.dumps({"stories": [valid_answer(effort=True)]}))
    assert command(root) == 0
    assert story_sizes.load(cfg, root)["items"][item.id] == before


def test_cannot_tell_names_what_is_open_and_gives_no_number(tmp_path, monkeypatch):
    answer = valid_answer(canTell=False, effort=0, complexity=0, risk=0, open=["Which screen?"])
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch, answer)
    assert command(root) == 0
    story_sizes.apply_sizes(graph, cfg, root)
    entry = graph.sizes["items"][item.id]
    assert entry["state"] == "cannot-tell" and entry["size"] is None
    assert entry["open"] == ["Which screen?"]


def test_without_the_model_everything_else_works(tmp_path, monkeypatch, capsys):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    (tmp_path / "bin" / "codex").unlink()
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    assert command(root) == 1
    assert "Codex" in capsys.readouterr().out
    story_sizes.apply_sizes(graph, cfg, root)
    assert not graph.sizes
    assert command(root, dry=True) == 0


def test_a_risky_story_is_one_step_bigger_than_its_effort(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch, valid_answer(effort=2, risk=4))
    assert command(root) == 0
    story_sizes.apply_sizes(graph, cfg, root)
    entry = graph.sizes["items"][item.id]
    assert (entry["effort"], entry["risk"], entry["size"]) == (2, 4, 3)


def test_the_hub_stops_at_the_daily_number_and_skips_hidden_projects(tmp_path):
    projects = [Project("hidden", "Hidden", tmp_path, hidden=True),
                Project("first", "First", tmp_path), Project("second", "Second", tmp_path)]
    calls = []
    def runner(project, limit, stop):
        calls.append((project.id, limit))
        return 0, {"read": limit, "left": 100, "error": None}
    path = tmp_path / "usage.json"
    assert not hub_sizes.run_day(projects, path, threading.Event(), runner=runner,
                                 today="2026-12-31", limit=20)
    assert calls == [("first", 15), ("first", 5)]
    assert json.loads(path.read_text())["count"] == 20

    # A story that is always answered badly must not use up the day.
    calls.clear()
    def stuck(project, limit, stop):
        calls.append(project.id)
        return 0, {"read": 1, "skipped": 1, "left": 1, "error": None}
    assert not hub_sizes.run_day(projects, path, threading.Event(), runner=stuck,
                                 today="2027-01-01", limit=200)
    assert calls == ["first", "second"]

    path.write_text("damaged", encoding="utf-8")
    assert not hub_sizes.run_day(projects, path, threading.Event(), runner=runner, today="2027-01-02", limit=20)
    calls.clear()
    hub_sizes.run_day(projects, path, threading.Event(), runner=runner, today="2027-01-03", limit=20)
    assert calls == [("first", 15), ("first", 5)]
