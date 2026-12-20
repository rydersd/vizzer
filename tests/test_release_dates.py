"""Release dates and forecast: product-spec/stories/release-dates-forecast.md.

`render.releases` stays the list of release ids. A `[[release]]` table adds a
target date (`target = "YYYY-MM-DD"`) and a `state` (`proposed`, the default,
or `committed`) to one of those ids. vizzer forecasts each release from Stories
shipped per week (progress-history lifecycle events, as the velocity view reads
them) over the last eight weeks and the release's remaining Stories, and shows
the forecast beside the target, never in its place. A forecast that passes a
committed target is flagged in `check`. Under four weeks of history the view
says so. The clock is injectable: functions take `today`, and `check` reads
`vizzer.release_dates.today()`.
"""
from datetime import date, timedelta
import json
from pathlib import Path

import pytest

from vizzer import release_dates
from vizzer.cli import main
from vizzer.config import DEFAULTS, Config, ConfigError, deep_merge
from vizzer.model import Graph, Item
from vizzer.release_dates import release_forecasts, release_targets
from vizzer.render import render_all

TODAY = date(2026, 12, 20)


def _cfg(*releases: dict, ids=("R1", "R2")) -> Config:
    data = deep_merge(DEFAULTS, {"render": {"releases": list(ids)}})
    if releases:
        data["release"] = list(releases)
    cfg = Config(data=data)
    cfg.validate()
    return cfg


def _history(per_week: int, weeks: int, today: date = TODAY) -> dict:
    """`per_week` Stories started and shipped in each of the last `weeks` weeks."""
    items = {}
    for week in range(weeks):
        for n in range(per_week):
            shipped = today - timedelta(days=7 * week + 1 + n % 6)
            started = shipped - timedelta(days=2)
            items[f"story:done-{week}-{n}"] = {"status": "shipped", "events": [
                {"kind": "lifecycle", "at": f"{started.isoformat()}T10:00:00Z",
                 "detail": "ready → building"},
                {"kind": "lifecycle", "at": f"{shipped.isoformat()}T10:00:00Z",
                 "detail": "building → shipped"},
            ]}
    return {"updatedAt": f"{today.isoformat()}T12:00:00Z", "items": items}


def _graph(remaining: int, release="R2", history: dict | None = None) -> Graph:
    vocab = Config(data=DEFAULTS).vocab
    items = [Item(id=f"story:todo-{n}", title=f"Todo {n}", status="ready", release=release)
             for n in range(remaining)]
    items.append(Item(id="story:shipped-one", title="Done", status="shipped", release=release))
    graph = Graph(items=items, vocab=vocab)
    graph.progress_history = history or {}
    return graph


def test_bare_release_id_still_parses():
    cfg = _cfg({"id": "R2", "target": "2027-01-31"})
    assert cfg.get("render.releases") == ["R1", "R2"]
    targets = release_targets(cfg)
    assert targets == {"R2": {"target": "2027-01-31", "state": "proposed"}}
    assert "R1" not in targets  # a bare id is a release with no date

    for bad, message in (
        ({"id": "R9", "target": "2027-01-31"}, "R9"),
        ({"id": "R2", "target": "31/01/2027"}, "target"),
        ({"id": "R2", "target": "2027-02-30"}, "target"),
        ({"id": "R2", "target": "2027-01-31", "state": "maybe"}, "state"),
        ({"id": "R2"}, "target"),
    ):
        with pytest.raises(ConfigError, match=message):
            _cfg(bad)
    with pytest.raises(ConfigError, match="R2"):
        _cfg({"id": "R2", "target": "2027-01-31"}, {"id": "R2", "target": "2027-02-01"})


def test_forecast_shown_beside_target_never_replacing():
    cfg = _cfg({"id": "R2", "target": "2027-01-31"})
    graph = _graph(remaining=4, history=_history(per_week=2, weeks=8))
    forecast = release_forecasts(graph, cfg, Path("."), today=TODAY)["R2"]
    assert forecast["target"] == "2027-01-31" and forecast["state"] == "proposed"
    assert forecast["remaining"] == 4
    assert forecast["rate"] == pytest.approx(2.0)
    assert forecast["forecast"] == (TODAY + timedelta(days=14)).isoformat()
    assert forecast["slips"] is False

    roadmap = render_all(graph, cfg, Path("."), only={"roadmap"})["roadmap.md"]
    line = next(l for l in roadmap.splitlines() if l.startswith("Target"))
    assert "Target 2027-01-31 (proposed)" in line
    assert f"Forecast {(TODAY + timedelta(days=14)).isoformat()}" in line
    assert "2.0 Stories/week" in line
    # a release with no target shows no target line at all
    assert sum(l.startswith("Target") for l in roadmap.splitlines()) == 1


def test_slip_past_committed_target_flagged_in_check(tmp_path, make_repo, monkeypatch, capsys):
    # Unit: only a committed target can slip.
    committed = _cfg({"id": "R2", "target": "2026-12-25", "state": "committed"})
    proposed = _cfg({"id": "R2", "target": "2026-12-25"})
    graph = _graph(remaining=4, history=_history(per_week=1, weeks=8))
    assert release_forecasts(graph, committed, Path("."), today=TODAY)["R2"]["slips"] is True
    assert release_forecasts(graph, proposed, Path("."), today=TODAY)["R2"]["slips"] is False

    # CLI: `check` reads the injectable clock and the configured history file.
    repo = make_repo(tmp_path, "mixed_proj")
    (repo / "vizzer" / "progress-history.json").write_text(
        json.dumps(_history(per_week=1, weeks=8)))
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + '''
[progress]
history_path = "vizzer/progress-history.json"

[[release]]
id = "R0"
target = "2026-12-21"
state = "committed"
''')
    monkeypatch.setattr(release_dates, "today", lambda: TODAY)
    assert main(["refresh", "--root", str(repo)]) == 0
    capsys.readouterr()
    main(["check", "--root", str(repo)])
    out = capsys.readouterr().out
    line = next(l for l in out.splitlines() if "release R0" in l)
    assert "WARNING" in line and "2026-12-21" in line and "committed" in line


def test_commit_state_only_from_config():
    cfg = _cfg({"id": "R2", "target": "2027-01-31"})
    graph = _graph(remaining=40, history=_history(per_week=1, weeks=8))
    before = json.dumps(cfg.data, sort_keys=True, default=str)
    forecast = release_forecasts(graph, cfg, Path("."), today=TODAY)["R2"]
    # however far the forecast runs past it, the target stays the owner's, proposed
    assert forecast["state"] == "proposed" and forecast["target"] == "2027-01-31"
    assert forecast["slips"] is False
    assert json.dumps(cfg.data, sort_keys=True, default=str) == before
    committed = _cfg({"id": "R2", "target": "2027-01-31", "state": "committed"})
    assert release_forecasts(graph, committed, Path("."), today=TODAY)["R2"]["state"] == "committed"


def test_insufficient_history_says_so():
    cfg = _cfg({"id": "R2", "target": "2027-01-31"})
    graph = _graph(remaining=4, history=_history(per_week=3, weeks=3))
    forecast = release_forecasts(graph, cfg, Path("."), today=TODAY)["R2"]
    assert forecast["forecast"] is None and forecast["slips"] is False
    assert "fewer than four weeks" in forecast["note"]
    roadmap = render_all(graph, cfg, Path("."), only={"roadmap"})["roadmap.md"]
    line = next(l for l in roadmap.splitlines() if l.startswith("Target"))
    assert "Target 2027-01-31 (proposed)" in line and "fewer than four weeks" in line
    assert "Forecast 20" not in line
