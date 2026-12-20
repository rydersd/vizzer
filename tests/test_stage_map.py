"""Stages and the story map: product-spec/stories/stage-story-map.md.

A project declares an ordered stage list; a Story may carry `Stage:` beside
`Release:`. The story map shows stages as columns and releases as rows.
Without stages nothing changes.
"""
from pathlib import Path

from vizzer.cli import _build, main
from vizzer.config import Config
from vizzer.render import render_all
from vizzer.render.story_map import build_story_map

STAGES = '''
[[stage]]
id = "sketch"
title = "Sketch"
[[stage]]
id = "ink"
title = "Ink"
[[stage]]
id = "colour"
title = "Colour"
'''

STORIES = Path("spec/drawing/epics/tools/stories")


def _story(repo: Path, stem: str, header: str) -> None:
    (repo / STORIES / f"{stem}.md").write_text(
        f"# Story: {stem.replace('-', ' ').title()}\n\n{header}\n\nBody.\n")


def _staged_repo(tmp_path, make_repo, stages: bool = True) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    if stages:
        toml = repo / "vizzer" / "vizzer.toml"
        toml.write_text(toml.read_text() + STAGES)
    _story(repo, "pencil-sketch", "> Status: shipped · Release: R0 · Stage: sketch")
    _story(repo, "ink-pass", "> Status: building · Release: R1 · Stage: ink")
    _story(repo, "ink-smoothing", "> Status: specced · Release: R1 · Stage: ink")
    return repo


def _graph(repo: Path):
    cfg = Config.load(repo)
    return _build(cfg, repo), cfg


def test_stage_field_parses_and_orders_by_config(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    graph, cfg = _graph(repo)
    assert [s["id"] for s in cfg.stages()] == ["sketch", "ink", "colour"]
    items = graph.item_map()
    assert items["story:ink-pass"].facets.get("stage") == ["ink"]
    assert items["story:pencil-sketch"].facets.get("stage") == ["sketch"]
    story_map = build_story_map(graph, cfg)
    assert [s["id"] for s in story_map["stages"]][:3] == ["sketch", "ink", "colour"]


def test_undeclared_stage_reported_with_path(tmp_path, make_repo, capsys):
    repo = _staged_repo(tmp_path, make_repo)
    _story(repo, "export-png", "> Status: specced · Release: R1 · Stage: export")
    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    capsys.readouterr()
    main(["check", "--root", str(repo)])
    out = capsys.readouterr().out
    line = next(l for l in out.splitlines() if "export" in l and "stage" in l.lower())
    assert str(STORIES / "export-png.md") in line
    for declared in ("sketch", "ink", "colour"):
        assert declared in line


def test_cells_group_stories_by_stage_and_release(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    story_map = build_story_map(*_graph(repo))
    cells = story_map["cells"]
    assert cells["R1"]["ink"] == ["story:ink-pass", "story:ink-smoothing"]
    assert cells["R0"]["sketch"] == ["story:pencil-sketch"]
    assert cells["R1"].get("colour", []) == []


def test_unstaged_story_in_unstaged_column(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    story_map = build_story_map(*_graph(repo))
    # the fixture's own snap-to-grid story (R0) has no Stage: header
    assert story_map["stages"][-1]["id"] == "unstaged"
    assert "story:snap-to-grid" in story_map["cells"]["R0"]["unstaged"]


def test_release_row_marks_added_and_untouched_stages(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    story_map = build_story_map(*_graph(repo))
    # a slice: only Stories with that Release count, not earlier releases
    assert story_map["added"]["R1"] == ["ink"]
    assert story_map["untouched"]["R1"] == ["sketch", "colour"]
    assert story_map["added"]["R0"] == ["sketch"]


def test_story_map_view_renders_cells_with_status(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    graph, cfg = _graph(repo)
    page = render_all(graph, cfg, repo, only={"story_map"})["story-map.html"]
    for text in ("Sketch", "Ink", "Colour", "R0", "R1", "Ink Pass", "building", "specced"):
        assert text in page
    assert page.index("Sketch") < page.index("Ink") < page.index("Colour")


def test_project_without_stages_unchanged(tmp_path, make_repo, capsys):
    repo = _staged_repo(tmp_path, make_repo, stages=False)
    graph, cfg = _graph(repo)
    assert cfg.stages() == []
    assert "stage" not in graph.item_map()["story:ink-pass"].facets
    assert render_all(graph, cfg, repo, only={"story_map"}) == {}
    assert main(["sync", "--root", str(repo)]) == 0
    assert main(["render", "--root", str(repo)]) == 0
    assert not (repo / "vizzer" / "views" / "story-map.html").exists()
    capsys.readouterr()
    main(["check", "--root", str(repo)])
    assert "stage" not in capsys.readouterr().out.lower()


def test_story_naming_two_stages_is_reported(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    _story(repo, "ink-and-colour", "> Status: specced · Release: R1 · Stage: ink, colour")
    graph, _ = _graph(repo)
    assert "stage" not in graph.item_map()["story:ink-and-colour"].facets
    assert any("ink-and-colour.md" in w and "one stage" in w for w in graph.warnings)


def test_stage_read_from_header_line_only(tmp_path, make_repo):
    repo = _staged_repo(tmp_path, make_repo)
    (repo / STORIES / "prose.md").write_text(
        "# Story: Prose\n\n> Status: specced · Release: R1\n\nEach Stage: the first pass.\n")
    _story(repo, "capital-ink", "> Status: specced · Release: R1 · Stage: Ink")
    _story(repo, "two-words", "> Status: specced · Release: R1 · Stage: ink and colour")
    graph, _ = _graph(repo)
    items = graph.item_map()
    assert "stage" not in items["story:prose"].facets
    assert not any("prose.md" in w for w in graph.warnings)
    assert items["story:capital-ink"].facets.get("stage") == ["ink"]
    assert "stage" not in items["story:two-words"].facets
    assert any("two-words.md" in w and "ink and colour" in w for w in graph.warnings)


def test_reserved_stage_and_release_ids_refused(tmp_path, make_repo):
    import pytest
    from vizzer.config import ConfigError
    repo = _staged_repo(tmp_path, make_repo)
    toml = repo / "vizzer" / "vizzer.toml"
    base = toml.read_text()
    toml.write_text(base + '[[stage]]\nid = "unstaged"\ntitle = "Unstaged"\n')
    with pytest.raises(ConfigError, match="unstaged"):
        Config.load(repo)
    toml.write_text(base.replace("[[stage]]", '[render]\nreleases = ["R0", "unscheduled"]\n\n[[stage]]', 1))
    with pytest.raises(ConfigError, match="unscheduled"):
        Config.load(repo)
