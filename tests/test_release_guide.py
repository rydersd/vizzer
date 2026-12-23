"""Release guide: product-spec/stories/release-guide.md.

For each release the guide lists what it ships, grouped by stage (when the
project declares stages) and then by capability, with each capability's status.
An item is testable only once a review launch has staged a build for its Story:
the launcher appends a durable record to `reviews.staged_log` (default
`vizzer/reviews/staged-builds.jsonl`), outside the staging folder that `prune`
empties. A testable item names the build, links to its row in the Reviews view
(`constellation.html#reviews?plan=<plan>&row=<row>`) and lists what to check:
the Story's acceptance and the review row's Definition of Done. Anything else
names what it waits on. Each release shows its target and forecast.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from test_review_launch import _launch, _project, _wait
from test_stage_map import STAGES, _story
from vizzer.cli import _build, main
from vizzer.config import Config, ConfigError
from vizzer.release_guide import build_release_guide, record_staged, staged_builds
from vizzer.review_launch import prune
from vizzer.review_operations import group_alive
from vizzer.render import render_all

RELEASES = '''
[render]
releases = ["R0", "R1"]

[[release]]
id = "R1"
target = "2027-02-01"
'''

ACCEPTANCE = """## Acceptance

- The ink line follows the pen without lag.
- Undo removes the whole stroke.
"""


def _repo(tmp_path, make_repo, *, stages=True) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + RELEASES + (STAGES if stages else ""))
    _story(repo, "pencil-sketch", "> Status: shipped · Release: R1"
           + (" · Stage: sketch" if stages else ""))
    _story(repo, "ink-pass", "> Status: building · Release: R1"
           + (" · Stage: ink" if stages else "") + "\n\n" + ACCEPTANCE)
    _story(repo, "ink-smoothing", "> Status: specced · Release: R1"
           + (" · Stage: ink" if stages else "") + "\n> Deps: ink-pass")
    return repo


def _guide(repo):
    cfg = Config.load(repo)
    return build_release_guide(_build(cfg, repo), cfg, repo), cfg


def _items(guide, release="R1"):
    entry = next(r for r in guide["releases"] if r["id"] == release)
    return {item["id"]: item for group in entry["groups"]
            for capability in group["capabilities"] for item in capability["items"]}


def _stage(repo, story="story:ink-pass", build="b-42"):
    record_staged(Config.load(repo), repo, {
        "story": story, "release": "R1", "planId": "ink-review", "rowId": "ink-row",
        "launchId": "ink-review--ink-row--20261220T100000Z-0a1b2c3d",
        "stagedAt": "2026-12-20T10:00:00Z", "build": {"id": build, "branch": "main"},
    })


def test_testable_only_after_staging_event(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    guide, _ = _guide(repo)
    assert _items(guide)["story:ink-pass"]["testable"] is False
    _stage(repo)
    guide, _ = _guide(repo)
    item = _items(guide)["story:ink-pass"]
    assert item["testable"] is True and item["build"] == "b-42"
    # a date never makes an item testable: the release target changes nothing
    assert _items(guide)["story:ink-smoothing"]["testable"] is False


def test_items_grouped_by_stage_then_capability(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    guide, _ = _guide(repo)
    release = next(r for r in guide["releases"] if r["id"] == "R1")
    assert [group["stage"]["id"] for group in release["groups"]] == ["sketch", "ink"]
    ink = release["groups"][1]
    assert [cap["id"] for cap in ink["capabilities"]] == ["capability:drawing"]
    assert [item["id"] for item in ink["capabilities"][0]["items"]] == [
        "story:ink-pass", "story:ink-smoothing"]
    # each capability carries its status within the release
    assert ink["capabilities"][0]["status"] == "0 of 2 shipped"
    assert release["groups"][0]["capabilities"][0]["status"] == "1 of 1 shipped"
    assert release["target"].startswith("Target 2027-02-01 (proposed)")


def test_untestable_item_names_what_it_waits_on(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    guide, _ = _guide(repo)
    items = _items(guide)
    assert "story:ink-pass" in items["story:ink-smoothing"]["waitsOn"]
    assert "staged for review" in items["story:ink-pass"]["waitsOn"]
    _stage(repo)
    guide, _ = _guide(repo)
    assert _items(guide)["story:ink-pass"]["waitsOn"] == ""


def test_staged_record_survives_prune(tmp_path, make_repo):
    repo, plan, _, seen = _project(tmp_path, make_repo, mode="exit")
    opened = _launch(repo, plan)
    log = repo / "vizzer" / "reviews" / "staged-builds.jsonl"
    lines = [json.loads(line) for line in log.read_text().splitlines()]
    assert len(lines) == 1
    record = lines[0]
    assert record["story"] == "story:status-review"
    assert record["planId"] == plan["id"] and record["rowId"] == "desktop-status"
    assert record["launchId"] == opened["launchId"]
    # On a busy machine the program can outlive the launch; prune rightly keeps
    # a copy that is still in use, so let it finish first.
    staged = repo / "vizzer" / "reviews" / "staging" / opened["launchId"]
    groups = json.loads((staged / "launch.json").read_text())["processGroups"]
    _wait(lambda: not any(group_alive(group) for group in groups))
    prune(Config.load(repo), repo, release=opened["launchId"])
    assert not staged.exists()
    assert staged_builds(Config.load(repo), repo)["story:status-review"]["launchId"] \
        == opened["launchId"]
    # the log may never sit where prune deletes
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text().replace(
        "[reviews]\n", '[reviews]\nstaged_log = "vizzer/reviews/staging/staged.jsonl"\n', 1))
    with pytest.raises(ConfigError, match="staged_log"):
        Config.load(repo)


def test_no_stages_groups_by_capability_alone(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo, stages=False)
    guide, _ = _guide(repo)
    release = next(r for r in guide["releases"] if r["id"] == "R1")
    assert len(release["groups"]) == 1 and release["groups"][0]["stage"] is None
    assert [item["id"] for item in release["groups"][0]["capabilities"][0]["items"]] == [
        "story:ink-pass", "story:ink-smoothing", "story:pencil-sketch"]
    cfg = Config.load(repo)
    html = render_all(_build(cfg, repo), cfg, repo,
                      only={"release-guide"})["release-guide.html"]
    assert "Unstaged" not in html


def test_testable_item_names_launcher_target_and_check(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    _stage(repo)
    guide, _ = _guide(repo)
    item = _items(guide)["story:ink-pass"]
    assert "b-42" in item["where"]
    assert "The ink line follows the pen without lag." in item["check"]
    assert "Undo removes the whole stroke." in item["check"]


def test_item_links_to_review_launch_action(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    _stage(repo)
    guide, cfg = _guide(repo)
    item = _items(guide)["story:ink-pass"]
    assert item["reviewLink"] == "constellation.html#reviews?plan=ink-review&row=ink-row"
    assert main(["refresh", "--root", str(repo)]) == 0
    html = (repo / cfg.get("render.output_dir") / "release-guide.html").read_text()
    payload = html.split('<script id="vizzer-props" type="application/json">', 1)[1].split("</script>", 1)[0]
    rendered_item, = [entry for release in json.loads(payload)["releases"]
                      for group in release["groups"] for capability in group["capabilities"]
                      for entry in capability["items"] if entry["id"] == "story:ink-pass"]
    assert rendered_item["reviewLink"] == "constellation.html#reviews?plan=ink-review&row=ink-row"
    assert rendered_item["testable"] is True
    assert "b-42" in rendered_item["where"]


# ---- review of PR #63 ----

def test_staged_log_never_writes_through_a_symlinked_parent(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    outside = tmp_path / "outside"
    outside.mkdir()
    (repo / "escape").symlink_to(outside)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + '\n[reviews]\nstaged_log = "escape/log.jsonl"\n')
    with pytest.raises(OSError):
        _stage(repo)
    assert not (outside / "log.jsonl").exists()


@pytest.mark.parametrize("folder", ["plans", "runs", "evidence"])
def test_staged_log_may_not_overlap_review_storage(tmp_path, make_repo, folder):
    repo = _repo(tmp_path, make_repo)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text()
                    + f'\n[reviews]\nstaged_log = "vizzer/reviews/{folder}/staged.jsonl"\n')
    with pytest.raises(ConfigError, match="staged_log"):
        Config.load(repo)


def test_a_short_write_is_completed(tmp_path, make_repo, monkeypatch):
    import os
    repo = _repo(tmp_path, make_repo)
    real_write = os.write
    monkeypatch.setattr(os, "write", lambda fd, data: real_write(fd, data[:5]))
    _stage(repo)
    monkeypatch.setattr(os, "write", real_write)
    assert staged_builds(Config.load(repo), repo)["story:ink-pass"]["rowId"] == "ink-row"


def test_a_build_staged_for_another_release_does_not_count(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    record_staged(Config.load(repo), repo, {
        "story": "story:ink-pass", "release": "R0", "planId": "ink-review",
        "rowId": "ink-row", "launchId": "ink-review--ink-row--20261220T100000Z-0a1b2c3d",
        "stagedAt": "2026-12-20T10:00:00Z", "build": {"id": "old", "branch": "main"},
    })
    guide, _ = _guide(repo)
    assert _items(guide)["story:ink-pass"]["testable"] is False


def test_the_later_of_two_same_second_launches_wins(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    for suffix, build in (("ffffffff", "first"), ("00000000", "second")):
        record_staged(Config.load(repo), repo, {
            "story": "story:ink-pass", "release": "R1", "planId": "ink-review",
            "rowId": "ink-row", "launchId": f"ink-review--ink-row--20261220T100000Z-{suffix}",
            "stagedAt": "2026-12-20T10:00:00Z", "build": {"id": build, "branch": "main"},
        })
    assert staged_builds(Config.load(repo), repo)["story:ink-pass"]["build"]["id"] == "second"


def test_a_record_after_a_torn_line_still_counts(tmp_path, make_repo):
    """Review round 2: a write that failed midway left no newline behind it."""
    repo = _repo(tmp_path, make_repo)
    log = repo / "vizzer" / "reviews" / "staged-builds.jsonl"
    log.parent.mkdir(parents=True)
    log.write_text('{"story": "story:ink-pa')
    _stage(repo)
    assert staged_builds(Config.load(repo), repo)["story:ink-pass"]["build"]["id"] == "b-42"
