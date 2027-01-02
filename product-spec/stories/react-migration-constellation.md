# Migrate the constellation to React (tier 3 of 3)

> Status: shipped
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

<!-- vizzer:evolution-answer:844c1f80fa7a6415c22d622deebd96fa35efa5d1401c08513b64421436d80be7:begin -->
## Evolution event — owner decision 2026-12-24

- **Question ID:** `question:react-map-replacement-tests`
- **Answer ledger revision:** `16`
- **Question fingerprint:** `844c1f80fa7a6415c22d622deebd96fa35efa5d1401c08513b64421436d80be7`
- **Accepted by:** owner at `2026-12-24T15:22:41Z`
- **Application state:** accepted; normative story/test integration pending

### Question

Moving the map page to React: 11 finished Stories name 32 tests that read the old page's code, so those tests stop working when that part moves. May each Story get a dated note naming the browser test that takes over, in the same pull request that moves the part? The Stories: named themes (13 tests), LocalCluster strip (5), question previous/next (4), journey maps (2), project cluster level (2), and one each for ordered stage layout, private themes, map node menu, answer corrections, friction overlay and story list priority. What each Story promises does not change. The first slice (dashboard, velocity, roadmap, structure, features, completion, workstreams, ledgers) touches none of them and is going ahead.

### Options considered

- **Approve all 11 now** (`approve-all`) — Each slice swaps its own tests and adds the note; the new test must pass on the old page first, so it checks the same thing.
- **Ask me for each slice** (`approve-per-slice`) — You see each list of replacements before it merges; four more questions, and each slice waits for you.
- **Keep the old tests working** (`keep-old-tests`) — The old page code has to stay beside the new one, so the migration never finishes.

### Recommendation at decision time

**approve-all** — The replacement is run against the old page before anything moves, which proves it checks the same behaviour. Default if no answer: slices that touch these Stories are built but not merged.

### Owner answer

**Approve all 11 now (`approve-all`)** — Each slice swaps its own tests and adds the note; the new test must pass on the old page first, so it checks the same thing.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If a replacement test passes on the new page but would have failed on the old one, the swaps need your review one by one.

### Evidence available when asked

- `product-spec/stories/react-migration-constellation.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:844c1f80fa7a6415c22d622deebd96fa35efa5d1401c08513b64421436d80be7:end -->
