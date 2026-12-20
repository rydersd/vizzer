# Friction patterns and overlay

> Status: specced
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

- (planned) `tests/test_friction_patterns.py::test_shared_capability_groups_one_pattern`
- (planned) `tests/test_friction_patterns.py::test_shared_files_or_failure_class_groups_one_pattern`
- (planned) `tests/test_friction_patterns.py::test_overlay_off_by_default`
- (planned) `tests/test_friction_patterns.py::test_pattern_waits_for_ruling`
