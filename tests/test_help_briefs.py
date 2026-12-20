"""Help-source briefs: product-spec/stories/help-source-briefs.md.

Briefs are deterministic, tracked source material for the product wiki.  They
are deliberately constrained to shipped behavior and private-text-free theme
labels, and a page records the exact Story and copy revisions it used.
"""
from __future__ import annotations

import json
from pathlib import Path

from vizzer.config import Config
from vizzer.feedback import add_manual, add_theme_proposal, confirm_theme


STORIES = Path("spec/drawing/epics/tools/stories")
BRIEFS = Path("vizzer/help-briefs")
WIKI = Path("wiki")


def _configure_sources(repo: Path) -> None:
    config = repo / "vizzer" / "vizzer.toml"
    config.write_text(config.read_text(encoding="utf-8") + '''

[interface_copy]
adapter = "xcstrings"
catalog_path = "Resources/Localizable.xcstrings"
confirmation_ledger_path = "vizzer/interface-copy-confirmations.json"

[activity]
path = "vizzer/active-work.json"

[[feedback_source]]
id = "notes"
adapter = "manual"
''', encoding="utf-8")


def _write_story(repo: Path, stem: str, status: str, acceptance: str) -> Path:
    path = repo / STORIES / f"{stem}.md"
    path.write_text(
        f"# Story: {stem.replace('-', ' ').title()}\n\n"
        f"> Status: {status} · Release: R3\n"
        "> Product capabilities: capability:drawing\n\n"
        "## Acceptance\n\n"
        f"- {acceptance}\n",
        encoding="utf-8",
    )
    return path


def _write_catalog(repo: Path, shipped_copy: str) -> Path:
    catalog = repo / "Resources" / "Localizable.xcstrings"
    catalog.parent.mkdir()
    catalog.write_text(json.dumps({
        "sourceLanguage": "en",
        "strings": {
            "brush.undo-boundary": {
                "comment": (
                    "story:brush-basics; kind:warning; category:drawing; "
                    "rule:drying a brush clears its undo history"
                ),
                "localizations": {
                    "en": {"stringUnit": {
                        "state": "translated", "value": shipped_copy,
                    }},
                },
            },
            "brush.planned-tip": {
                "comment": (
                    "story:brush-experiments; kind:info; category:drawing; "
                    "rule:experimental controls are not available yet"
                ),
                "localizations": {
                    "en": {"stringUnit": {
                        "state": "translated",
                        "value": "Experimental brush controls are coming soon.",
                    }},
                },
            },
        },
    }, indent=2) + "\n", encoding="utf-8")
    return catalog


def _write_question_feed(repo: Path) -> None:
    (repo / "vizzer" / "active-work.json").write_text(json.dumps({
        "schema": 1,
        "work": [],
        "questions": [{
            "id": "question:brush-guidance",
            "storyId": "story:brush-basics",
            "owner": "Ryder",
            "prompt": "Should brush guidance explain the undo boundary first?",
            "options": [
                {"id": "yes", "label": "Yes", "tradeoff": "Clearer warning."},
                {"id": "later", "label": "Later", "tradeoff": "Less initial copy."},
            ],
            "recommendation": {
                "optionId": "yes", "rationale": "It prevents surprise data loss.",
            },
            "falsifier": "Testing shows the warning blocks the common workflow.",
            "evidence": ["spec/drawing/epics/tools/stories/brush-basics.md"],
        }],
    }, indent=2) + "\n", encoding="utf-8")


def _confirm_theme(repo: Path) -> None:
    cfg = Config.load(repo)
    item = add_manual(
        cfg, repo, "notes",
        "Private customer report: strokes feel delayed after a long session.",
        today="2026-12-20",
    )["id"]
    confirmed = add_theme_proposal(
        cfg, repo, item=item, capability="capability:drawing", label="stroke latency",
        by="theme-agent", today="2026-12-20",
    )
    confirm_theme(cfg, repo, proposal_id=confirmed["id"], by="owner", today="2026-12-20")
    add_theme_proposal(
        cfg, repo, item=item, capability="capability:drawing", label="session delay",
        by="theme-agent", today="2026-12-20",
    )


def _brief_repo(tmp_path, make_repo) -> tuple[Path, Path, Path]:
    repo = make_repo(tmp_path, "mixed_proj")
    _configure_sources(repo)
    shipped = _write_story(
        repo, "brush-basics", "shipped", "Brush strokes stay editable until drying.",
    )
    _write_story(
        repo, "brush-in-progress", "building", "IN-PROGRESS-ACCEPTANCE must not publish.",
    )
    _write_story(
        repo, "brush-experiments", "specced", "PLANNED-ACCEPTANCE must not publish.",
    )
    catalog = _write_catalog(repo, "Drying this brush clears its Undo history.")
    _write_question_feed(repo)
    _confirm_theme(repo)
    return repo, shipped, catalog


def test_brief_includes_only_shipped_behavior(tmp_path, make_repo):
    """One capability brief is deterministic and excludes unshipped claims."""
    repo, _shipped, _catalog = _brief_repo(tmp_path, make_repo)

    from vizzer.help_briefs import write_briefs

    paths = write_briefs(repo)
    assert paths == [repo / BRIEFS / "drawing.md"]
    first = paths[0].read_bytes()

    # No time or nondeterministic ordering may leak into a checked-in source brief.
    assert write_briefs(repo)[0].read_bytes() == first
    brief = first.decode("utf-8")
    assert "# Help source brief: Drawing" in brief
    assert "Brush strokes stay editable until drying." in brief
    assert "Drying this brush clears its Undo history." in brief
    assert "drying a brush clears its undo history" in brief
    assert "Should brush guidance explain the undo boundary first?" in brief
    assert "stroke latency" in brief
    assert "Private customer report" not in brief
    assert "session delay" not in brief
    assert "IN-PROGRESS-ACCEPTANCE" not in brief
    assert "PLANNED-ACCEPTANCE" not in brief
    assert "Experimental brush controls are coming soon." not in brief


def test_source_change_marks_page_stale(tmp_path, make_repo, capsys):
    """Wiki provenance is per shipped Story and owned copy, not broad mtime lore."""
    repo, shipped, catalog = _brief_repo(tmp_path, make_repo)

    from vizzer.help_briefs import record_page_sources, stale_pages, write_briefs
    from vizzer.cli import main

    brief = write_briefs(repo)[0]
    page = repo / WIKI / "drawing.md"
    page.parent.mkdir()
    page.write_text("# Drawing help\n\nDraft body.\n", encoding="utf-8")
    record_page_sources(repo, page, "capability:drawing")

    recorded = page.read_text(encoding="utf-8")
    assert recorded.startswith("---\nvizzer-help-sources: {")
    assert '"schema":1' in recorded
    assert "story:brush-basics" in recorded
    assert "brush.undo-boundary" in recorded
    assert stale_pages(repo) == []

    shipped.write_text(
        shipped.read_text(encoding="utf-8") + "\nClarified shipped behavior.\n",
        encoding="utf-8",
    )
    assert stale_pages(repo) == [page]

    capsys.readouterr()
    assert main(["help", "stale", "--root", str(repo)]) == 0
    assert capsys.readouterr().out.splitlines() == ["wiki/drawing.md"]

    # Recording a fresh page revision clears this source change.
    record_page_sources(repo, page, "capability:drawing")
    assert stale_pages(repo) == []

    catalog_data = json.loads(catalog.read_text(encoding="utf-8"))
    catalog_data["strings"]["brush.undo-boundary"]["localizations"]["en"][
        "stringUnit"
    ]["value"] = "Drying this brush clears every Undo step."
    catalog.write_text(json.dumps(catalog_data, indent=2) + "\n", encoding="utf-8")
    assert stale_pages(repo) == [page]

    # An unrelated Story is not provenance for this page, even in the same tree.
    record_page_sources(repo, page, "capability:drawing")
    unrelated = repo / STORIES / "canvas-core.md"
    unrelated.write_text(
        unrelated.read_text(encoding="utf-8") + "\nUnrelated canvas clarification.\n",
        encoding="utf-8",
    )
    assert stale_pages(repo) == []
