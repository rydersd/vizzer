# Migrate existing views to the React platform

> Status: specced
> Deps: [react-view-platform](react-view-platform.md)
> Release: R3
> Tags: views, platform

## Owner intent

Ryder, 20 Dec 2026, option C: every existing view moves to the React platform,
the constellation last.

## Acceptance

- Views migrate one at a time, simplest first, constellation last. The old
  view is removed only after its behaviour tests and per-theme screenshot
  parity pass on the new one.
- The constellation keeps its canvas drawing imperative inside React and meets
  the 60 ms interaction budget before and after.
- A shipped Story whose named tests check generated HTML or JS strings gets an
  owner-approved amendment naming its replacement behaviour tests, raised when
  that view migrates.

## Proposed split

One Story per view when the platform ships (owner ruling needed).

## Named tests

- (planned) `web/tests/parity.spec.ts::migrated_view_matches_per_theme`
- (planned) `web/tests/constellation-perf.spec.ts::interactions_within_60ms`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).
