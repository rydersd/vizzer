# Feedback on the map

> Status: specced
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

- (planned) `tests/test_feedback_map.py::test_counts_by_ruled_verdict_ignore_proposed`
- (planned) `tests/test_feedback_map.py::test_no_feedback_shows_no_badge`
