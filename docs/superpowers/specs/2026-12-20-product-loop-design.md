# Product loop: release guide, feedback ledger and friction (design)

Status: accepted 2026-12-20; stories written into the spec.
Created 2026-12-20 from an owner grill (19–20 Dec 2026) on the "release expectations view"
concept. Every decision below is an owner ruling unless marked as a deferral.

## Motivation

Ryder, 19 Dec 2026: the point is "to tell the user what to do as the capabilities approach
release, where to test, and then post release, track where the product needs to be improved
… where users are having difficulty with it", with "really any feedback … captured and weighed
against the product vision." He also asked whether vizzer can "highlight and discern patterns
where the dev gets stuck."

The source concept described one requester's request. The ruling generalises it into a loop that
runs for every project vizzer tracks (illdraw, illtool, and others).

## Overview

One spine: **stage × release → capability → evidence**.

- **Stages** are the ordered phases of the job the user does with the product (for illdraw, for
  example: sketch → refine → ink → colour → export).
- **Releases** each ship something for some or all of the stages, as horizontal slices of a user
  story map.
- **Evidence** attaches to capabilities and comes from three places: test results before release,
  user feedback after release, and development friction throughout.

## Decisions

| # | Question | Ruling |
|---|---|---|
| 1 | What is generalised | Derived from vizzer's own graph. No separate request file; capabilities are not re-typed. |
| 2 | Who the guide before release is for | The owner and testers the owner picks. An owner-side served view that uses the review launcher. A file export can come later. |
| 3 | What feedback is weighed against | A structured vision file per project (intent, users and workflows, pillars, anti-patterns, non-goals), with its path set in config. Verdicts: fits, extends, conflicts or outside, each citing a clause. The spec is the second check: which capability, and defect or new. |
| 4 | Where feedback lives | Raw text is kept in a local cache outside git. An append-only verdict ledger is kept in git and reuses the answer ledger's merge pattern. |
| 5 | Sources | GitHub issues (`gh`) and manual capture first, behind a source-adapter contract. App Store reviews and TestFlight feedback are **deferred** until the owner has a read-only App Store Connect key. Pulled on `refresh` and an optional poll; no webhooks. |
| 6 | Who rules | vizzer captures and queues with no model calls. A desktop agent drafts triage on a timer, marked *proposed*. The team or lead rules accept, park or decline. Accepted items become story **proposals**, never spec edits. A conflicts verdict never closes on its own. |
| 7 | Stage gates | Every stage stays reachable and can be discussed and evolved (owner, 20 Dec). A gate is a readiness check for the user's journey and never blocks work. Each stage has user-level exit conditions. Per release, the map shows how far a user can get end to end; the journey breaks at the first unmet stage. Later stages stay workable and are marked unreachable for that release. (This replaces the first Q7 ruling, "see it, but not start it", after stages were redefined in 10a.) |
| 8 | Cluster level | One cluster per capability name, with platform as a filter. **Shipped** as vizzer #51 ([project-cluster-level](../../../product-spec/stories/project-cluster-level.md)). |
| 9 | Where the developer gets stuck | Five signals, each measured against the project's own history: loops (same story touched in three or more sessions with no status change), dwell (in building more than twice the median for its size band), rework (two or more review rounds, a reopening or a reverted merge), waiting (blocker or owner question older than the project's median answer time), attempts (repeated failed test or build attempts, read through an adapter). Stories sharing a capability, files or failure class group into one pattern. Shown as a friction overlay. Patterns become ledger evidence that the lead rules on. |
| 10 | Stages and releases | Two lists. `render.releases` stays the shipping list; a new ordered stage list describes the user's job. |
| 10a | How they relate | A story map. A story carries `Stage:` and `Release:`. Each release is a slice across stages, and the view shows per-release coverage of each stage. |
| 11 | Dates | Each release entry can carry a target date, *proposed* until the owner or lead commits it. Test points are events ("build staged for review", recorded by the review launcher), not dates. A velocity forecast is shown beside the target and never replaces it. A release is flagged when the forecast passes a committed date. |

## Stories

Written into `product-spec/stories/` on 2026-12-20, release R2, after the
story-assessment gate. Owner rulings that day: add vizzer's Product identity,
ship in R2, split triage and friction, and stages stay reachable and
discussable (Q3 on the gate).

| Order | Story | Status |
|---|---|---|
| 1 | [Project vision file](../../../product-spec/stories/product-vision-file.md) | specced |
| 2 | [Stages and the story map](../../../product-spec/stories/stage-story-map.md) | specced |
| 3 | [Feedback capture](../../../product-spec/stories/feedback-capture.md) | specced |
| 4 | [Feedback triage drafts](../../../product-spec/stories/feedback-triage-drafts.md) | specced |
| 5 | [Feedback rulings and proposals](../../../product-spec/stories/feedback-rulings-proposals.md) | specced |
| 6 | [Feedback on the map](../../../product-spec/stories/feedback-map-counts.md) | specced |
| 7 | [Release dates and forecast](../../../product-spec/stories/release-dates-forecast.md) | specced |
| 8 | [Release guide](../../../product-spec/stories/release-guide.md) | specced |
| 9 | [Journey readiness gates](../../../product-spec/stories/journey-readiness-gates.md) | draft: reading of the Q3 answer awaits confirmation |
| 10 | [Friction signals](../../../product-spec/stories/friction-signals.md) | specced |
| 11 | [Friction patterns and overlay](../../../product-spec/stories/friction-patterns-overlay.md) | specced |

Deferred, not yet a story: App Store and TestFlight sources, waiting on a
read-only App Store Connect key and the list of live apps.

## Open items for the owner

- Confirm the reading of the Q3 answer in Journey readiness gates.
- The App Store Connect key and live apps: deferred, no action needed now.

## See also

- [Project chooses its cluster level](../../../product-spec/stories/project-cluster-level.md)
- Source concept: the owner's `release-expectations-view.md` (local file, outside the repo)
