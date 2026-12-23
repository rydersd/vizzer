# Migrate the constellation to React (tier 3 of 3)

> Status: specced
> Deps: [react-migration-interactive-views](react-migration-interactive-views.md)
> Release: R3
> Tags: views, platform, constellation, performance

## Owner intent

Ryder, 20 Dec 2026, option C: "constellation last". 21 Dec 2026, answering
question:react-migration-split: the constellation gets its own tier.

## Scope

The map canvas and its shell: rail, detail panel, filters, header and the view
switcher that hosts the tier 1 and 2 views.

## Acceptance

- The canvas drawing stays imperative inside React.
- Every interaction meets the 60 ms budget on a large project before and after,
  measured with the same script.
- Per-theme screenshot parity for the map and shell.
- Shipped Stories whose named tests check the constellation's generated HTML or
  JS strings get owner-approved amendments naming their replacement tests,
  raised in this Story's PRs.

## Named tests

- `web/tests/constellation-perf.spec.ts::interactions_within_60ms`
- `web/tests/parity.spec.ts::migrated_view_matches_per_theme` (constellation case)

## Approval

- Drafted 2026-12-21 from the owner's tiers ruling; awaiting confirmation.
- 2026-12-21 15:45: approved by Ryder in vizzer (question:migration-tier-stories, "Approve the three tiers as drafted").
- 2026-12-21 16:41: scope amended by Ryder in vizzer (question:in-app-views-tier, "With the constellation app, last (tier 3)"): this tier also takes the in-app dashboard, roadmap, features, completion and ledgers views, moved from [tier 1](react-migration-simple-views.md).
- 2026-12-22 15:15: scope amended by Ryder in vizzer (question:tier2-in-app-views, "Yes, move them to tier 3 with the constellation app"): this tier also takes the in-app velocity, journeys, structure, workstreams and reviews views, moved from [tier 2](react-migration-interactive-views.md).
