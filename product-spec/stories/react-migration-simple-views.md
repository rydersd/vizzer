# Migrate the simple views to React (tier 1 of 3)

> Status: specced
> Deps: [react-view-platform](react-view-platform.md), [react-view-migration](react-view-migration.md)
> Release: R3
> Tags: views, platform

## Owner intent

Ryder, 21 Dec 2026, answering question:react-migration-split in vizzer: "Three
Stories by tier (simple tables, interactive views, constellation)". Then: "start
migrating the existing views" and "use an agent team for the migration".

## Scope

Read-only pages and tables: release guide, radar, story map, agent operations,
and the in-app dashboard, roadmap, features, completion and ledgers views.
(Vision and copy already moved with the platform.)

## Acceptance

The parent Story's acceptance, per view: per-theme screenshot parity against
today's page on the same fixture, behaviour tests for everything the page
shows or does, and today's Python tests still passing. A test that pins legacy
HTML strings keeps passing against the kept legacy renderer, and is listed for
an owner-approved amendment rather than edited.

## Named tests

- `web/tests/parity.spec.ts::migrated_view_matches_per_theme` (one case per view)
- `web/tests/<view>.test.tsx` behaviour tests, named in each view's PR

## Approval

- Drafted 2026-12-21 from the owner's tiers ruling; awaiting confirmation. Work
  on release guide, radar and story map started the same day on the owner's
  "start migrating" instruction.
- 2026-12-21 15:45: approved by Ryder in vizzer (question:migration-tier-stories, "Approve the three tiers as drafted").
