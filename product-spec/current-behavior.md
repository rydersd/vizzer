# Current product behavior

## Rolling agent-session history

Projects can opt into a rolling 14-day Claude and Codex history directly on
the constellation. Explicit Story touches form fading, model-colored trails;
provider, session, and length filters constrain the view, and double-clicking a
trail isolates it until the visible banner is dismissed. The existing dossier
shows attributed Markdown event context and a sticky, filterable work log.

Session discovery is local and privacy-bounded. Live linked worktrees must share
the served checkout's resolved Git common directory; removed checkouts require
an explicit configured path. The SQLite index and generated public archives live
in Vizzer's cache outside the repository, and no hidden reasoning, command
arguments, command output, or ambient app context is imported.

## Purpose and users

Vizzer gives project owners and collaborating coding agents one navigable view
of delivery work, dependencies, decisions, evidence and supporting knowledge.
It installs into downstream repositories or runs directly from this checkout.
Views derive from repository sources and explicit overlays.

## Implemented upstream baseline

Baseline: merge `1d9e4e4`, inspected 2026-09-05. Links below identify code and
verification harnesses; they are not fresh test results. Configuration examples
live in the [main guide](../README.md).

| Capability | Current contract | Implementation | Verification pointer |
| --- | --- | --- | --- |
| Portable installation | Downstream installs receive a self-contained Python engine and assets; this checkout uses its source engine directly. | [Installer](../src/vizzer/install.py) | [Tests](../tests/test_install.py) |
| Source selection | Explicit adapters ingest spec trees, ledgers, docs, TODOs and conflicts. Roles distinguish delivery from references. | [Configuration](../src/vizzer/config.py) | [Tests](../tests/test_config.py) |
| Continuity ledgers | Checkbox phases become items: titles are bounded to 200 characters, `[~]` is in-flight, and one-line `Now:`/`Next:` forms are read. | [Adapter](../src/vizzer/adapters/ledgers.py) | [Tests](../tests/test_ledgers.py), [Story](stories/ledger-phase-titles-and-unconfirmed.md) |
| Normalized graph | Stable items, groups and typed relations compose into one graph, with source precedence for competing fields. | [Model](../src/vizzer/model.py), [reconciliation](../src/vizzer/reconcile.py) | [Tests](../tests/test_model.py) |
| Living specifications | Story headers carry lifecycle/dependencies; revision and bug relations retain lineage. | [Adapter](../src/vizzer/adapters/spec_tree.py) | [Tests](../tests/test_spec_tree.py) |
| Work navigation | Constellation, roadmap, structure and searchable details share graph data and filters. Dossiers expose source. | [Views](../src/vizzer/render/constellation/views.js) | [Tests](../tests/test_render_constellation.py) |
| Constellation themes | One title-bar selector offers System, Light, Dark, Cyber, Rez, Orange and Slate, remembered locally. Every theme defines the full palette and meets the same contrast floor. | [Tokens](../src/vizzer/render/constellation/tokens.css), [preferences](../src/vizzer/render/constellation/preferences.js) | [Tests](../tests/test_constellation_appearance.py), [Story](stories/constellation-named-themes.md) |
| Private themes and fonts | `vizzer fonts install` keeps web fonts in `~/.vizzer`; themes there join the Theme menu after a refresh. Their files are copied to a `local/` folder that Git ignores, and no page contains them. | [Module](../src/vizzer/local_themes.py) | [Tests](../tests/test_local_themes.py), [Story](stories/local-themes-and-fonts.md) |
| Dashboard | Assessment portfolio lanes or configured recommendations populate the dashboard under active filters. An unranked, unrecommended backlog alone does not. | [View](../src/vizzer/render/constellation/views.js) | [Tests](../tests/test_render_dashboard.py) |
| Priority | Opt-in target-scoped recommendations use dependencies and eligibility; scores do not change lifecycle. | [Priority](../src/vizzer/priority.py) | [Configuration tests](../tests/test_config.py) |
| Assessment | Size, uncertainty, impact and coordination evidence remain distinct; named checks do not prove execution. | [Assessment](../src/vizzer/assessment.py) | [Tests](../tests/test_assessment.py) |
| Planning | Accepted overlays adjust target authority without rewriting Story status or dependency edges. | [Planning](../src/vizzer/planning.py) | [Tests](../tests/test_planning_http.py) |
| Story list priority | The left list shows planning ranks and sorts by them. On a served page, selected Stories can be pushed to the top, deferred or released as one planning revision. | [List](../src/vizzer/render/constellation/rail_priority.js), [planning](../src/vizzer/planning.py) | [Tests](../tests/test_rail_priority.py), [Story](stories/story-list-priority.md) |
| Map menu | Right-click a Story on the map to zoom to it or its group, show its whole dependency chain even through a filter, or, on a served page with planning on, push it to the top. | [Menu](../src/vizzer/render/constellation/node_menu.js) | [Tests](../tests/test_node_menu.py) |
| Owner decisions | Model-neutral answer records retain decision identity, validation and inspectable history. | [Answers](../src/vizzer/question_answers.py), [journal](../src/vizzer/decision_journal.py) | [Tests](../tests/test_question_answers.py) |
| Corrected and historical answers | A served correction appends a superseding ledger entry and one story event; earlier answers stay verbatim. Answers whose question was reworded or left the feed are listed as historical in the decision journal, or named in a warning when their story is gone. | [Answers](../src/vizzer/question_answers.py), [journal view](../src/vizzer/render/decision_journal.py) | [Tests](../tests/test_answer_correction.py), [Story](stories/owner-answer-corrections.md) |
| Testing plans on questions | A question may carry a `testingPlan`. The card shows it as a checklist and the answer, or its correction, records the included cases. Checking a case never answers the question and never records a test result. | [Answers](../src/vizzer/question_answers.py), [card](../src/vizzer/render/constellation/questions.js) | [Tests](../tests/test_review_plans.py), [Story](stories/intake-question-navigation.md) |
| Answer ledger merges | After `answers install-merge`, Git unions two branches' answer ledgers by revision and stops when one revision holds different answers. | [Merge](../src/vizzer/answer_merge.py) | [Tests](../tests/test_autosync.py), [Story](stories/answer-ledger-merge.md) |
| Served checkout autosync | Opt-in. `autosync` merges the upstream branch and refreshes the views only when no local file, staged change or Git operation is at risk; otherwise it changes nothing and records why. | [Autosync](../src/vizzer/autosync.py) | [Tests](../tests/test_autosync.py), [Story](stories/served-checkout-autosync.md) |
| Owner question navigation | With two or more open owner questions, the served dossier pins Previous \| "N of M" \| Next above the title; it steps across stories in graph order, keeps drafts, does not wrap, hides for one question and in file://, and moves on after answers are provided. | [Navigator](../src/vizzer/render/constellation/question_navigation.js) | [Tests](../tests/test_question_navigation.py), [Story](stories/owner-question-prev-next-navigation.md) |
| Cross-project owner question queue | The hub lists every unanswered source question, including malformed, historical and linked-worktree-only entries with the reason they were hidden. `vizzer ask` validates and atomically files a question in the registered main checkout. | [Reader](../src/vizzer/hub_questions.py), [command](../src/vizzer/ask.py), [guide](../wiki/guides/owner-questions.md) | [Focused tests](../tests/test_hub_questions.py), [command test](../tests/test_ask.py), [Story](stories/hub-lists-every-question.md) |
| Discussions | Repo-local queues record requests and provider lanes; providers are not decision authority. | [Queue](../src/vizzer/discussion_queue.py) | [Tests](../tests/test_discussion_queue.py) |
| Concurrent work | Workstreams and activity expose ownership and freshness, not independent proof of completion. | [Workstreams](../src/vizzer/workstreams.py), [activity](../src/vizzer/activity.py) | [Tests](../tests/test_workstreams.py) |
| Reviews | Generic review contracts/adapters expose scoped review states and evidence. | [Service](../src/vizzer/review_service.py) | [Tests](../tests/test_review_service.py), [guide](../wiki/guides/review-workflows.md) |
| Review launch and pre-check | Opt-in. A declared program opens a review step on a staged copy of its fixture, or checks it and records an agent run. Copies are removed only when nothing holds them; gaps are never recorded as a pass. | [Launch](../src/vizzer/review_launch.py), [pre-check](../src/vizzer/review_preverify.py), [runner](../src/vizzer/review_operations.py) | [Tests](../tests/test_review_launch.py), [Story](stories/intake-review-launch.md) |
| Adversarial test review | Complex, end-to-end, performance, mutation and other high-impact tests use bounded design packets, independent verdicts and durable provider-routed requests. Constellation dossiers expose risk, execution state, outcomes, challenges and improvement opportunities. | [Queue](../src/vizzer/discussion_queue.py), [constellation](../src/vizzer/render/constellation.py) | [Packet tests](../tests/test_test_review_packets.py), [queue tests](../tests/test_discussion_queue.py), [guide](../wiki/guides/adversarial-test-design.md) |
| Developer graph | Optional 2D graph supports query-backed materialization, lazy detail and persisted views. | [Store](../src/vizzer/developer_store.py), [queries](../src/vizzer/developer_query.py) | [Store tests](../tests/test_developer_store.py), [query tests](../tests/test_developer_query.py) |
| Route integrity | Developer-flow routes remain attached across layout changes; malformed composed coordinates are rejected. | [Render sources](../src/vizzer/render) | [Tests](../tests/test_developer_flow.py) |
| Story reading and editing | A story opens in one full-page reader and is edited there. Save writes the story's own file and keeps the text it replaced; a file that changed meanwhile is never overwritten. | [Edits](../src/vizzer/story_edits.py), [reader](../src/vizzer/render/constellation/story_reader.js) | [Tests](../tests/test_story_edits.py), [HTTP tests](../tests/test_story_edits_http.py), [Story](stories/story-read-and-edit.md) |
| Text size | One choice scales the text of every page, private theme and map label. | [Scale](../src/vizzer/render/type_scale.py) | [Tests](../tests/test_type_scale.py), [Story](stories/text-size-everywhere.md) |
| User interface text | Opt-in Xcode String Catalog inventories show source text, notes, translations, missing languages, ownership and change flags across one or many apps. Multi-catalog projects can record append-only ownership and classification decisions, with ordered rules and provenance. Catalogs may be read from a local Git ref without fetching. The served table edits fields in bulk and takes per-form proposals, approvals and returns with reasons. Changes to the source or translation reopen review. Only configured reviewers can decide. Anyone can flag a text or translation, answer or close a discussion without affecting approvals. The table filters open discussions by topic or language and expands flagged translations in the editor. Values the app fills in are shown as “text” and “number”; the boxes to type in keep the format codes. The page leaves catalogs untouched. The CLI can propose and preview waiting approvals with `copy apply --to CHECKOUT`. Adding `--write` updates clean, tracked catalogs after checking the existing wording and the English each translation was approved for. | [Reader](../src/vizzer/copy_inventory.py), [register](../src/vizzer/copy_register.py), [apply](../src/vizzer/copy_apply.py), [view](../web/src/views/copy/copy.tsx) | [Catalog tests](../tests/test_copy_catalogs.py), [register tests](../tests/test_copy_register.py), [catalogs](stories/interface-copy-many-catalogs.md), [review](stories/interface-copy-review-table.md), [apply](stories/interface-copy-apply.md), [apply tests](../tests/test_copy_apply.py), [API tests](../tests/test_copy_review.py), [page tests](../web/tests/copy-review.spec.ts), [discussions](stories/user-interface-text-discussion.md), [discussion tests](../tests/test_copy_discussion.py), [editor tests](../web/tests/copy-discussion.spec.ts), [readable values](stories/readable-values-in-interface-text.md), [value tests](../web/tests/copy-slots.test.tsx) |
| Progress playback | Recordings use configured output paths. Playback, editor assets, tag colors and optional login-service operation have a dedicated guide. | [Evolution](../src/vizzer/evolution.py) | [Tests](../tests/test_evolution.py), [guide](../wiki/guides/progress-pathing.md) |
| Exports | Markdown views and machine-readable manifests regenerate from the graph rather than becoming independent authority. | [Renderers](../src/vizzer/render) | [Tests](../tests/test_render_ledger_manifest.py) |
| Local serving | Loopback serving supports configured ports and identity checks; restart after code/config changes. | [CLI](../src/vizzer/cli.py), [startup](../src/vizzer/startup.py) | [Tests](../tests/test_startup.py), [identity tests](../tests/test_render_identity.py) |
| Archiving | Archiving is opt-in and adapter-scoped. | [Guide](../README.md#archiving-opt-in-off-by-default) | [CLI tests](../tests/test_cli.py) |

## Drawings of a project's stories

In the Views menu, Constellation lists the ways to draw a project: Map and Forest. The button names the one in use.
Changing the drawing keeps the selected story, its panel, the search, the filters and the theme. A project opens on the
view last used for it in that browser; a link to a story opens the map and changes nothing that is remembered. See
[the submenu Story](stories/constellation-submenu.md).

The forest (`#forest`) draws each capability as a numbered grove, each epic as a tree and each delivery story as a leaf:
filled when finished, an outline when open, a dotted bud when it waits for something unfinished. Below the map a text
names the barest grove. **New land** and **New trees** give another drawing and are kept for the project in that
browser. While the forest is open, its list takes the place of the story list, and the active-work box is hidden. The
view cannot be turned, and leaves cannot be opened, until the next Stories of
[the forest epic](stories/forest-view.md). See [the forest Story](stories/forest-map.md).

Peaks (`#peaks`) draws each capability as a numbered mountain peak, higher the more stories it has, each epic as a cairn on
it and each delivery story as a stone: a thick outline when finished, a dotted one when not, with unfinished stones towards
the top and what a story needs below it. A text names the peak with the most left. **New land** and **New stones** give
another drawing and are kept for the project in that browser. The range turns, tilts and zooms with the mouse, trackpad,
fingers and keys of the forest, about the stone of the selected story or else the middle of what is shown. A number on the
land or a row in the list goes into that peak; **Whole range** or Escape leaves it. Pointing at a
stone names its story and what that needs; clicking or tapping it opens the story, whose links then stay drawn. The chosen
peak opens in the list to its epics and stories, with a bracket to each peak it needs. Filters, counters and search fade
stones and never remove them. There is no key yet. See [reading the peaks](stories/peaks-read.md) and
[the Peaks Story](stories/peaks-map.md).

## Self-hosting acceptance contract

- A clone can run documented refresh/check/serve commands without a second engine.
- Specs, wiki and docs appear as references; only current Stories count as delivery.
- Default dashboard offers a concrete next action.
- Source changes appear after refresh/reload; code/config changes require restart.
- Fixtures, generated output and historical ledger tasks do not inflate counts.
- Git contains authored sources/setup; generated views and runtime state stay ignored.

## Self-host usability repair — 2026-09-05

Filter groups now wrap without shrinking away, and routed content starts below
the measured header/search area. This makes References usable in the narrow
Codex panel. The source-map and this repair are captured in the
[setup Story](stories/self-host-documentation.md).

## Local availability — 2026-09-05

This Mac runs the source checkout at `http://127.0.0.1:8480/constellation.html#dashboard`
using a login LaunchAgent with refresh-before-serve and restart-on-exit. See the
[startup Story](stories/stable-local-startup.md) and [operating instructions](../vizzer/README.md).
This is local availability after login; it is not a public deployment.

## Project landing page

Configured `render.project_documents` references appear as persistent dashboard
shortcuts, alongside a filtered work register. Reference dossiers open the full
Markdown document. [Landing-page Story](stories/project-landing-page.md).

## Knowledge organization

The wiki owns maintained guides, design concepts and dated learning records.
Docs retains raw evidence and historical execution plans. Compatibility
forwarding pages are excluded from the graph. See the
[documentation map](../wiki/documentation-map.md).

## Limits and open work

The opt-in [change radar](../wiki/guides/change-radar.md) watches registered local
engine copies, records content-addressed differences, and exports reviewable patches.
It does not pull projects or prove semantic fork parity. [Intake](stories/cross-project-change-intake.md) must compare exact
origin commits with upstream. Historical wiki goals predate some integrations.
[Empty-state guidance](stories/dashboard-empty-state-guidance.md) is a proposed
product improvement; configuring recommendations fixes this installation's
empty dashboard but does not change the generic UI behavior.

## Capability planning chat — local candidate, 2026-09-13

Configured planning areas open Overview & plans and Chat in the constellation
sidebar. Authored area purpose/plans and attributed messages live under
`product-spec/planning/areas/`; model work is picked up by the configured Codex
desktop timer, not the Vizzer server. See
[capability planning chat](stories/capability-planning-chat.md) for scope and evidence.
IllTool Foundation is explicitly staged locally until canonical coordination clears.
