# Feedback on the map

> Status: shipped
> Deps: [feedback-rulings-proposals](feedback-rulings-proposals.md)
> Release: R2
> Tags: product-loop, feedback, constellation

## Owner intent

Ryder, 19 Dec 2026: track "where users are having difficulty with it." Split
from the original triage story on owner ruling, 2026-12-20.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- Each capability on the map shows its feedback count by ruled verdict, so the
  places users struggle are visible.
- Unruled drafts are shown separately as proposed and never counted as verdicts.
- A capability with no feedback shows nothing, not a zero badge.

## Named tests

- `tests/test_feedback_map.py::test_counts_by_ruled_verdict_ignore_proposed`
- `tests/test_feedback_map.py::test_no_feedback_shows_no_badge`
- `tests/test_feedback_map.py::test_project_without_feedback_has_empty_map_data`

## Validation — 2026-12-20

All three pass; the first two were committed failing before the code existed.
The map is the constellation's capability rail: each capability's summary row
gets a line such as `Feedback: 2 fits · 1 conflicts · 2 proposed`. Ruled items
(any latest ruling) count under their latest draft's verdict; drafted, unruled
items count only as proposed. Items drafted against no capability are not on
the map. The counts reach the page as `DATA.feedback`, keyed by capability tail;
the badge text comes from `feedbackBadgeText` in `filters.js`, run in Node by
the tests. Seeing the badge in a served browser page is on the owner's test list.
