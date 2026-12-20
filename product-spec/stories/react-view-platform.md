# React view platform

> Status: specced
> Deps: []
> Release: R2
> Tags: views, platform

## Owner intent

Ryder, 20 Dec 2026: "move to react 19. c. I need to fully test what's possible
with that stack for work, so might as well." Option C: every view, including
the constellation, moves to React 19 with Base UI, shadcn/ui and TanStack.
Same look and feel.

## Acceptance

- Views build with React 19, Base UI, shadcn/ui (restyled, never default
  styling), Tailwind and TanStack Table into one prebuilt bundle per view that
  opens from disk and from `vizzer serve`. Users never need Node; contributors
  do. Versions are pinned with a lockfile and licence notices.
- `tokens.css` stays the source of truth: Tailwind and shadcn variables map to
  it, and every named theme (including Slate) renders the same as today.
- CI fails when a committed bundle does not match its source.
- Screenshot parity per theme gates each migrated view.

## Named tests

- (planned) `tests/test_web_bundles.py::test_committed_bundles_match_source`
- (planned) `web/tests/theme-tokens.test.ts::every_theme_maps_every_token`
- (planned) `web/tests/parity.spec.ts::screenshots_match_per_theme`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).
