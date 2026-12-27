"""Feedback on the map: product-spec/stories/feedback-map-counts.md.

Each capability in the constellation rail shows its feedback counted by ruled
verdict (items whose latest ruling exists, by their latest draft's verdict).
Drafted-but-unruled items are shown separately as proposed and never counted as
verdicts. A capability with no feedback shows nothing, not a zero badge.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

from vizzer.cli import main
from vizzer.config import Config
from vizzer.feedback import add_draft, add_manual, feedback_by_capability, rule_feedback
from vizzer.model import Graph
from vizzer.render import render_all
from constellation_scripts import readable_page

VISION = """# Demo vision

## Intent

A drawing tool.

## Users and workflows

- Illustrators.

## Pillars

- `pillar:pen-feel` Strokes feel like a real pen.

## Anti-patterns

- `anti:3d` Illustrator-style 3D.

## Non-goals

- `non:photo` Photo editing.
"""

CONFIG = '''
[vision]
path = "product-spec/vision.md"

[[feedback_source]]
id = "notes"
adapter = "manual"
'''


def _repo(tmp_path, make_repo) -> Path:
    repo = make_repo(tmp_path, "mixed_proj")
    (repo / "product-spec").mkdir(exist_ok=True)
    (repo / "product-spec" / "vision.md").write_text(VISION)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + CONFIG)
    assert main(["refresh", "--root", str(repo)]) == 0
    return repo


def _drafted(repo, text, verdict, clause, capability="capability:drawing"):
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", text, today="2026-12-20")["id"]
    add_draft(cfg, repo, item, capability=capability, verdict=verdict, clause=clause,
              spec="new" if verdict != "fits" else "defect", reason="r",
              summary=f"Summary {item}.", by="watcher", today="2026-12-20", graph=_graph(repo))
    return item


def _graph(repo) -> Graph:
    return Graph.from_dict(json.loads((repo / "vizzer" / "vizzer-graph.json").read_text()))


def _data(html: str) -> dict:
    return json.loads(re.search(r"const DATA=(\{.*?\});\n", html, re.S).group(1))


def _badge(html: str, entry) -> str:
    """Run the rail's own badge function from the rendered page in Node."""
    node = shutil.which("node")
    assert node is not None, "Node is required to execute the rendered rail badge"
    source = re.search(r"function feedbackBadgeText\(entry\)\{.*?\n\}", html, re.S)
    assert source, "feedbackBadgeText is missing from the rendered constellation"
    script = f"{source.group(0)}\nprocess.stdout.write(JSON.stringify(feedbackBadgeText({json.dumps(entry)})));"
    return json.loads(subprocess.run([node, "-e", script], capture_output=True, text=True,
                                     check=True).stdout)


def test_counts_by_ruled_verdict_ignore_proposed(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    fits_a = _drafted(repo, "lag", "fits", "pillar:pen-feel")
    fits_b = _drafted(repo, "slow pen", "fits", "pillar:pen-feel")
    conflicts = _drafted(repo, "3d please", "conflicts", "anti:3d")
    _drafted(repo, "unruled one", "fits", "pillar:pen-feel")
    _drafted(repo, "unruled two", "outside", "non:photo")
    cfg = Config.load(repo)
    rule_feedback(cfg, repo, by="lead", accept=[fits_a, fits_b], decline=[conflicts],
                  today="2026-12-20")

    counts = feedback_by_capability(cfg, repo)
    assert counts == {"capability:drawing": {
        "verdicts": {"fits": 2, "conflicts": 1}, "proposed": 2}}

    html = readable_page(render_all(_graph(repo), cfg, repo, only={"constellation"})["constellation.html"])
    assert _data(html)["feedback"] == {"drawing": {
        "verdicts": {"fits": 2, "conflicts": 1}, "proposed": 2}}
    text = _badge(html, _data(html)["feedback"]["drawing"])
    assert text == "Feedback: 2 fits · 1 conflicts · 2 proposed"
    # proposed is never folded into a verdict count
    assert _badge(html, {"verdicts": {}, "proposed": 3}) == "Feedback: 3 proposed"


def test_no_feedback_shows_no_badge(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    _drafted(repo, "general", "fits", "pillar:pen-feel", capability="none")
    cfg = Config.load(repo)

    assert feedback_by_capability(cfg, repo) == {}
    html = readable_page(render_all(_graph(repo), cfg, repo, only={"constellation"})["constellation.html"])
    assert _data(html)["feedback"] == {}
    assert _badge(html, None) == ""
    assert _badge(html, {"verdicts": {}, "proposed": 0}) == ""
    # the rail only adds the badge when the function returns text
    assert re.search(r"feedbackBadgeText\(DATA\.feedback\[capability\]\)", html)


def test_project_without_feedback_has_empty_map_data(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    assert main(["refresh", "--root", str(repo)]) == 0
    cfg = Config.load(repo)
    html = render_all(_graph(repo), cfg, repo, only={"constellation"})["constellation.html"]
    assert _data(html)["feedback"] == {}


def test_counts_do_not_depend_on_ledger_record_order(tmp_path, make_repo):
    """Review PR #61: a merged ledger holds the same records in another order."""
    from vizzer.feedback import ledger_path
    repo = _repo(tmp_path, make_repo)
    first = _drafted(repo, "3d please", "conflicts", "anti:3d")
    second = _drafted(repo, "lag", "fits", "pillar:pen-feel")
    cfg = Config.load(repo)
    rule_feedback(cfg, repo, by="lead", accept=[second], decline=[first], today="2026-12-20")
    html = render_all(_graph(repo), cfg, repo, only={"constellation"})["constellation.html"]

    path = ledger_path(cfg, repo)
    ledger = json.loads(path.read_text())
    for key in ("entries", "drafts", "rulings"):
        ledger[key] = list(reversed(ledger[key]))
    path.write_text(json.dumps(ledger, indent=2) + "\n")
    reordered = render_all(_graph(repo), cfg, repo, only={"constellation"})["constellation.html"]
    assert reordered == html
