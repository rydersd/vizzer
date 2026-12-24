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
- 2026-12-21 16:41: scope amended by Ryder in vizzer (question:in-app-views-tier, "With the constellation app, last (tier 3)"): tier 1 is the four real pages (release guide, radar, story map, agent operations). The in-app dashboard, roadmap, features, completion and ledgers views move to [tier 3](react-migration-constellation.md).

<!-- vizzer:evolution-not-recorded:9018659fff656ae6261a9ea7c080bd3680761898d78f25080e71ba2ed6f2d868:begin -->
## Not recorded — interrupted owner answer

- **Question ID:** `question:in-app-views-tier`
- **Attempted at:** `2026-12-21T16:41:25Z`
- **Attempted answer:** **With the constellation app, last (tier 3) (`with-constellation`)** — Tier 1 shrinks to the four real pages (release guide, radar, story map, agent operations) and can finish this week; those five screens wait for the constellation migration.

This answer was written to the story but never reached the answer ledger (the serve stopped between the two writes), so it is not a decision. The recorded answer is the evolution event that follows.
<!-- vizzer:evolution-not-recorded:9018659fff656ae6261a9ea7c080bd3680761898d78f25080e71ba2ed6f2d868:end -->

<!-- vizzer:evolution-answer:9018659fff656ae6261a9ea7c080bd3680761898d78f25080e71ba2ed6f2d868:begin -->
## Evolution event — owner decision 2026-12-24

- **Question ID:** `question:in-app-views-tier`
- **Answer ledger revision:** `9`
- **Question fingerprint:** `9018659fff656ae6261a9ea7c080bd3680761898d78f25080e71ba2ed6f2d868`
- **Accepted by:** owner at `2026-12-24T06:07:02Z`
- **Application state:** accepted; normative story/test integration pending

### Question

The simple-views Story lists the dashboard, roadmap, features, completion and ledgers views. Those exist only as Markdown exports plus screens inside the constellation app; none is its own page. Where should they move to React?

### Options considered

- **With the constellation app, last (tier 3)** (`with-constellation`) — Tier 1 shrinks to the four real pages (release guide, radar, story map, agent operations) and can finish this week; those five screens wait for the constellation migration.
- **Now, as React pieces inside the constellation app** (`islands-now`) — They move sooner, but the old app hosts React screens for a while (two systems side by side) and each needs its own parity check inside the app.
- **As new standalone pages** (`standalone-pages`) — Adds five new pages that don't exist today; more surface to keep, and it changes the product rather than migrating it.

### Recommendation at decision time

**with-constellation** — They are part of the constellation app, and you ruled constellation goes last. Default if no answer: tier 1 is the four real pages; the five screens wait for tier 3.

### Owner answer

**With the constellation app, last (tier 3) (`with-constellation`)** — Tier 1 shrinks to the four real pages (release guide, radar, story map, agent operations) and can finish this week; those five screens wait for the constellation migration.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If any of the five already renders its own HTML page, it belongs in tier 1 regardless.

### Evidence available when asked

- `src/vizzer/render/dashboard.py`
- `src/vizzer/render/completion_sheet.py`
- `src/vizzer/render/roadmap.py`
- `src/vizzer/render/feature_index.py`
- `src/vizzer/render/ledger_table.py`
- `product-spec/stories/react-migration-simple-views.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:9018659fff656ae6261a9ea7c080bd3680761898d78f25080e71ba2ed6f2d868:end -->
