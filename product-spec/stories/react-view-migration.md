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

<!-- vizzer:evolution-answer:af45043299e9f328c22815ff1ca5e34ec72fc6cc61dd2db0bc9c2e7ccd758da7:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:react-migration-split`
- **Answer ledger revision:** `2`
- **Question fingerprint:** `af45043299e9f328c22815ff1ca5e34ec72fc6cc61dd2db0bc9c2e7ccd758da7`
- **Accepted by:** owner at `2026-12-21T14:10:15Z`
- **Application state:** accepted; normative story/test integration pending

### Question

React view migration: the platform has shipped, so the Story's split needs your ruling. About 20 views move, simplest first, constellation last. How should they be tracked?

### Options considered

- **Keep one Story; one PR per view** (`one-story-one-pr-per-view`) — Least paperwork. The Story carries a per-view checklist and flips to shipped only when the constellation lands, so progress shows in the checklist, not in statuses.
- **One Story per view** (`story-per-view`) — Each view ships and shows on the board on its own, with its own named tests; about 20 new Stories for you to approve first.
- **Three Stories by tier (simple tables, interactive views, constellation)** (`tiers`) — A middle ground: three approvals, visible progress per tier, and the constellation's 60 ms perf gate isolated in its own Story.

### Recommendation at decision time

**tiers** — Per-view Stories are mostly ceremony for small table views, but the constellation's perf gate deserves its own Story. Default if no answer: tiers; I draft the three Stories as proposals for your approval and start no migration until you approve them.

### Owner answer

**Three Stories by tier (simple tables, interactive views, constellation) (`tiers`)** — A middle ground: three approvals, visible progress per tier, and the constellation's 60 ms perf gate isolated in its own Story.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If the simple views turn out to differ a lot in behaviour tests, per-view Stories would track them better.

### Evidence available when asked

- `product-spec/stories/react-view-migration.md:22`
- `src/vizzer/render/`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:af45043299e9f328c22815ff1ca5e34ec72fc6cc61dd2db0bc9c2e7ccd758da7:end -->
