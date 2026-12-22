from pathlib import Path
from vizzer.adapters import ledgers
from vizzer.config import Config, DEFAULTS, deep_merge

FIX = Path(__file__).parent / "fixtures" / "ledger_proj"

def test_scan_ledger():
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    res = ledgers.scan(cfg, FIX)
    [g] = res.groups
    assert g.id == "ledger:widget-refactor" and g.kind == "ledger"
    assert g.meta["goal"] == "Ship the widget refactor with zero regressions."
    assert g.meta["open_questions"] == 1
    sts = [(i.id, i.status) for i in res.items]
    assert sts == [
        ("phase:widget-refactor/01-phase-1-extract-widget-core", "shipped"),
        ("phase:widget-refactor/02-phase-2-port-call-sites", "building"),
        ("phase:widget-refactor/03-phase-3-delete-legacy-shims", "backlog"),
    ]
    assert all(i.group == "ledger:widget-refactor" for i in res.items)


def test_indented_checkboxes_are_captured(tmp_path):
    """Real ledgers nest phase checkboxes under a `- Done:` bullet; indentation must not hide them."""
    from vizzer.adapters import ledgers as led
    from vizzer.config import Config, DEFAULTS, deep_merge

    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    (d / "CONTINUITY_CLAUDE-nested.md").write_text(
        "# Continuity — nested\n\n## Goal\nShip it.\n\n## State\n"
        "- Done:\n  - [x] Phase one\n- Now: \n  - [→] Phase two\n"
        "- Remaining:\n    - [ ] Phase three\n"
    )
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    res = led.scan(cfg, tmp_path)
    assert [i.status for i in res.items] == ["shipped", "building", "backlog"]
    assert [i.title for i in res.items] == ["Phase one", "Phase two", "Phase three"]


HEADING_STYLE = """# Continuity — heading style

## Goal
Ship the pathfinder lane.

## Done

- Read the story and audit.
- Extracted the Boolean kernel.

## Now

The fourth blocker is resolved under the aligned control ruling. Evidence is being
committed before the required draft PR.

## Next

1. Commit and push the control evidence.
2. Open the required draft PR.

## Open Questions
- UNCONFIRMED: warm-gate amendment wording
"""


def test_heading_style_ledger_is_parsed(tmp_path):
    """Many real ledgers use `## Done` / `## Now` / `## Next` headings instead of checkboxes."""
    from vizzer.adapters import ledgers as led
    from vizzer.config import Config, DEFAULTS, deep_merge

    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    (d / "CONTINUITY_CODEX-headings.md").write_text(HEADING_STYLE)
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    res = led.scan(cfg, tmp_path)

    [group] = res.groups
    assert group.meta["goal"] == "Ship the pathfinder lane."
    assert group.meta["open_questions"] == 1

    statuses = [i.status for i in res.items]
    assert statuses.count("shipped") == 2      # two Done bullets
    assert statuses.count("backlog") == 2      # two numbered Next entries
    assert statuses.count("building") == 1     # prose Now becomes one active phase
    now = next(i for i in res.items if i.status == "building")
    assert now.title.startswith("The fourth blocker is resolved")


def test_checkbox_style_still_wins_when_both_present(tmp_path):
    """A ledger with real checkboxes must not also emit duplicate heading-derived items."""
    from vizzer.adapters import ledgers as led
    from vizzer.config import Config, DEFAULTS, deep_merge

    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    (d / "CONTINUITY_CLAUDE-both.md").write_text(
        "# Continuity — both\n\n## Goal\nG.\n\n## Done\n\n- [x] Phase one\n\n## Next\n\n- [ ] Phase two\n"
    )
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    res = led.scan(cfg, tmp_path)
    assert [i.title for i in res.items] == ["Phase one", "Phase two"]


PHASE_TABLE = """# CONTINUITY: ship-feature — widget

## Goal
Ship the widget.

## Current phase
**`[→] 2 — Build`**

| # | Phase | State |
|---|-------|-------|
| 1 | Plan | `[x]` |
| 2 | Build | `[→]` |
| 3 | Merge + closeout | `[ ]` |

## Open Questions
- UNCONFIRMED: nothing
"""


def test_phase_table_ledgers_are_parsed(tmp_path):
    """`/ship-feature`-style ledgers track phases in a table whose cells carry checkbox tokens."""
    from vizzer.adapters import ledgers as led
    from vizzer.config import Config, DEFAULTS, deep_merge

    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    (d / "CONTINUITY_CLAUDE-ship-widget.md").write_text(PHASE_TABLE)
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    res = led.scan(cfg, tmp_path)
    assert [i.title for i in res.items] == ["Plan", "Build", "Merge + closeout"]
    assert [i.status for i in res.items] == ["shipped", "building", "backlog"]


def test_checkbox_outside_phase_sections_does_not_hide_real_phases(tmp_path):
    """An acceptance checkbox elsewhere must not suppress heading-style phases."""
    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    (d / "CONTINUITY_CLAUDE-section-scoped.md").write_text(
        "# Continuity — section scoped\n\n"
        "## Done\n\n- Audited the parser.\n- Added regression coverage.\n\n"
        "## Now\n\nImplementing the section-scoped precedence rule.\n\n"
        "## Next\n\n1. Run focused tests.\n2. Run the full suite.\n\n"
        "## Working set\n\n- [ ] CI is green\n"
    )
    cfg = Config(data=deep_merge(
        DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}
    ))

    res = ledgers.scan(cfg, tmp_path)

    assert [item.title for item in res.items] == [
        "Audited the parser.",
        "Added regression coverage.",
        "Implementing the section-scoped precedence rule.",
        "Run focused tests.",
        "Run the full suite.",
    ]
    assert "CI is green" not in {item.title for item in res.items}


def test_unconfirmed_and_one_line_now_phases_and_long_titles(tmp_path):
    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    long = "Phase 9: " + "very long phase text " * 40
    (d / "CONTINUITY_CLAUDE-owner.md").write_text(
        "## Goal\nShip.\n\n## State\n- Done:\n  - [x] Confirmed\n  - [~] Built, unconfirmed\n"
        "- Now: [→] Current phase\n- Next: [ ] Upcoming phase\n- Remaining:\n  - [ ] " + long + "\n"
        "- Final-review fix wave (2026-10-11): [~] not a phase line\n",
        encoding="utf-8",
    )
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    res = ledgers.scan(cfg, tmp_path)
    assert [i.status for i in res.items] == [
        "shipped", "in-flight", "building", "backlog", "backlog"]
    assert res.items[2].title == "Current phase"
    assert len(res.items[4].title) <= 200 and res.items[4].title.endswith("…")
    assert all(len(i.id) < 300 for i in res.items)


def _scan_text(tmp_path, text):
    d = tmp_path / "thoughts" / "ledgers"
    d.mkdir(parents=True)
    (d / "CONTINUITY_CLAUDE-l.md").write_text(text, encoding="utf-8")
    cfg = Config(data=deep_merge(DEFAULTS, {"sources": {"ledgers": {"enabled": True}}}))
    return ledgers.scan(cfg, tmp_path)


def test_a_phase_keeps_its_id_as_its_marker_moves_from_building_to_unconfirmed_to_shipped(tmp_path):
    ids = []
    for mark in ("→", "~", "x"):
        res = _scan_text(tmp_path / mark, f"## State\n- [x] Build\n- [{mark}] Release\n- [ ] Announce\n")
        ids.append([i.id for i in res.items])
    assert ids[0] == ids[1] == ids[2] == ["phase:l/01-build", "phase:l/02-release", "phase:l/03-announce"]


def test_one_line_phases_are_numbered_apart_and_never_renumber_the_rest(tmp_path):
    res = _scan_text(tmp_path, "## State\n- [x] Build\n- Now: [→] Urgent\n- [→] Release\n- [ ] Announce\n")
    assert [(i.id, i.status) for i in res.items] == [
        ("phase:l/01-build", "shipped"),
        ("phase:l/01x01-urgent", "building"),
        ("phase:l/02-release", "building"),
        ("phase:l/03-announce", "backlog"),
    ]


def test_the_id_slug_comes_from_the_whole_title_not_the_cut_one(tmp_path):
    title = "Port" + "-" * 195 + "endpoint and a long tail " + "z" * 300
    res = _scan_text(tmp_path, f"## State\n- [ ] {title}\n")
    [item] = res.items
    assert item.id == "phase:l/01-port-endpoint-and-a-long-tail-" + "z" * 10
    assert len(item.title) == 200 and item.title.endswith("…")


def test_long_titles_sharing_a_prefix_stay_separate_items(tmp_path):
    shared = "Phase with a very long shared opening " * 8
    res = _scan_text(tmp_path, f"## State\n- [ ] {shared} alpha\n- [ ] {shared} beta\n")
    assert len({i.id for i in res.items}) == 2
    assert len({i.title for i in res.items}) == 1  # identical once bounded


def test_a_labelled_line_under_a_heading_stays_one_entry_in_written_order(tmp_path):
    res = _scan_text(tmp_path, "## Done\n\n- Build\n- Next: [ ] Deploy\n- Audit\n\n## Next\n\n- Later.\n")
    assert [(i.id, i.title, i.status) for i in res.items] == [
        ("phase:l/01-build", "Build", "shipped"),
        ("phase:l/02-deploy", "Deploy", "backlog"),
        ("phase:l/03-audit", "Audit", "shipped"),
        ("phase:l/04-later", "Later.", "backlog"),
    ]


def test_a_phase_under_a_heading_keeps_its_id_through_building_unconfirmed_and_shipped(tmp_path):
    seen = []
    for mark in ("→", "~", "x"):
        res = _scan_text(tmp_path / mark, f"## Now\n\n1. Prepare\n- [{mark}] Build\n")
        seen.append([(i.id, i.title) for i in res.items])
    assert seen[0] == seen[1] == seen[2] == [("phase:l/01-build", "Build")]


def test_an_unconfirmed_checkbox_takes_a_heading_section_over_like_any_other(tmp_path):
    res = _scan_text(tmp_path, "## Done\n\n- Plain one.\n- [~] Await review\n\n## Next\n\n- Later.\n")
    assert [(i.title, i.status) for i in res.items] == [("Await review", "in-flight"), ("Later.", "backlog")]


def test_an_unconfirmed_table_row_under_now_is_one_phase_not_two(tmp_path):
    res = _scan_text(tmp_path, "## Now\n\n| Phase | State |\n| --- | --- |\n| Wire it | `[~]` |\n")
    assert [(i.title, i.status) for i in res.items] == [("Wire it", "in-flight")]


def test_a_labelled_line_with_no_title_is_not_a_phase(tmp_path):
    res = _scan_text(tmp_path, "## State\n- Now: [→]   \n- [ ] Real phase\n")
    assert [i.title for i in res.items] == ["Real phase"]


def test_a_labelled_line_under_a_phase_heading_is_one_phase_not_two(tmp_path):
    res = _scan_text(tmp_path, "## Now\n\n- Next: [ ] Ship\n")
    assert [(i.title, i.status) for i in res.items] == [("Ship", "backlog")]


def test_an_empty_labelled_line_does_not_swallow_the_next_line(tmp_path):
    res = _scan_text(tmp_path, "## State\n- Now: [→]\n- Next: [ ] Deploy\n\n## Done\n\n- Earlier.\n")
    assert [(i.title, i.status) for i in res.items] == [("Earlier.", "shipped"), ("Deploy", "backlog")]


def test_one_line_now_is_read_when_phase_headings_exist_elsewhere(tmp_path):
    res = _scan_text(tmp_path, "## State\n- Now: [→] Build it\n- [x] Ordinary checkbox\n\n## Done\n\n- Earlier.\n")
    assert [(i.title, i.status) for i in res.items] == [
        ("Earlier.", "shipped"), ("Build it", "building")]


def test_unconfirmed_marker_in_a_phase_table(tmp_path):
    res = _scan_text(tmp_path, "## Done\n\n- Earlier.\n\n## Plan\n\n| Phase | State |\n| --- | --- |\n| Wire it | `[~]` |\n| Test it | `[ ]` |\n")
    assert [(i.title, i.status) for i in res.items] == [
        ("Earlier.", "shipped"), ("Wire it", "in-flight"), ("Test it", "backlog")]
    assert res.items[1].id == "phase:l/02-wire-it"


def test_the_ledger_table_names_the_phase_in_progress_over_one_awaiting_confirmation(tmp_path):
    from vizzer.render.ledger_table import _active_phase
    res = _scan_text(tmp_path, "## State\n- [~] Built, unconfirmed\n- [→] Current phase\n")
    assert _active_phase(res.items, Config(data=DEFAULTS)) == "Current phase"
    only = _scan_text(tmp_path.parent / "o", "## State\n- [~] Built, unconfirmed\n")
    assert _active_phase(only.items, Config(data=DEFAULTS)) == "Built, unconfirmed"
