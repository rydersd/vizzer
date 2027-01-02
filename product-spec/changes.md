# Product change register

This summarizes the integration baseline. Git retains the complete commit
history; downstream changes enter here only after comparison.

| Integrated change | Commit or PR | Contract / evidence |
| --- | --- | --- |
| Peaks: mist drifts between the peaks, with a button to turn it off | [PR #198](https://github.com/rydersd/vizzer/pull/198) | [Mist](stories/peaks-mist.md) |
| Peaks: each stone is as big as its Story | [PR #194](https://github.com/rydersd/vizzer/pull/194) | [Stones](stories/peaks-stones.md) |
| Peaks: eight sorts of stone, from thin slate to lava with pores | [PR #191](https://github.com/rydersd/vizzer/pull/191) | [Stones](stories/peaks-stones.md) |
| Peaks: a key that opens once, explains the marks, and folds into its button | [PR #190](https://github.com/rydersd/vizzer/pull/190) | [Key](stories/peaks-key.md) |
| Peaks: hiking trails join cairns and peaks, cut into the land, and color the way to what a peak needs | [PR #187](https://github.com/rydersd/vizzer/pull/187) | [Trails](stories/peaks-trails.md) |
| Peaks: a range of 1,500 Stories answers without waiting | [PR #184](https://github.com/rydersd/vizzer/pull/184) | [Large projects](stories/peaks-large-projects.md) |
| Peaks: filters, counters and search fade stones and keep them | [PR #179](https://github.com/rydersd/vizzer/pull/179) | [Filters](stories/peaks-filters.md) |
| Peaks: the list opens to epics and Stories, and a chosen peak has a bracket to each peak it needs | [PR #177](https://github.com/rydersd/vizzer/pull/177) | [List](stories/peaks-list-of-stories.md), [bracket](stories/peaks-what-a-peak-needs.md) |
| Peaks: point at a stone, open its Story, and keep its links in view | [PR #176](https://github.com/rydersd/vizzer/pull/176) | [Point](stories/peaks-point-at-a-stone.md), [open](stories/peaks-select-a-story.md) |
| Turn, tilt and zoom Peaks, and go into one peak, with the same controls as the forest | This change | [Turn and zoom the range](stories/peaks-turn-and-zoom.md) |
| Peaks: a project as cairns on mountain peaks, one more drawing in the submenu under Constellation | This change | [Peaks](stories/peaks-map.md) |
| Forest: a project as groves of trees, in a submenu under Constellation; each project opens on the view last used | This change | [Forest](stories/forest-map.md), [submenu](stories/constellation-submenu.md) |
| Slim header with waiting-work counters and folded filters | This change | [Story](stories/header-counters-and-folded-filters.md) |
| Generic reviews and developer-flow workspace | `40e98e5`, `83c66ff` | [Review guide](../wiki/guides/review-workflows.md) |
| Reusable fork semantics and perspectives | `5df6826` | [Current behavior](current-behavior.md) |
| Lazy detail and persisted developer queries | `091a2fc`, `736815f` | [Current behavior](current-behavior.md) |
| Route integrity and hosted startup repairs | [PR #3](https://github.com/rydersd/vizzer/pull/3), `46d4bde` | [Current behavior](current-behavior.md) |
| Contextual developer-flow edge labels | `29d54a0` | [Current behavior](current-behavior.md) |
| Progress pathing, owner Markdown editing and portability repairs | [PR #4](https://github.com/rydersd/vizzer/pull/4), `1d9e4e4` | [Completed Story](stories/progress-pathing-upstream-integration.md), [review](../docs/reviews/2026-09-05-upstream-integration.md) |
| Self-host product contract, documentation map, recommendations and narrow-panel filter repair | This documentation/setup change | [Setup Story](stories/self-host-documentation.md) |

| Stable local address and login startup | Local LaunchAgent plus tracked source launcher | [Startup Story](stories/stable-local-startup.md) |

| Discoverable project landing page and document reader | This repair | [Story](stories/project-landing-page.md) |

| Wiki consolidation: nine guides, concepts and historical records | Documentation migration | [Story](stories/wiki-documentation-migration.md) |
| Bounded adversarial test-review packets, durable review requests and constellation test-state presentation | This change | [Guide](../wiki/guides/adversarial-test-design.md) |
| Rolling 14-day Claude/Codex constellation trails and filterable public work logs | This change | [Completed Story](stories/session-history-upstream-integration.md) |
| Previous \| N of M \| Next across open owner questions (from illtool-standalone, owner directive 2026-09-26) | This change | [Story](stories/owner-question-prev-next-navigation.md) |
| Owner answers can be corrected, and answers to retired questions stay in the journal (from illtool-standalone) | [PR #45](https://github.com/rydersd/vizzer/pull/45) | [Story](stories/owner-answer-corrections.md) |
| One Theme selector with Matrix and Orange themes (from illtool-standalone) | [PR #45](https://github.com/rydersd/vizzer/pull/45) | [Story](stories/constellation-named-themes.md) |
| Story list ranks, multi-select and push to top (from illtool-standalone) | [PR #45](https://github.com/rydersd/vizzer/pull/45) | [Story](stories/story-list-priority.md) |
| Owner answers from two branches merge by revision (from illtool-standalone) | [PR #47](https://github.com/rydersd/vizzer/pull/47) | [Story](stories/answer-ledger-merge.md) |
| Opt-in autosync for a served checkout (from illtool-standalone) | [PR #47](https://github.com/rydersd/vizzer/pull/47) | [Story](stories/served-checkout-autosync.md) |
| Right-click menu on the map, with the whole dependency chain (from illtool-standalone) | [PR #46](https://github.com/rydersd/vizzer/pull/46) | [Story](stories/map-node-menu.md) |
| Continuity-ledger phases: long titles bounded, `[~]` read as in-flight, one-line `Now:` parsed | This change | [Story](stories/ledger-phase-titles-and-unconfirmed.md) |
| Owner questions come forward and the rest of the map fades (owner directive 2026-12-23, from a downstream project) | This change | [Story](stories/owner-question-focus.md) |
| Testing plans on owner questions, as a checklist recorded with the answer (from illtool-standalone) | [PR #48](https://github.com/rydersd/vizzer/pull/48) | [Story](stories/intake-question-navigation.md) |
| Open a review step in the project's app, and check it first, through declared programs (from illtool-standalone) | [PR #49](https://github.com/rydersd/vizzer/pull/49) | [Story](stories/intake-review-launch.md) |
| Project hub: register project folders, open each one's views from one page, refresh them when sources change | [PR #119](https://github.com/rydersd/vizzer/pull/119) | [Story](stories/project-hub.md) |
| Stories open, read and save in one reader, straight to the project's own file | This change | [Story](stories/story-read-and-edit.md) |
| One text size for every page, private theme and map label | This change | [Story](stories/text-size-everywhere.md) |
| Hub source-question inventory and validated `vizzer ask` filing | Integrated | [Story](stories/hub-lists-every-question.md), [agent guide](../wiki/guides/owner-questions.md) |
| Each project's map links back to the hub | This change | [Story](stories/back-to-all-projects.md) |
| A story's `Status:` line is read without a leading `>` | This change | [Story](stories/plain-status-line.md) |

## Next work

1. [Inventory concrete downstream changes](stories/cross-project-change-intake.md) against this baseline using exact origin commits.
2. [Improve the empty dashboard explanation](stories/dashboard-empty-state-guidance.md) so existing work does not look like a broken install.

For each import record origin repository/commit, upstream comparison, generic
behavior, acceptance evidence and integration PR. Update the current behavior
contract in the same change. A historical proposal or passing fork test alone
is not an upstream integration receipt.

## Local implementation pending commit

- [Interface copy catalogs](stories/interface-copy-many-catalogs.md): multiple Xcode String Catalogs, language coverage, local-ref snapshots and the read-only copy table.
- [Interface copy register](stories/interface-copy-register.md): append-only multi-catalog copy decisions, ordered classification rules, provenance and batch `copy set` updates.
- [Interface copy review](stories/interface-copy-review-table.md) adds served editing and bulk classification, `copy propose`, language-specific decisions, placeholder checks and stale-row comparisons. The table marks approvals still waiting for the app.
- [Applying approved copy](stories/interface-copy-apply.md) adds `copy apply --to CHECKOUT`. It previews waiting approvals and writes them to clean, tracked catalogs only with `--write`. It checks the checkout's wording and preserves catalog formatting for review in the app's pull request.
- [Interface text](stories/interface-text-view.md): the app strings page has a plain name and the same Theme menu as the map. Its address, commands and config names are unchanged.
- [User interface text](stories/user-interface-text-discussion.md) adds discussions for whole texts and individual languages, collapsible translations and links back to the map and hub. The placeholder check now recognizes percentages in prose such as “4% to 1600%”.
- [Cross-project change radar](stories/cross-project-change-radar.md): opt-in local watcher, reviewable patches and adoption observations.
