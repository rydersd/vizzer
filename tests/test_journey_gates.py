"""Journey readiness gates: product-spec/stories/journey-readiness-gates.md.

Stages may declare exit conditions in user terms, each tied to Stories. Per
release, readiness counts everything shipped in that release and earlier, and
the journey breaks at the first stage whose conditions are unmet. A gate only
reports "not ready yet" with its unmet conditions: every stage stays
reachable, workable and discussable.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from test_stage_map import _story
from vizzer.area_chat import append_message, catalog, read_area
from vizzer.cli import _build
from vizzer.config import Config, ConfigError
from vizzer.journey import journey_readiness
from vizzer.release_guide import build_release_guide
from vizzer.render import render_all
from vizzer.render.story_map import build_story_map

RELEASES = '''
[render]
releases = ["R0", "R1", "R2"]
'''

GATED_STAGES = '''
[[stage]]
id = "sketch"
title = "Sketch"
exit = ["A user can rough out a drawing -> pencil-sketch"]
[[stage]]
id = "ink"
title = "Ink"
exit = ["A user can ink over a sketch -> ink-pass, ink-smoothing"]
[[stage]]
id = "colour"
title = "Colour"
exit = ["A user can fill colour -> story:colour-fill"]
'''

PLAIN_STAGES = '''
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


def _repo(tmp_path, make_repo, stages=GATED_STAGES) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + RELEASES + stages)
    _story(repo, "pencil-sketch", "> Status: shipped · Release: R0 · Stage: sketch")
    _story(repo, "ink-pass", "> Status: shipped · Release: R1 · Stage: ink")
    _story(repo, "ink-smoothing", "> Status: specced · Release: R1 · Stage: ink")
    _story(repo, "colour-fill", "> Status: shipped · Release: R2 · Stage: colour")
    return repo


def _load(repo):
    cfg = Config.load(repo)
    return _build(cfg, repo), cfg


def _stages(readiness, release):
    return {stage["id"]: stage for stage in readiness[release]["stages"]}


def test_exit_conditions_parse_to_stories(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    stages = {stage["id"]: stage for stage in Config.load(repo).stages()}
    assert stages["ink"]["exit"] == [{"text": "A user can ink over a sketch",
                                      "stories": ["story:ink-pass", "story:ink-smoothing"]}]
    # a bare stem and a full Story id name the same Story
    assert stages["colour"]["exit"][0]["stories"] == ["story:colour-fill"]
    # a stage without conditions has none, and stages without exits parse as before
    plain = _repo(tmp_path / "plain", make_repo, PLAIN_STAGES)
    assert all("exit" not in stage for stage in Config.load(plain).stages())
    for bad in ('exit = ["No arrow here"]', 'exit = [" -> ink-pass"]',
                'exit = ["Needs a Story -> "]', 'exit = "not a list"'):
        broken = _repo(tmp_path / f"bad{abs(hash(bad))}", make_repo,
                       GATED_STAGES.replace('exit = ["A user can fill colour -> story:colour-fill"]', bad))
        with pytest.raises(ConfigError, match="colour"):
            Config.load(broken)


def test_journey_breaks_at_first_unmet_stage(tmp_path, make_repo):
    graph, cfg = _load(_repo(tmp_path, make_repo))
    readiness = journey_readiness(graph, cfg)
    assert readiness["R1"]["readyThrough"] == "sketch"
    stages = _stages(readiness, "R1")
    assert stages["sketch"]["ready"] is True and stages["sketch"]["unmet"] == []
    assert stages["ink"]["ready"] is False
    assert stages["ink"]["unmet"] == ["A user can ink over a sketch"]
    # past the break: not ready yet, with its own unmet conditions and the stage it waits on
    assert stages["colour"]["ready"] is False
    assert stages["colour"]["unmet"] == ["A user can fill colour"]
    assert stages["colour"]["waitingOn"] == "ink"
    assert stages["ink"]["waitingOn"] is None


def test_readiness_counts_earlier_releases(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    graph, cfg = _load(repo)
    readiness = journey_readiness(graph, cfg)
    # pencil-sketch shipped in R0 still satisfies sketch in R1 and R2
    assert _stages(readiness, "R0")["sketch"]["ready"] is True
    assert _stages(readiness, "R1")["sketch"]["ready"] is True
    # colour-fill ships in R2: it does not count for R1
    assert _stages(readiness, "R1")["colour"]["unmet"] == ["A user can fill colour"]
    assert _stages(readiness, "R2")["colour"]["unmet"] == []
    # once ink-smoothing ships in R1, the whole journey is ready by R2
    _story(repo, "ink-smoothing", "> Status: shipped · Release: R1 · Stage: ink")
    graph, cfg = _load(repo)
    readiness = journey_readiness(graph, cfg)
    assert readiness["R1"]["readyThrough"] == "ink"
    assert readiness["R2"]["readyThrough"] == "colour"
    assert all(stage["ready"] for stage in readiness["R2"]["stages"])


def test_not_ready_stage_still_reachable_and_workable(tmp_path, make_repo):
    gated, cfg = _load(_repo(tmp_path / "gated", make_repo))
    plain, plain_cfg = _load(_repo(tmp_path / "plain", make_repo, PLAIN_STAGES))
    # the gate adds a readiness report and changes nothing else about the work
    story_map, plain_map = build_story_map(gated, cfg), build_story_map(plain, plain_cfg)
    assert story_map["cells"] == plain_map["cells"]
    assert "story:ink-smoothing" in story_map["cells"]["R1"]["ink"]
    guide = build_release_guide(gated, cfg, tmp_path / "gated" / "proj")
    plain_guide = build_release_guide(plain, plain_cfg, tmp_path / "plain" / "proj")
    for release, plain_release in zip(guide["releases"], plain_guide["releases"]):
        assert release["groups"] == plain_release["groups"]
    for stage in journey_readiness(gated, cfg)["R1"]["stages"]:
        assert not {"locked", "hidden", "disabled", "blocked"} & set(stage)


def test_every_stage_has_a_discussion_thread(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    graph, cfg = _load(repo)
    areas = {row["id"]: row for row in catalog(repo)}
    for stage in cfg.stages():
        assert areas[f"stage-{stage['id']}"]["title"] == stage["title"]
    for stage in journey_readiness(graph, cfg)["R1"]["stages"]:
        assert stage["area"] == f"stage-{stage['id']}"
    # colour is not ready yet, and can still be discussed and evolved
    append_message(repo, "stage-colour", "q-1", "What would make colour ready?")
    assert [m["text"] for m in read_area(repo, "stage-colour")["messages"]] == [
        "What would make colour ready?"]


def test_not_ready_stage_shows_unmet_conditions_on_map_and_guide(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    graph, cfg = _load(repo)
    pages = render_all(graph, cfg, repo, only={"story_map", "release-guide"})
    for name in ("story-map.html", "release-guide.html"):
        page = pages[name]
        assert "not ready yet" in page
        assert "A user can ink over a sketch" in page
        assert "A user can fill colour" in page
    # a project whose stages declare no conditions shows no readiness marks
    plain, plain_cfg = _load(_repo(tmp_path / "plain", make_repo, PLAIN_STAGES))
    plain_pages = render_all(plain, plain_cfg, tmp_path / "plain" / "proj",
                             only={"story_map", "release-guide"})
    assert all("not ready yet" not in page for page in plain_pages.values())


# PR #70 review


def test_duplicate_release_ids_are_a_config_error(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text().replace('releases = ["R0", "R1", "R2"]',
                                              'releases = ["R0", "R1", "R0"]'))
    with pytest.raises(ConfigError, match="R0"):
        Config.load(repo)


def test_every_valid_stage_id_has_a_usable_thread(tmp_path, make_repo):
    long_id = "s" * 75
    repo = _repo(tmp_path, make_repo, GATED_STAGES.replace('id = "colour"', f'id = "{long_id}"'))
    with pytest.raises(ConfigError, match="stage"):
        Config.load(repo)
    fits = "s" * 74
    repo = _repo(tmp_path / "fits", make_repo,
                 GATED_STAGES.replace('id = "colour"', f'id = "{fits}"'))
    append_message(repo, f"stage-{fits}", "q-1", "Still reachable?")


def test_unreadable_config_keeps_existing_threads(tmp_path, make_repo):
    import json
    from vizzer.area_chat import BASE
    repo = _repo(tmp_path, make_repo)
    (repo / BASE).mkdir(parents=True)
    (repo / BASE / "index.json").write_text(json.dumps([{"id": "foundation", "title": "Foundation"}]))
    (repo / "vizzer" / "vizzer.toml").write_bytes(b"\xff\xfe not utf-8")
    assert [row["id"] for row in catalog(repo)] == ["foundation"]
