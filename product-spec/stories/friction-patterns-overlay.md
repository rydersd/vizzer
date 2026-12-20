# Friction patterns and overlay

> Status: shipped
> Deps: [friction-signals](friction-signals.md), [feedback-rulings-proposals](feedback-rulings-proposals.md)
> Release: R2
> Tags: product-loop, friction, constellation

## Owner intent

Ruling (grill Q9 = A): signals group into patterns, shown as an overlay, and
the lead rules on each pattern. Split from the original friction story on owner
ruling, 2026-12-20.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- Stories sharing a capability, files or failure class group into one pattern,
  which names its signals and Stories.
- A friction overlay on the map highlights Stories and capabilities in a
  pattern; it is off by default.
- Each pattern is written to the ledger as evidence and ruled through
  [Feedback rulings and proposals](feedback-rulings-proposals.md). An accepted
  pattern becomes a spike or split proposal. vizzer files nothing on its own.

## Named tests

- `tests/test_friction_patterns.py::test_shared_capability_groups_one_pattern`
- `tests/test_friction_patterns.py::test_shared_files_or_failure_class_groups_one_pattern`
- `tests/test_friction_patterns.py::test_overlay_off_by_default`
- `tests/test_friction_patterns.py::test_pattern_waits_for_ruling`

## Validation

- 2026-12-20: the four named tests pass, alongside the friction, feedback, constellation-appearance and CLI tests (117 passed on Python 3.9).
- 2026-12-20: Pattern evidence is second-precision UTC and ordered by stamp, then append position.
- 2026-12-20: Accepted pattern proposals use the newest evidence visible at their ruling; active changed evidence awaits another ruling.
- 2026-12-20: Dissolved patterns are retired from the overlay and cannot be accepted, while park and decline remain available.
- 2026-12-20: A refresh stages merge evidence before deriving file-based friction patterns.
- 2026-12-20: Feedback ledgers with patterns use schema 2, while schema 1 rejects a patterns section.
- 2026-12-20: Pattern rulings bind to a fingerprint of the exact evidence record they saw, including records created in the same second.
- 2026-12-20: Unavailable friction signals preserve affected active patterns until their inputs are computable again.
- Patterns are stored in their own `patterns` section of the feedback ledger, not as drafts. Drafts require a vision clause, and a pattern is evidence from friction signals rather than from a report. A ruling on a pattern id creates a proposal of the kind the pattern proposes: `split` when at least half its Stories show dwell, otherwise `spike`.
- The constellation overlay starts off; the Friction button (`aria-pressed="false"`) marks pattern Stories and capability regions only while it is on.
