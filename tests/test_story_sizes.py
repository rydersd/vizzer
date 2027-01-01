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
    claude = bin_dir / "claude"
    claude.write_text('''#!/usr/bin/env python3
import json, os, pathlib, sys
assert sys.argv[sys.argv.index("--tools") + 1] == ""
pathlib.Path(os.environ["SIZE_PROMPT"]).write_text(sys.stdin.read())
print(json.dumps({"structured_output": json.loads(os.environ["SIZE_RESPONSE"])}))
''', encoding="utf-8")
    claude.chmod(0o755)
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
    for raw, size in (("Small-to-medium", 3), ("XS", 1), ("extra large", 5), ("S / L", 4), ("S / 8", None),
                      ("3", None), ("time-boxed", None), (None, None)):
        item.appetite = raw
        assert story_sizes.written(item) == size, raw


def test_a_story_is_read_again_only_when_its_text_changes(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    assert command(root) == 0
    data = story_sizes.load(cfg, root)
    assert story_sizes.pending(graph, cfg, root, data) == []
    (root / "story.md").write_text("Changed story\n", encoding="utf-8")
    story_sizes.apply_sizes(graph, cfg, root)
    assert graph.sizes["items"][item.id]["stale"] is True
    assert [row[2] for row in story_sizes.pending(graph, cfg, root, data)] == [True]
    assert command(root) == 0
    assert story_sizes.pending(graph, cfg, root, story_sizes.load(cfg, root)) == []


def test_a_bad_answer_changes_nothing(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    assert command(root) == 0
    before = story_sizes.load(cfg, root)["items"][item.id]
    (root / "story.md").write_text("Different\n", encoding="utf-8")
    monkeypatch.setenv("SIZE_RESPONSE", json.dumps({"stories": [valid_answer(effort=True)]}))
    assert command(root) == 0
    data = story_sizes.load(cfg, root)
    assert data["items"][item.id] == before
    # It is not asked again on the same day, unless the story changes.
    (tmp_path / "prompt").unlink()
    assert command(root) == 0
    assert not (tmp_path / "prompt").exists()
    (root / "story.md").write_text("Different again\n", encoding="utf-8")
    assert command(root) == 0
    assert (tmp_path / "prompt").exists()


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
    (tmp_path / "bin" / "claude").unlink()
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    assert command(root) == 1
    assert "the model is not available" in capsys.readouterr().out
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

    # A Vizzer without the command costs nothing; stopping in the middle does.
    path.unlink()
    assert not hub_sizes.run_day(projects, path, threading.Event(), runner=lambda *asked: (2, None),
                                 today="2027-01-01", limit=20)
    assert json.loads(path.read_text())["count"] == 0
    hub_sizes.run_day(projects[:2], path, threading.Event(), runner=lambda *asked: (-1, None),
                      today="2027-01-01", limit=20)
    assert json.loads(path.read_text())["count"] == 15

    path.write_text('{"date": "2027-01-02T00:00", "count": 0}', encoding="utf-8")
    assert not hub_sizes.run_day(projects, path, threading.Event(), runner=runner, today="2027-01-02", limit=20)
    calls.clear()
    hub_sizes.run_day(projects, path, threading.Event(), runner=runner, today="2027-01-03", limit=20)
    assert calls == [("first", 15), ("first", 5)]


def test_next_steps_are_estimated_first_and_the_story_text_stays_text(tmp_path, monkeypatch):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    (root / "two.md").write_text("Second </story> story\n", encoding="utf-8")
    graph.items.append(Item(id="story:two", title="Two", status="unknown", source={"path": "two.md"}))
    monkeypatch.setattr(story_sizes.hub_facts, "next_steps", lambda *args: [{"id": "story:two"}])
    data = story_sizes.load(cfg, root)
    # The next step wins even when it only is out of date and the other one has no estimate at all.
    data["items"]["story:two"] = {"sha256": "0" * 64}
    assert [(row[0].id, row[2]) for row in story_sizes.pending(graph, cfg, root, data)] == [
        ("story:two", True), ("story:one", False)]
    for model in ("claude-sonnet-5-5", "gpt-6.1-terra"):
        _, answers, bad = story_sizes.run_model(story_sizes.pending(graph, cfg, root, data)[:1], model)
        assert (tmp_path / "prompt").read_text(encoding="utf-8").count("</story>") == 1
        assert answers["s0"]["effort"] == 2 and bad == 0


def test_a_second_estimate_is_refused_while_one_is_running(tmp_path, monkeypatch, capsys):
    root, cfg, graph, item = setup_project(tmp_path, monkeypatch)
    with story_sizes.estimate_lock(root):
        assert command(root) == 1
    assert story_sizes.BUSY in capsys.readouterr().out
    assert not story_sizes.load(cfg, root)["items"]
    assert command(root) == 0
    # The hub looks again later instead of giving the project up for the day.
    skipped, calls = set(), []
    projects = [Project("first", "First", tmp_path), Project("second", "Second", tmp_path)]
    def busy(project, limit, stop):
        calls.append(project.id)
        return 1, {"read": 0, "skipped": 0, "left": 0, "error": story_sizes.BUSY}
    assert not hub_sizes.run_day(projects, tmp_path / "usage.json", threading.Event(), runner=busy,
                                 today="2026-12-31", limit=20, skipped=skipped)
    assert calls == ["first", "second"] and not skipped


def test_a_project_with_sizes_passes_its_check_and_draws_them(tmp_path):
    repo = tmp_path / "repo"
    (repo / "docs" / "stories").mkdir(parents=True)
    (repo / "vizzer").mkdir()
    for name, size in (("a", "XS"), ("b", "small"), ("c", "medium"), ("d", "large"), ("e", "XL"), ("f", "to be decided")):
        (repo / "docs" / "stories" / f"{name}.md").write_text(
            f"# {name}\n\n> Status: ready\n> Appetite: {size}\n", encoding="utf-8")
    (repo / "vizzer" / "vizzer.toml").write_text(
        '[sources.spec_tree]\nenabled = true\nglob = "docs/stories/*.md"\n', encoding="utf-8")
    assert cli.main(["refresh", "--root", str(repo)]) == 0
    assert cli.main(["check", "--root", str(repo)]) == 0
    page = (repo / "vizzer" / "views" / "constellation.html").read_text(encoding="utf-8")
    line = next(line for line in page.splitlines() if line.startswith("const DATA="))
    data = json.loads(line[len("const DATA="):].rstrip(";"))
    assert data["hasSizes"] is True
    drawn = {node["id"].split(":")[-1].split("/")[-1]: node["w"] for node in data["nodes"] if node["id"].startswith("story:")}
    assert drawn == {"a": 0.7, "b": 1.0, "c": 1.4, "d": 2.0, "e": 2.8, "f": 1.4}
