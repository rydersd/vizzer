"""Feedback rulings and proposals: product-spec/stories/feedback-rulings-proposals.md.

The team or lead rules on drafted feedback in batches with `vizzer feedback
rule`: accept, park or decline. Rulings are appended to the feedback ledger with
who ruled and when. Accepted items become proposals in the tracked proposal
queue (`<render.output_dir>/proposal-queue.md`), never edits under
`product-spec/`. A repeat report attaches to an existing proposal and raises
its count. A `conflicts` (or `outside`) verdict cannot be accepted; it stays
awaiting a ruling until it is parked or declined.
"""
import hashlib
import json
from pathlib import Path

import pytest

from conftest import feedback_page_props
from vizzer.cli import main
from vizzer.config import Config
from vizzer.feedback import add_draft, add_manual, proposals, read_ledger
from vizzer.model import Graph

VISION = """# Demo vision

## Intent

A drawing tool for limited-palette illustration.

## Users and workflows

- Illustrators inking finished pieces.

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


def _item(repo, text, *, verdict="fits", clause="pillar:pen-feel", spec="defect",
          capability="capability:drawing", summary=None):
    cfg = Config.load(repo)
    item = add_manual(cfg, repo, "notes", text, today="2026-12-20")["id"]
    add_draft(cfg, repo, item, capability=capability, verdict=verdict, clause=clause,
              spec=spec, reason="r", summary=summary or f"Summary for {item}.",
              by="watcher", today="2026-12-20", graph=_graph(repo))
    return item


def _graph(repo) -> Graph:
    return Graph.from_dict(json.loads((repo / "vizzer" / "vizzer-graph.json").read_text()))


def _queue(repo) -> str:
    return (repo / "vizzer" / "views" / "proposal-queue.md").read_text()


def _tree_digest(path: Path) -> str:
    digest = hashlib.sha256()
    for file in sorted(p for p in path.rglob("*") if p.is_file()):
        digest.update(str(file.relative_to(path)).encode())
        digest.update(file.read_bytes())
    return digest.hexdigest()


def test_batch_ruling_accept_park_decline(tmp_path, make_repo, capsys):
    repo = _repo(tmp_path, make_repo)
    a = _item(repo, "lag one")
    b = _item(repo, "wants layers", spec="new", capability="none")
    c = _item(repo, "wants photo filters", verdict="outside", clause="non:photo", spec="new")
    capsys.readouterr()
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", a, "--park", b, "--decline", c]) == 0
    rulings = read_ledger(Config.load(repo), repo)["rulings"]
    by_item = {r["item"]: r for r in rulings}
    assert by_item[a]["ruling"] == "accept" and by_item[a]["proposal"]
    assert by_item[b]["ruling"] == "park" and "proposal" not in by_item[b]
    assert by_item[c]["ruling"] == "decline"
    assert all(r["by"] == "lead" and r["ruled"] for r in rulings)

    # a batch is all-or-nothing: one bad item writes nothing
    d = _item(repo, "another lag")
    before = read_ledger(Config.load(repo), repo)
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", d, "--decline", "notes:not-an-item"]) == 1
    assert read_ledger(Config.load(repo), repo) == before
    # an item without a draft cannot be ruled
    undrafted = add_manual(Config.load(repo), repo, "notes", "fresh", today="2026-12-20")["id"]
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--park", undrafted]) == 1
    # a parked item can be ruled again later; the latest ruling counts
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead", "--accept", b]) == 0
    latest = [r for r in read_ledger(Config.load(repo), repo)["rulings"] if r["item"] == b]
    assert [r["ruling"] for r in latest] == ["park", "accept"]


def test_conflicts_never_closes_without_ruling(tmp_path, make_repo, capsys):
    repo = _repo(tmp_path, make_repo)
    item = _item(repo, "add 3d extrude", verdict="conflicts", clause="anti:3d", spec="new")
    cfg = Config.load(repo)

    # nothing but a ruling closes it: refresh and later captures leave it awaiting
    assert main(["refresh", "--root", str(repo)]) == 0
    props = feedback_page_props((repo / "vizzer" / "views" / "feedback.html").read_text())
    assert item in [ruling["item"] for ruling in props["rulings"]["Awaiting ruling"]]

    # a conflicts verdict cannot be accepted into a proposal
    capsys.readouterr()
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", item]) == 1
    assert "conflicts" in capsys.readouterr().out
    assert read_ledger(cfg, repo).get("rulings", []) == []

    # parking keeps it visible as parked, not closed; declining closes it
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead", "--park", item]) == 0
    assert main(["refresh", "--root", str(repo)]) == 0
    props = feedback_page_props((repo / "vizzer" / "views" / "feedback.html").read_text())
    assert item in [ruling["item"] for ruling in props["rulings"]["Parked"]]
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead", "--decline", item]) == 0
    assert main(["refresh", "--root", str(repo)]) == 0
    props = feedback_page_props((repo / "vizzer" / "views" / "feedback.html").read_text())
    assert item not in [ruling["item"] for ruling in props["rulings"]["Awaiting ruling"]]


def test_accept_writes_proposal_not_spec_edit(tmp_path, make_repo):
    repo = _repo(tmp_path, make_repo)
    defect = _item(repo, "lag", summary="Brush trails behind the pen.")
    new_story = _item(repo, "layers", spec="new", capability="none",
                      summary="Wants named layers.")
    amendment = _item(repo, "pressure", spec="new", verdict="extends",
                      summary="Wants pressure curves.")
    spec_before = _tree_digest(repo / "product-spec")
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", defect, "--accept", new_story, "--accept", amendment]) == 0
    assert _tree_digest(repo / "product-spec") == spec_before

    found = {p["items"][0]: p for p in proposals(Config.load(repo), repo)}
    assert found[defect]["kind"] == "bug-gap"
    assert found[new_story]["kind"] == "story"
    assert found[amendment]["kind"] == "amendment"
    assert found[amendment]["capability"] == "capability:drawing"

    queue = _queue(repo)
    for proposal in found.values():
        assert proposal["id"] in queue
    assert "Brush trails behind the pen." in queue and "bug-gap" in queue
    # raw feedback text never reaches the tracked queue
    assert "pressure\n" not in queue and "lag\n" not in queue


def test_repeat_report_attaches_to_existing_proposal(tmp_path, make_repo, capsys):
    repo = _repo(tmp_path, make_repo)
    first = _item(repo, "lag on big canvas")
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead", "--accept", first]) == 0
    proposal_id = proposals(Config.load(repo), repo)[0]["id"]

    second = _item(repo, "brush is slow")
    third = _item(repo, "pen latency")
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", f"{second}={proposal_id}",
                 "--accept", f"{third}={proposal_id}"]) == 0
    found = proposals(Config.load(repo), repo)
    assert len(found) == 1
    assert found[0]["count"] == 3 and found[0]["items"] == [first, second, third]
    assert "3 reports" in _queue(repo)

    # attaching to an unknown proposal is refused
    fourth = _item(repo, "still slow")
    capsys.readouterr()
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", f"{fourth}=fp-00000000"]) == 1
    assert "fp-00000000" in capsys.readouterr().out


def test_latest_ruling_is_by_time_not_merge_order(tmp_path, make_repo):
    """A union merge can put an older ruling last; the newest ruling still wins."""
    from vizzer.feedback import ledger_path, union_feedback_ledgers
    repo = _repo(tmp_path, make_repo)
    item = _item(repo, "lag")
    cfg = Config.load(repo)
    base = read_ledger(cfg, repo)
    newer = {"item": item, "ruling": "decline", "by": "lead", "ruled": "2026-12-21T09:00:00Z"}
    older = {"item": item, "ruling": "accept", "by": "lead", "ruled": "2026-12-20T09:00:00Z",
             "proposal": "fp-0000abcd", "kind": "bug-gap"}
    merged = union_feedback_ledgers(json.dumps(dict(base, rulings=[newer])),
                                    json.dumps(dict(base, rulings=[older])))
    ledger_path(cfg, repo).write_text(merged)
    assert proposals(cfg, repo) == []


def test_attach_refuses_a_different_kind(tmp_path, make_repo, capsys):
    """Review PR #60: a new-work report cannot join a bug-gap proposal."""
    repo = _repo(tmp_path, make_repo)
    defect = _item(repo, "lag")
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead", "--accept", defect]) == 0
    target = proposals(Config.load(repo), repo)[0]["id"]
    new_work = _item(repo, "layers", spec="new", capability="none")
    capsys.readouterr()
    assert main(["feedback", "rule", "--root", str(repo), "--by", "lead",
                 "--accept", f"{new_work}={target}"]) == 1
    assert "story" in capsys.readouterr().out
    assert proposals(Config.load(repo), repo)[0]["count"] == 1


def test_same_second_rulings_resolve_the_same_on_either_side(tmp_path, make_repo):
    """Review PR #60: merge order never decides between same-second rulings."""
    from vizzer.feedback import ledger_path, union_feedback_ledgers
    repo = _repo(tmp_path, make_repo)
    item = _item(repo, "lag")
    cfg = Config.load(repo)
    base = read_ledger(cfg, repo)
    decline = {"item": item, "ruling": "decline", "by": "lead", "ruled": "2026-12-21T09:00:00Z"}
    accept = {"item": item, "ruling": "accept", "by": "lead", "ruled": "2026-12-21T09:00:00Z",
              "proposal": "fp-0000abcd", "kind": "bug-gap"}
    outcomes = []
    for ours, theirs in ((decline, accept), (accept, decline)):
        merged = union_feedback_ledgers(json.dumps(dict(base, rulings=[ours])),
                                        json.dumps(dict(base, rulings=[theirs])))
        ledger_path(cfg, repo).write_text(merged)
        outcomes.append([p["id"] for p in proposals(cfg, repo)])
    assert outcomes[0] == outcomes[1]


def test_ledger_refuses_a_ruling_without_a_draft(tmp_path, make_repo):
    """Review PR #60: a tracked ledger cannot carry a ruling for an undrafted item."""
    from vizzer.feedback import ledger_path
    repo = _repo(tmp_path, make_repo)
    cfg = Config.load(repo)
    entry = add_manual(cfg, repo, "notes", "fresh", today="2026-12-20")
    ledger = read_ledger(cfg, repo)
    ledger["rulings"] = [{"item": entry["id"], "ruling": "park", "by": "lead",
                          "ruled": "2026-12-21T09:00:00Z"}]
    ledger_path(cfg, repo).write_text(json.dumps(ledger))
    with pytest.raises(ValueError, match="draft"):
        read_ledger(cfg, repo)
