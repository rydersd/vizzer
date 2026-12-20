# Project vision file

> Status: shipped
> Deps: []
> Release: R2
> Tags: product-loop, configuration, vision

## Owner intent

Ryder, 19 Dec 2026: "really any feedback should be captured and weighed against
the product vision." Today the vision is a free-text paragraph in one project
(illtool's CLAUDE.md `## Product identity`) and absent in illdraw and vizzer, so
a verdict has nothing specific to cite. Owner ruling (grill Q3): a structured
vision file per project, which vizzer reads.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- A project names its vision file in config (for example
  `[vision] path = "product-spec/vision.md"`). The file has fixed sections:
  intent (one line), users and workflows, pillars, anti-patterns, non-goals.
- Each pillar, anti-pattern and non-goal has a stable id that verdicts cite
  (for example `pillar:limited-palette`). Ids are unique within the file; a
  duplicate is reported by `check` with both locations.
- Sections are level-2 headings with fixed names (`## Intent`, `## Users and
  workflows`, `## Pillars`, `## Anti-patterns`, `## Non-goals`); each clause is
  a list item starting with its id in backticks.
- `check` warns, naming the path, when the setting points at a missing file or
  a file missing a required section. A project with no setting gets no warning
  and no change.
- The served view shows the vision on its own surface, read-only.
- illtool's file is seeded from its CLAUDE.md Product identity paragraph, and
  that section then points at the file so there is one source (done in an
  illtool PR, not here).

## Not included

Verdicts themselves ([Feedback triage drafts](feedback-triage-drafts.md)).
Editing the vision from the served view.

## Named tests

- `tests/test_vision_file.py::test_sections_and_clause_ids_parse`
- `tests/test_vision_file.py::test_missing_file_or_section_warns_with_path`
- `tests/test_vision_file.py::test_no_setting_no_warning_no_change`
- `tests/test_vision_file.py::test_duplicate_clause_id_warns`
- `tests/test_vision_file.py::test_vision_view_renders_read_only`
- `tests/test_vision_file.py::test_unknown_heading_ends_the_section_above`
- `tests/test_vision_file.py::test_fenced_headings_ignored_and_repeated_section_warns`
- `tests/test_vision_file.py::test_nested_bullets_are_not_clauses`

## Validation — 2026-12-20

All eight pass. The first five were committed failing before the code existed;
the sixth was added in review and fails against the first implementation,
which let an unrecognised `##` heading run into the section above it. The
last two come from the PR #56 review: fenced `##` lines are ignored, a repeated
section is reported, and nested bullets are not clauses.

Known limit (review, not fixed): the intent is the first non-blank line under
`## Intent`, so a leading HTML comment would be read as the intent.
`check` prints vision warnings and never changes its exit code. illtool's
vision file is seeded in an illtool PR, not here.
