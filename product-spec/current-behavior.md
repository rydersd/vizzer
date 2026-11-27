# Current product behavior

## Rolling agent-session history

Projects can opt into a rolling three-day Claude and Codex history directly on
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
| Normalized graph | Stable items, groups and typed relations compose into one graph, with source precedence for competing fields. | [Model](../src/vizzer/model.py), [reconciliation](../src/vizzer/reconcile.py) | [Tests](../tests/test_model.py) |
| Living specifications | Story headers carry lifecycle/dependencies; revision and bug relations retain lineage. | [Adapter](../src/vizzer/adapters/spec_tree.py) | [Tests](../tests/test_spec_tree.py) |
| Work navigation | Constellation, roadmap, structure and searchable details share graph data and filters. Dossiers expose source. | [Views](../src/vizzer/render/constellation/views.js) | [Tests](../tests/test_render_constellation.py) |
| Dashboard | Assessment portfolio lanes or configured recommendations populate the dashboard under active filters. An unranked, unrecommended backlog alone does not. | [View](../src/vizzer/render/constellation/views.js) | [Tests](../tests/test_render_dashboard.py) |
| Priority | Opt-in target-scoped recommendations use dependencies and eligibility; scores do not change lifecycle. | [Priority](../src/vizzer/priority.py) | [Configuration tests](../tests/test_config.py) |
| Assessment | Size, uncertainty, impact and coordination evidence remain distinct; named checks do not prove execution. | [Assessment](../src/vizzer/assessment.py) | [Tests](../tests/test_assessment.py) |
| Planning | Accepted overlays adjust target authority without rewriting Story status or dependency edges. | [Planning](../src/vizzer/planning.py) | [Tests](../tests/test_planning_http.py) |
| Owner decisions | Model-neutral answer records retain decision identity, validation and inspectable history. | [Answers](../src/vizzer/question_answers.py), [journal](../src/vizzer/decision_journal.py) | [Tests](../tests/test_question_answers.py) |
| Owner question navigation | With two or more open owner questions, the served dossier pins Previous \| "N of M" \| Next above the title; it steps across stories in graph order, keeps drafts, does not wrap, hides for one question and in file://, and moves on after answers are provided. | [Navigator](../src/vizzer/render/constellation/question_navigation.js) | [Tests](../tests/test_question_navigation.py), [Story](stories/owner-question-prev-next-navigation.md) |
| Discussions | Repo-local queues record requests and provider lanes; providers are not decision authority. | [Queue](../src/vizzer/discussion_queue.py) | [Tests](../tests/test_discussion_queue.py) |
| Concurrent work | Workstreams and activity expose ownership and freshness, not independent proof of completion. | [Workstreams](../src/vizzer/workstreams.py), [activity](../src/vizzer/activity.py) | [Tests](../tests/test_workstreams.py) |
| Reviews | Generic review contracts/adapters expose scoped review states and evidence. | [Service](../src/vizzer/review_service.py) | [Tests](../tests/test_review_service.py), [guide](../wiki/guides/review-workflows.md) |
| Adversarial test review | Complex, end-to-end, performance, mutation and other high-impact tests use bounded design packets, independent verdicts and durable provider-routed requests. Constellation dossiers expose risk, execution state, outcomes, challenges and improvement opportunities. | [Queue](../src/vizzer/discussion_queue.py), [constellation](../src/vizzer/render/constellation.py) | [Packet tests](../tests/test_test_review_packets.py), [queue tests](../tests/test_discussion_queue.py), [guide](../wiki/guides/adversarial-test-design.md) |
| Developer graph | Optional 2D graph supports query-backed materialization, lazy detail and persisted views. | [Store](../src/vizzer/developer_store.py), [queries](../src/vizzer/developer_query.py) | [Store tests](../tests/test_developer_store.py), [query tests](../tests/test_developer_query.py) |
| Route integrity | Developer-flow routes remain attached across layout changes; malformed composed coordinates are rejected. | [Render sources](../src/vizzer/render) | [Tests](../tests/test_developer_flow.py) |
| Owner Markdown edits | Source-preserving Story edits use revision conflicts; newly refreshed Stories use current graph lookup. | [Edits](../src/vizzer/story_edits.py) | [HTTP tests](../tests/test_story_edits_http.py), [review](../docs/reviews/2026-09-05-upstream-integration.md) |
| Progress playback | Recordings use configured output paths. Playback, editor assets, tag colors and optional login-service operation have a dedicated guide. | [Evolution](../src/vizzer/evolution.py) | [Tests](../tests/test_evolution.py), [guide](../wiki/guides/progress-pathing.md) |
| Exports | Markdown views and machine-readable manifests regenerate from the graph rather than becoming independent authority. | [Renderers](../src/vizzer/render) | [Tests](../tests/test_render_ledger_manifest.py) |
| Local serving | Loopback serving supports configured ports and identity checks; restart after code/config changes. | [CLI](../src/vizzer/cli.py), [startup](../src/vizzer/startup.py) | [Tests](../tests/test_startup.py), [identity tests](../tests/test_render_identity.py) |
| Archiving | Archiving is opt-in and adapter-scoped. | [Guide](../README.md#archiving-opt-in-off-by-default) | [CLI tests](../tests/test_cli.py) |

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

## Story graph

Status: specced, not implemented. Nothing in this section exists in the product yet; it records the contract the work will deliver.

A project that opts in with a `[story_graph]` section gains a branching-timeline view of a fiction project: movements, scenes, beats, shots and angles, each node with five content folders (story, script, images, vo+sounds, notes), alternates, agent-written summaries, thumbnails and keyboard navigation. Story nodes are a separate data set from the work graph. The authored `graph.json` is the file contract illmater will read: see the [file contract](../docs/story-graph-contract.md) and the [design](../docs/superpowers/specs/2026-11-26-story-graph-design.md).

Stories: [store](stories/story-graph-store.md), [wiki seed](stories/story-graph-seed.md) ([original changed](stories/story-graph-original-changed.md), [wiki says](stories/story-graph-wiki-says.md)), [view](stories/story-graph-view.md) ([story-only shell](stories/story-graph-story-only-shell.md)), [editing](stories/story-graph-editing.md) ([drag](stories/story-graph-editing-drag.md), [wire](stories/story-graph-editing-wire.md), [add and delete](stories/story-graph-editing-add-delete.md), [undo](stories/story-graph-editing-undo.md)), [rename](stories/story-graph-rename.md), [alternates](stories/story-graph-alternates.md), [node folders and panels](stories/story-graph-node-folders.md) ([panels](stories/story-graph-node-panels.md), [image picking](stories/story-graph-image-picking.md), [notes](stories/story-graph-notes.md), [sounds](stories/story-graph-sounds.md)), [summaries](stories/story-graph-summaries.md), [keyboard](stories/story-graph-keyboard.md).
