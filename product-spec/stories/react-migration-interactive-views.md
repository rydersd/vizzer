# Migrate the interactive views to React (tier 2 of 3)

> Status: specced
> Deps: [react-migration-simple-views](react-migration-simple-views.md)
> Release: R3
> Tags: views, platform

## Owner intent

Ryder, 21 Dec 2026, answering question:react-migration-split: "Three Stories by
tier (simple tables, interactive views, constellation)".

## Scope

Views with editing, filtering or live state: feedback, developer flow, and the
in-app velocity, journeys, structure, workstreams and reviews views.

## Acceptance

As in tier 1, plus: every interaction the view has today (filters, answers,
edits, live updates) has a behaviour test that drives it, and each one stays
inside the 60 ms interaction budget.

## Named tests

- `web/tests/parity.spec.ts::migrated_view_matches_per_theme` (one case per view)
- `web/tests/<view>.test.tsx` behaviour tests, named in each view's PR

## Approval

- Drafted 2026-12-21 from the owner's tiers ruling; awaiting confirmation.
- 2026-12-21 15:45: approved by Ryder in vizzer (question:migration-tier-stories, "Approve the three tiers as drafted").
- 2026-12-22 15:15: scope amended by Ryder in vizzer (question:tier2-in-app-views, "Yes, move them to tier 3 with the constellation app"): tier 2 is the two real pages (feedback and developer flow). The in-app velocity, journeys, structure, workstreams and reviews views move to [tier 3](react-migration-constellation.md).
