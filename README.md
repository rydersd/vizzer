# vizzer

Turn whatever your project uses to track work — spec trees, continuity ledgers,
loose docs, TODO lists — into **one normalized work graph** and a set of
regenerable views: a dependency-ordered roadmap, a searchable feature index, a
"what do I work on today" dashboard, a completion sheet, a ledger table, a
machine-readable tracked-item manifest, and an interactive 3D constellation.

Vizzer is **LLM-first**: it installs itself *inside* your project as a
self-contained directory (no PATH, no venv, no dependencies beyond system
`python3`) and registers itself in your `CLAUDE.md`/`AGENTS.md` so any agent
session discovers the graph and keeps it fresh.

Question answering is model-neutral by design. Claude, Codex, Gemini, a local
model, or a human-facing client all read the same open-question packet and write
the same validated, repo-local answer overlay. The provider is not part of the
decision identity or authority; the durable repo-local answer record is.

Vizzer's own work dashboard is configured in [vizzer/README.md](vizzer/README.md).
When working on this repository, record imports and regressions in
`product-spec/stories/`, then run `python3 vizzer/engine refresh` and `check`.

Product documentation: [specification](product-spec/README.md) · [wiki](wiki/index.md) · [docs](docs/README.md).

## See it work

These recordings use the real Vizzer UI over *Sample Notes*, a fictional
note-taking app with six capabilities and a few Claude, Codex, and human agents.
The project is made up; the behavior is not.
[`scripts/readme_media/record.py`](scripts/readme_media/record.py) rebuilds the
demo and re-records every clip.

### Capability clusters

Every story is a star, and every capability is a cluster. Pick a capability and
its stories spread apart while the rest of the project fades back. Open a story
to see its status, release, dependencies, and the agent working on it.

![Focusing the Sync cluster and opening its stories](docs/media/constellation.gif)

### Questions that block work

When an agent needs a decision, it writes an owner question instead of
guessing. The question offers two or three options with trade-offs, a
recommendation, and what would prove the recommendation wrong. Blocked stories
are flagged on every view. You step through the queue, pick an answer, and the
answer becomes a durable, repo-local record that any agent or model can read.
Use `vizzer ask` to validate and file it; the [agent guide](wiki/guides/owner-questions.md)
has the complete workflow.

![Stepping through owner questions and answering one](docs/media/questions.gif)

### One graph, many views

The dashboard, roadmap, hierarchy, feature index, and completion sheet are all
views of the same graph, so they never disagree with each other.

![Switching between the dashboard, roadmap, hierarchy, features, and completion views](docs/media/views.gif)

### Agents working side by side

Workstreams split a release into lanes. Each lane has a lead and a reviewer,
and each agent session holds a lease on its branch. Vizzer warns when two lanes
touch the same paths, before their work collides.

![Workstreams with coordination warnings and leased agent sessions](docs/media/workstreams.gif)

### Reviews: evidence, then an owner's verdict

An agent's review run records the story's acceptance steps along with
screenshot evidence. A pass from the agent counts as evidence, not approval:
the owner repeats the steps and records their own verdict separately.

![An agent review run with evidence and the owner validation form](docs/media/reviews.gif)

### Developer Flow

A 2D map of the same work, for planning. Capabilities appear as frames joined
by their dependencies. Expand a frame to see its epics and the stories in other
capabilities that it blocks or waits on.

![Expanding the Sync frame in Developer Flow](docs/media/developer-flow.gif)

## Source and distributable

The readable, authoritative implementation lives in [`src/vizzer/`](src/vizzer/).
The page's HTML and CSS are under
[`src/vizzer/render/constellation/`](src/vizzer/render/constellation/), and its React
and map code under [`web/src/views/`](web/src/views/); `npm run build` in `web/` writes
the bundles in `src/vizzer/render/web/`. Everything is inlined only when Vizzer
generates the portable `constellation.html`.

`vizzer.pyz` is the generated single-file installer/runtime distributed through
GitHub Releases. It is built from the source tree by [`scripts/build_pyz.py`](scripts/build_pyz.py)
and belongs in `dist/` locally or in release assets—not mixed into the source
tree and never treated as source authority. GitHub's **Code** view is the source;
the **Releases** page is the distributable. See [`dist/README.md`](dist/README.md)
for the build boundary.

## 60-second quickstart

```bash
curl -LO https://github.com/rydersd/vizzer/releases/latest/download/vizzer.pyz
curl -LO https://github.com/rydersd/vizzer/releases/latest/download/vizzer.pyz.sha256
shasum -a 256 -c vizzer.pyz.sha256
gh attestation verify vizzer.pyz --repo rydersd/vizzer
python3 vizzer.pyz          # interactive: pick a project, then grill its source map
```

Releases from v0.1.1 onward carry the checksum and a build-provenance
attestation; verify before you run.

To build the distributable from a source checkout:

```bash
mkdir -p dist
python3 scripts/build_pyz.py dist/vizzer.pyz
```

The installer proposes what it detects, then asks what the folders actually
mean. A directory can be called `product-spec`, `experience-spec`, `prd`, or
something delightfully unhelpful; Vizzer stores its semantic role instead of
promoting the spelling to architecture. It writes a commented
`vizzer/vizzer.toml`, vendors the engine, registers the agent-facing block, and
runs the first refresh. From then on, from the project root:

```bash
python3 vizzer/engine refresh   # re-read sources → graph → every view
python3 vizzer/engine sync      # graph only, for inspection or automation
python3 vizzer/engine render    # render an already-synced graph only
python3 vizzer/engine check     # exit 1 if graph/views are stale (CI-friendly)
python3 vizzer/engine checks start --commit "$(git rev-parse HEAD)" --name lint
python3 vizzer/engine checks set <run> lint running
python3 vizzer/engine checks set <run> lint passed --seconds 12
python3 vizzer/engine checks finish <run>
python3 vizzer/engine serve     # loopback constellation; honors [server] port
python3 vizzer/engine open story:some-id  # validated direct source opener
python3 vizzer/engine plan analyze --promote story:some-id
python3 vizzer/engine plan apply --promote story:some-id --expected-revision 0 --rationale "why"
python3 vizzer/engine workstreams show
python3 vizzer/engine sessions show
python3 vizzer/engine agent-time collect --all
python3 vizzer/engine agent-time show --json
python3 vizzer/engine review show
python3 vizzer/engine review record --plan example --file agent-run.json --expected-revision 0
```

Use `refresh` whenever a task completes, an issue is found, or a story's
status or dependencies change. Update the configured source document first;
the graph and views are derived and are never a write-back surface.

Re-run the source interview with `python3 vizzer.pyz configure <path>`, or use
`install <path> --grill` on first installation. Automation can provide a JSON
answer file with `configure <path> --answers answers.json --yes`; validation
rejects paths outside the repository and structured globs that match nothing.

Non-interactive detection without the grill remains available as
`python3 vizzer.pyz install <path>`. Upgrading later:
`python3 vizzer.pyz update <path>` — replaces the vendored engine and the
managed doc block, never touches your config, graph, or views.

## The views (`vizzer/views/`)

Open `constellation.html` and use its visible **Views** menu. Dashboard,
Roadmap, Hierarchy, Features, Completion, Ledgers, Workstreams, Reviews, and Constellation are
interactive routes over one embedded graph and one shared filter state. Delivery, Activity,
Structure, and Progress are composable graph lenses, not separate pages.

The **Export** menu downloads the Markdown reports below. They are portable
snapshots for review, archives, and model context—not a second user interface.

| View | What it answers |
|---|---|
| `constellation.html#dashboard` / `dashboard.md` | What do I work on today? Interactive delivery lanes plus a Markdown export of the same graph. |
| `constellation.html#journeys` | How does someone complete a task, which stories support each step and what still needs proof? |
| `constellation.html#roadmap` / `roadmap.md` | In what order does everything ship? Interactive release lanes plus the topological Markdown export. |
| `constellation.html#structure` | Where is work structurally owned? A filter-aware nested view over the complete authored group tree. |
| `constellation.html#features` / `feature-index.md` | Search and filter every behavior by capability; export the portable index separately. |
| `constellation.html#completion` / `completion-sheet.md` | Explore lifecycle, regression, and question counts; export the completion snapshot separately. |
| `constellation.html#ledgers` / `ledger-table.md` | Inspect ownership, progress, checkpoints, and staleness; export the ledger table separately. |
| `constellation.html#workstreams` | Inspect durable workstream intent, current Claude/Codex/human sessions, checkpoints, path scopes, collisions, and peer discussions. |
| `constellation.html#reviews` | Compare DoD-derived repeatable steps, the latest agent run and full-width evidence, then record a separate owner verdict while served. |
| `developer-flow.html` | Optional 2D React Flow + ELK object graph: capability aggregates, nested functional frames, story/object neighborhoods, shared dossier detail, typed routed dependencies, durable named views, notes/freehand annotations, and SVG export. |
| `decision-journal.md` | LLM-readable export of open questions and accepted decisions, including recommendation deviations and whether the source story contains the evolution event. |
| `discussion-queue.md` | Provider-specific, top-first Story discussion lanes for future Codex and Claude sessions; queued is not answered or applied. |
| `manifest.json` | Machine-readable index of docs represented by enabled adapters (titles, statuses, git dates). It is not a whole-repository corpus manifest unless the configured adapters cover that corpus. |
| `constellation.html#constellation` | Interactive 3D dependency map using the same search, filters, dossier, and owner-decision queue as every other route. <!-- codex-sequence-2026-08-08 --> |

When `[session_history] enabled = true`, the served constellation overlays the
last 14 days of explicit Story references from local Claude and Codex public
messages. Older trail segments fade; provider, session, and time-range controls
remain on the constellation; double-click isolates one session; and the existing
Story sidebar shows a filterable work log, including a dedicated “invoked exec”
filter. Model colors distinguish recorded model identities. The index never
imports hidden reasoning, tool arguments, or tool output, and never invents a
Story hop for a message that names multiple Stories. Generated Markdown/JSONL
archives live in Vizzer's machine-local cache outside the checkout and preserve
public records even when the current 14-day view rolls forward. Live Git
worktrees are admitted only when their resolved Git common directory matches the
served checkout. Removed worktrees require an explicit
`session_history.checkout_roots` entry; directory-name prefixes are never trusted.

Developer Flow view state is encoded in bounded query parameters, so an ordinary browser bookmark
and **Share link** restore the semantic scope, filters, selected object, relationship filter, and
layout direction. While served, named views—including view notes, anchored note cards, and
freehand vector strokes—are stored in the project-relative `developer_flow.views_path` document
with revision checks; shared links reference that saved-view id. Static-file saves use
browser-local storage and cannot share annotations between browsers. **Export SVG** writes the
currently visible, filtered constellation plus its annotations as real vector paths and text; it
does not smuggle hidden objects or dossier prose into the file. Shared URLs and saved documents
contain project ids, filter text, and authored notes, so treat them as project metadata rather than
public links.

For graphs larger than `developer_flow.materialization_cap`, `render` and `refresh` also build an
atomic, fingerprint-bound SQLite projection at `.vizzer/cache/developer-flow-v1.sqlite3`. The
installer gitignores that local derived cache. `serve` opens an exact current cache read-only and
queries bounded cards, relationships, filters, and rollups without reconstructing the complete
Developer Flow projection; a missing, stale, corrupt, graph/config/renderer-mismatched cache falls
back to the validated in-memory implementation and never changes the authoritative normalized
graph. The cache uses only Python's standard library and is not required for static-file viewing or
package install.

### Private themes and fonts

Some typefaces may be used but not republished. Keep them, and any theme of your
own, on your computer instead of in the project:

```sh
python3 vizzer/engine fonts install ~/Desktop/My-Webfonts   # a folder of .woff2 files
python3 vizzer/engine fonts list
```

A theme is `~/.vizzer/themes/<id>/theme.css`, with an optional
`theme.json` holding `{"label": "My theme"}`. Write its rules under
`:root[data-theme="<id>"]`, define every colour token from
`src/vizzer/render/constellation/tokens.css` as a six-digit hex value, and name an
installed font family in quotes. After the next `refresh` it is in the
constellation's Theme menu.

Vizzer copies the themes and the fonts they name to `vizzer/views/local/`. That
folder ignores itself in Git and no generated page contains its content, so
projects that commit their views stay clean. Do not publish that folder.

| Optional token | Effect on the map |
|---|---|
| `--map-region-alpha` | Strength of the tint behind an area, 0 to 1 |
| `--map-label-font`, `--map-label-alpha` | Area names, as a CSS font shorthand in `px`, and their strength |
| `--map-label-case: lower` | Area names in lowercase |
| `--map-node-name-font` | Writes story names beside nodes where they fit, up to 80 |
| `--map-outline-width` | Node outline in pixels |
| `--map-overprint` | A canvas blend mode, such as `multiply`, for a flat disc under each node |
| `--map-line-roughness` | Forest: how uneven the lines are, from 0 (clean) to 1 (rough); .5 if unset |
| `--map-leaf-share` | Forest: how far leaves move from their natural colour to the theme's, from 0 to 1; .7 if unset |

## The graph contract

`vizzer/vizzer-graph.json` is **derived** — regenerate it with `refresh` (or
`sync` when you intentionally need graph-only output), never
hand-edit it. Your source files stay the truth; the graph is the merge. When
two sources disagree about an item's status, the higher-precedence source wins
**and the disagreement is recorded** in the graph's `conflicts` array and
printed by `sync`. Nothing is silently resolved.

Output is deterministic (stable sorting, no wall-clock timestamps — dates come
from git), so graph and view diffs stay small and reviewable.

## Sources

Four adapters ship in v1; enable any mix in `vizzer.toml`. The configuration
grill describes them through semantic `[[source_area]]` entries so humans and
agents can distinguish delivery truth, knowledge, planning, evidence, and
operations without relying on folder names:

- **`spec_tree`** — nested work-item markdown (any `a/*/b/*/stories/*.md`
  shape; level names are yours). Reads status/release/deps from headers or
  YAML front-matter. An explicit empty dependency declaration remains
  authoritative over a lower-precedence import. Can also import a legacy DAG JSON during migration,
  including optional milestone phase membership. Story `Tags` remain searchable
  labels, while `Product capabilities` become many-to-many product and capability
  facets rather than being forced into one hierarchy branch.
- **`ledgers`** — `CONTINUITY_*.md` session ledgers: goals, phase checkboxes
  (`[x]` / `[→]` / `[ ]`), open questions.
- **`loose_docs`** — any markdown glob; front-matter when present, title +
  git dates otherwise. The works-on-any-repo floor.
- **`todos`** — `TODO.md`-style checkbox lists.

## Configuration (`vizzer/vizzer.toml`)

The one file you edit. Keys and defaults:

| Key | Default | Meaning |
|---|---|---|
| `project.name` | `"project"` | Used in view titles. |
| `agent_time.enabled` | `true` | Collect local agent work in the hub's private store. Set to `false` to exclude this project. |
| `agent_time.test_log` | `"~/.claude/test-run-log.jsonl"` | Optional local JSONL test-run log. Relative paths are resolved from the project root. |
| `project.id` | `""` | Stable unique browser-storage scope. Set when enabling per-project background persistence or rail expansion memory. |
| `ci.github` | `true` | `[ci] github = false` disables read-only GitHub checks in served projects. Local check reports still appear. |
| `server.port` | `0` | Default loopback port for `serve`; set a distinct nonzero value per project for a bookmarkable URL. `--port` overrides it. |
| `sizes.enabled` | `true` | Enable story size estimation. |
| `sizes.path` | `"vizzer/story-sizes.json"` | Project-relative story size estimates. |
| `sizes.model` | `"claude-sonnet-5-5"` | Model used for story size estimates. |
| `sizes.per_request` | `15` | Maximum stories per estimate request. |
| `sizes.daily_limit` | `200` | Daily story estimate allowance. |
| `story_chat.enabled` | `true` | Enable served story conversations and proposals. |
| `story_chat.agent` | `"claude"` | Initial conversation agent (`claude` or `codex`); remembers the owner's choice per project. |
| `story_chat.claude_model` | `"claude-sonnet-5-5"` | Claude model for story conversations. |
| `story_chat.codex_model` | `"gpt-6.1-terra"` | Codex model for story conversations. |
| `sources.spec_tree.glob` | `""` | Story-file glob; each `*` directory is a hierarchy level. |
| `sources.spec_tree.levels` | `[]` | Names for those levels, e.g. `["capability", "epic"]`. |
| `sources.spec_tree.cluster_level` | `""` | Level that forms the map's clusters, e.g. `"capability"` when a platform level sits above it. Same-named groups merge into one cluster; levels above it become filters. Empty clusters by the top level. |
| `sources.spec_tree.item_kind` | `"story"` | Id prefix for items. |
| `sources.spec_tree.dag_import` | `""` | Optional legacy DAG JSON to merge. |
| `sources.spec_tree.foundation_index` | `""` | Optional Markdown index whose `Required foundation specs` table creates source-backed structural foundation contracts without turning support docs into delivery items. |
| `sources.spec_tree.product_tags` | `[]` | Tags also treated as product-facet membership; keeps ordinary tags distinct. |
| `sources.ledgers.glob` | `"thoughts/ledgers/CONTINUITY_*.md"` | Ledger locations. |
| `sources.loose_docs.globs` | `[]` | Doc globs, e.g. `["docs/**/*.md"]`. |
| `sources.loose_docs.item_role` | `"reference"` | Typed role for loose documents: `delivery`, `coverage`, `evidence`, `decision`, or `reference`. |
| `sources.todos.globs` | `["TODO.md"]` | Checkbox files. |
| `render.output_dir` | `"vizzer/views"` | Where views go. |
| `interface_copy.adapter` | `""` | Set to `"xcstrings"` to read the interface text inventory. |
| `interface_copy.catalog_path` | `""` | One project-relative String Catalog path. It cannot be combined with `[[copy_catalog]]`. |
| `interface_copy.languages` | `[]` | Language codes the app intends to ship; the page shows missing translations for these and any catalog language. |
| `interface_copy.ref` | `""` | Optional safe local Git ref to read every catalog from one resolved commit; Vizzer never fetches. |
| `interface_copy.confirmation_ledger_path` | `"vizzer/interface-copy-confirmations.json"` | Project-relative confirmation ledger for copy and Story change flags. |
| `interface_copy.register_path` | `"vizzer/interface-copy-register.jsonl"` | Project-relative append-only decisions register for multi-catalog interface text. |
| `[[copy_catalog]]` | none | Multi-app catalog with unique `id`, display `title`, and project-relative `path`; declared order is display order. |
| `[[copy_reviewer]]` | none | A unique `name` (1–64 letters, digits, dots, underscores or hyphens) and a nonempty `languages` list. Requires `[[copy_catalog]]`. Each language must be the source language or listed in `interface_copy.languages`. Names ending in `.auto` identify automated reviewers, who can review only translations. |
| `[[copy_rule]]` | none | Ordered regular-expression matcher for multi-catalog copy `note`, `text`, or `key`; sets `kind` and/or `category`. The first matching rule that sets a field decides it. Write backslashes once (`\b`), because the config keeps them as typed. The patterns run on every read, so avoid nested repeats such as `(a+)+`. |
| `render.releases` | `["R0","R1","R2","R3"]` | Release wave names/order. |
| `render.recommended` | `[]` | Item ids highlighted as next steps in the constellation. |
| `render.title` | `""` | Constellation title override. |
| `render.background_project_id` | `""` | Optional stable unique browser-storage scope override; takes precedence over `project.id`. |
| `render.story_aliases` | `""` | Optional repo-relative schema-1 JSON mapping retired `story:` IDs to current Story IDs. Validated aliases resolve UI deep links, activity, and workstream references. |
| `render.obsidian_links` | `false` | Embed absolute-path `obsidian://` links (local vaults only). |
| `render.repo_url` | `""` | Base URL for source links in the constellation. |
| `reconcile.precedence` | `["spec_tree","dag_import","ledgers","todos","loose_docs"]` | Who wins disagreements. |
| `reconcile.dependency_authority` | `""` | Optional adapter whose dependency field wins during a staged authority migration, without stealing story title/status/source provenance. |
| `reconcile.group_parent_authority` | `""` | Set to `"config"` when `[[group]]` declarations intentionally replace scanned directory parents; suppresses expected reparent warnings while cycle/unknown-child checks remain active. |
| `reconcile.retire_empty_groups` | `[]` | Explicit scanned group IDs to omit after configured reparenting leaves them with no child groups or items. Nonempty or unknown groups remain visible and warn; this never deletes source files. |
| `reconcile.mention_globs` | `[]` | Docs scanned for activity mentions. |
| `reconcile.staleness_days` | `14` | Ledger staleness threshold. |
| `archive.adapters` | `["todos"]` | Which adapters' files `archive` may move. |
| `priority.enabled` | `false` | Enable target-scoped, explainable uptake ranking. |
| `priority.target_manifest` | `""` | Strongest target tier: repo-relative schema-1 JSON with `directTargetIds`. |
| `priority.target_items` | `[]` | Explicit target ids when no manifest is configured. |
| `priority.target_milestones` | `[]` | Target authored milestones when no stronger tier is configured. |
| `priority.target_releases` | `[]` | Target releases only when no stronger tier is configured. |
| `priority.limit` | `10` | Maximum recommendations rendered. |
| `assessment.enabled` | `false` (`true` for new installs) | Derive model-neutral size, impact, uncertainty, parallel-safety, and portfolio guidance. |
| `assessment.signals_path` | `"vizzer/assessment-signals.json"` | Optional schema-1, repo-local researched evidence overlay keyed by item id. |
| `assessment.small_limit` | `4` | Maximum high structural-leverage XS/S stories in the assessed portfolio. |
| `assessment.anchor_limit` | `2` | Maximum M/L anchors; a second requires explicit independent-execution evidence. |
| `assessment.question_limit` | `1` | Maximum owner-decision/research lane in the portfolio. |
| `assessment.verification_globs` | `["tests/**/*","test/**/*","tests-ui/**/*"]` | Candidate verification sources; text presence is not execution evidence. |
| `planning.enabled` | `false` | Enable accepted owner course overlays and loopback planning controls. |
| `planning.overlay_path` | `"vizzer/planning-overlay.json"` | Versioned, repo-local priority overlay; never a story write-back surface. |
| `activity.path` | `""` | Optional repo-relative schema-1 live-agent checkpoint feed. |
| `activity.stale_after_minutes` | `120` | Age after which work stays visible but stops animating. |
| `activity.trail_rounds` | `5` | Recent explicit checkpoints retained per agent for straight-line traversal trails (2–8). |
| `questions.enabled` | `true` | Set to `false` for a project that takes no owner questions, such as a side folder registered only for its strings. The hub lists none for it and `vizzer ask` refuses it. |
| `questions.answers_path` | `"vizzer/question-answers.json"` | Repo-local, model-neutral authority for accepted owner answers. |
| `autosync.enabled` | `false` | Allow `vizzer autosync` to merge the upstream branch into this checkout. See [Keeping a served checkout current](#keeping-a-served-checkout-current). |
| `autosync.remote` / `autosync.branch` | `"origin"` / `"main"` | What to merge. |
| `autosync.checkout_branch` | `""` | Required. The only branch autosync may change; on any other it stops. |
| `discussions.queue_path` | `"vizzer/discussion-queue.json"` | Audited provider lanes behind the dossier's `Chat` split action and generated discussion queue Markdown. |
| `progress.history_path` | `""` | Optional generated semantic-history ledger; never hand-edit it. |
| `progress.hot_window_days` | `7` | Brightness window for recent progress trails. |
| `velocity.merges_path` | `"vizzer/velocity-merges.json"` | PR-merge ledger written by `refresh`, the only Git read behind the committed views; `check`/`render` read it alone. On a merge conflict, union both sides keyed on `pr` with `vizzer.velocity.union_merge_ledger_texts` — a line union (`merge=union`) is not valid JSON. |
| `progress.stalled_after_days` | `14` | No-progress age before previously started work shows `?`. |
| `progress.stall_max_days` | `90` | Marker-growth cap for long stalls. |
| `progress.backfill_days` | `7` | One-time exact-header Git lookback when history is introduced. |
| `workstreams.enabled` | `false` | Enable versioned workstream intent plus machine-local leased sessions. |
| `workstreams.definitions_path` | `"vizzer/workstreams.json"` | Repo-local reviewed workstream definitions and the current discussion segment. Older sealed segments live beside it in `vizzer/workstream-journal/`. |
| `workstreams.runtime_path` | `".vizzer/runtime/sessions.json"` | Machine-local live session leases; generated views never expose absolute worktree paths. |
| `workstreams.lease_minutes` | `30` | Time without heartbeat before a session becomes stale and stops claiming work. |
| `session_history.enabled` | `false` | Opt in to a machine-local rolling 14-day Claude/Codex public-activity index, snail trails, and filtered work logs. |
| `session_history.checkout_roots` | `[]` | Explicit absolute checkout paths whose historical transcripts may be retained after the checkout is removed. Live linked worktrees are discovered by Git identity instead. |
| `reviews.enabled` | `false` | Enable DoD-derived review plans, agent evidence runs, and served owner validation. |
| `runners.enabled` | `false` | Show the repository's GitHub Actions self-hosted runners in the served constellation header, with hover status (lane from labels, busy job + PR + elapsed, offline alarm). Read-only via the ambient `gh` login; one runners call per 60 s; never enters rendered files. |
| `reviews.plans_dir` | `"vizzer/reviews/plans"` | Directly contains bounded schema-1 authored plan JSON files. |
| `reviews.runs_dir` | `"vizzer/reviews/runs"` | Append-only CAS ledger per plan fingerprint; revised plans start a new epoch without rewriting history. |
| `reviews.evidence_dir` | `"vizzer/reviews/evidence"` | Required containment root for evidence attached through the review service. |
| `reviews.adapters_path` | `"vizzer/reviews/adapters.json"` | Optional trusted declaration of symbolic adapter modes, operations, and exact JSON input names. |
| `reviews.run_operations` | `false` | Let Vizzer start the programs declared in `[[review_operation]]` tables to open or check a review step. Enabling it trusts this checkout's `vizzer.toml`. |
| `reviews.staging_dir` | `"vizzer/reviews/staging"` | Where each launch or check gets its own copy of a fixture; ignored by Git. |
| `reviews.build_branches` | `[]` | When set, an app opens for review only if its build came from one of these branches or records a reason. |
| `developer_flow.enabled` | `false` | Generate the optional precompiled 2D developer-object graph. No Node, React, CDN, or extra Python dependency is required at runtime. |
| `developer_flow.materialization_cap` | `1200` | Maximum rich cards returned/mounted for one focused slice (100–5000); larger graphs use bounded served queries and disclose omissions. |
| `developer_flow.direction` | `"RIGHT"` | Initial deterministic ELK layout direction: `RIGHT` or `DOWN`. |
| `developer_flow.views_path` | `"vizzer/developer-views.json"` | Project-relative, revisioned named-view store for notes and canvas annotations while served. |

Story conversations are private to this computer, under `~/.vizzer/story-chat`
(override with `VIZZER_STORY_CHAT_DIR`, outside the project). The agents are
asked only on Send or Retry, and their proposed edits are returned to the
browser for the owner to decide. Only Claude can read project files when the
owner explicitly enables that option for a message.

For configured interface text, inspect with `vizzer copy list --root PROJECT`,
confirm a Story with `vizzer copy confirm story:example --root PROJECT`, and
record an all-or-nothing JSON array of multi-catalog decisions with
`vizzer copy set changes.json --by NAME --root PROJECT` (use `-` for standard
input). Each change names `catalog`, `key`, and one or more of `kind`,
`category`, `story`, or `rule`; `null` clears a recorded decision.

Use `vizzer copy propose changes.json --by NAME --root PROJECT` to propose
wording. The file or standard input (`-`) holds a JSON array like this one.

```json
[{"catalog":"desktop","key":"Save","language":"de","text":"Sichern"}]
```

Include `form` for plurals and devices (for example `"iphone.other"`). Keep
the source placeholders and their argument positions. Both commands accept an
optional entry `version` and reject the whole batch on a conflict.

With `[[copy_catalog]]`, open **User interface text** through `vizzer serve` to
edit rows or discuss a text or translation under your own name. Use
`vizzer copy list --discussion` to read open discussions and
`vizzer copy discuss --by NAME FILE` to submit a JSON array of flags, answers
or closings in one batch.

```json
[{"catalog":"desktop","key":"Save","language":"de","action":"flag","topic":"culture","note":"Is this idiomatic?"}]
```

For example, to let Sam decide English and German wording, add

```toml
[[copy_reviewer]]
name = "Sam"
languages = ["en", "de"]
```

People listed for a language can approve or send text back with a reason
on the served page. A name records who acted on this
machine. It is not a sign-in. The page reads `GET /api/interface-copy` and
saves versioned edits and unversioned discussion notes with a same-origin, token-checked
`POST /api/interface-copy`. A conflict returns the current rows for comparison.
Opening the HTML file directly or using `catalog_path` gives a read-only table.

Names ending in `.auto` are reserved for automated review, even after a reviewer
is removed from the settings. People cannot use those names on the page.
To file verdicts, configure the reviewer and list the translations it may
review. Leave out the catalog's source language.

```toml
[[copy_reviewer]]
name = "translation-check.auto"
languages = ["de", "ja"]
```

Run `vizzer copy review verdicts.json --by translation-check.auto --root PROJECT`
with a JSON array like this one, or use `-` to read it from standard input.

```json
[
  {"catalog":"desktop","key":"Save","language":"de","action":"approve","text":"Sichern","english":"Save"},
  {"catalog":"desktop","key":"Open","language":"de","action":"return","text":"Offen","english":"Open","reason":"Use a verb for the button."}
]
```

Copy the exact translation and English the reviewer read, including spaces.
Use the current proposal when present. For English, use approved wording
waiting for the app, otherwise the app text. Include `form` for a plural or
device. Supply the matching English form or the only English form. If there
are several and none matches, supply all of them as an object in `english`,
for example `{"one":"Image","other":"Images"}`. Only a return takes a reason,
which is required.

One invalid verdict or changed text rejects the whole batch. An automated
reviewer cannot decide wording it was the last to propose, even after another
reviewer's verdict. Once a person approves or sends back wording for a catalog
key, language and form, automated review cannot decide that same wording again,
even after a new proposal or an English change. Different wording can be reviewed.
An open discussion for the language or the whole text also blocks automated
review. The page names automated reviewers. People can override their decisions
or propose new wording.

Approving new source wording immediately reopens affected translations. The
page leaves app catalogs untouched. Copy review is separate from Story
confirmations, build acceptance and owner questions.

Preview all approved texts still waiting for the app, then add `--write` to
apply them to a Git checkout. Run these from the project or name it with
`--root`.

```sh
vizzer copy apply --to CHECKOUT --root PROJECT
vizzer copy apply --to CHECKOUT --root PROJECT --write
```

The configured catalog paths start at CHECKOUT, which may be a folder in the
work tree. Vizzer checks the files there even when the page reads a Git ref.
It lists the old and new wording and skips incomplete plurals until their
`other` form is approved or present. A missing key, a changed text or a
translation approved for different English stops the whole batch. Review the
diff and open a normal pull request in the app. Once the project's catalogs
show the approved text, the table stops marking it as waiting.

Four table-arrays: `[[source_area]]` gives an arbitrary folder an `id`, `title`,
semantic `role`, and adapter; `[[status]]` replaces the status vocabulary (`name`,
`emoji`, `done`, optional dashboard `role`, optional `description`, and
optional `next`); `[[gates]]` marks items blocked on a decision (`item`,
`reason`); and repeatable `[[group]]` entries add a hierarchy level that the
directory tree does not encode, such as product or team. A group entry has an
`id`, an optional `title` (derived from the id when omitted), and `contains`, a
list of existing group or item ids:

```toml
[[group]]
id = "product:time"
title = "Time"
contains = ["capability:billing", "capability:first-session"]
```

The named children are re-parented in the generated graph; no source files or
cross-links need to move. A group may also set `source` to a repository-relative
Markdown contract, which makes the hierarchy entry readable in static and served
views:

```toml
[[group]]
id = "subject:components"
title = "Components & Dogfooding"
source = "docs/product/capability-taxonomy.md"
contains = ["capability:authoring", "capability:component-library"]
```

Complex repositories can also define segmented navigation over any typed
facet. Items may belong to several values at once:

```toml
[[area]]
id = "products"
title = "Products"
facet = "product"
values = ["desktop", "mobile"]

[[area]]
id = "platform"
title = "Platform"
facet = "product"
values = ["core", "ecosystem"]
```

For example, this project calls delivery truth an Experience Spec and keeps a
Handbook beside it without turning every handbook page into a roadmap item:

```toml
[[source_area]]
id = "experience-spec"
title = "Experience Spec"
role = "delivery"
path = "experience-spec"
adapter = "spec_tree"

[[source_area]]
id = "handbook"
title = "Handbook"
role = "knowledge"
path = "handbook"
adapter = "none"
```

The grill asks separately whether Markdown in a knowledge area should become
reference items. Saying yes enables `loose_docs`; saying no still preserves the
area in the source map. This explicit choice prevents a documentation folder from
quietly adding hundreds of nodes to delivery completion.

Area selection changes the visible slice. Delivery completion remains scoped
to `role = "delivery"`, so supporting coverage, evidence, decisions, and
references cannot quietly alter the denominator.

## Relations, priority, and live activity

Hard prerequisites stay in `deps`; only those edges affect readiness. Explicit
`Revises`, `Bug against`, and DAG `contractDeps.roots` become typed nonblocking
relations. Foundation roots are visible structure, not a sneaky way to make every
story depend on everything. <!-- codex-sequence-2026-08-08 -->

Priority is opt-in and target-scoped. Its target precedence is manifest, explicit
items, milestones, releases, then the first incomplete milestone/release fallback.
Each structural-priority record persists its direct-target flag, unique incomplete
target dependents, condensed critical-path depth, milestone membership, and
lifecycle-role bias. Activity, mentions, and authored appetite are deliberately excluded:
attention is not impact. A malformed authored target tier warns and produces no
recommendations instead of silently widening scope.

Bug-gap burn-down is ranked separately from feature uptake. A defect with an
explicit `Bug against` relation inherits that shipped contract's hard-dependency
reach; an unlinked gap is ranked only from its own story node and is labeled a
story-only estimate. The dashboard sorts first by current target impact, then
incomplete and total downstream reach. This is known structural blast radius,
not guessed severity: Vizzer cannot infer user harm from graph shape, however
seductive that fake precision might look.

Delivery assessment is also separate from uptake priority. When enabled, Vizzer
preserves the authored appetite, derives an XS–XL burden profile across
implementation, verification, integration, and coordination, records U0–U3
uncertainty and evidence provenance, and computes structural impact from the
dependency graph. It does not divide impact by effort, infer integration work from
an empty dependency list, or apply a universal “AI multiplier.” That sort of number
looks scientific right up until someone asks what it measured.

Authored appetite alone is a visible proxy, not an assessed delivery size. All four
burden dimensions must be established before an item can enter a small, anchor, or
ranked-defect dispatch lane; incomplete profiles remain in `unknown_size` and render
as unassessed.

The provisional portfolio selects structural-leverage-ranked small work, at most two independently
executable M/L anchors, a separate defect lane, and a bounded owner-question lane.
Without explicit target scope, delivery lanes are withheld rather than falling back
to alphabetical roadmap theater. The complete result is stored at
`graph.assessment`; assessment never rewrites lifecycle, dependencies, source
appetite, priority, or owner course.

Teams can add researched evidence at `assessment.signals_path`. Each schema-1
entry is keyed by item id, binds to the current pre-evidence `scopeFingerprint`,
and contains a `signals` object. Source changes reopen the estimate instead of
silently reusing stale evidence. The repo overlay may add authored dimensions,
surfaces, boundaries, coordination and uncertainty evidence; it cannot self-certify
observed sizes or executed tests. Those require a trusted runtime/evidence producer.

Workflow: refresh once without the entry (or after Vizzer reports it stale), copy
the item's current `scope_fingerprint`, author the bounded `signals`, then refresh
again. Allowed proposal fields include `authored_dimensions`, `planned_surfaces`,
`acceptance_checks`, `integration_points`, `coordination_parties`, `write_surfaces`,
`serial_surfaces`, `parallel_evidence`, `scope_tokens`, `evidence`, and `unknowns`.
The overlay rejects `observed_*`, `verification_harnesses`, `harnessed_checks`, and
`verified_checks`; a model does not become a test runner by typing confidently.

```json
{
  "schema": 1,
  "items": {
    "story:example": {
      "scopeFingerprint": "<copy from graph.assessment.items[story:example]>",
      "signals": {
        "authored_dimensions": {"integration": "L"},
        "planned_surfaces": ["core", "bridge", "UI"],
        "write_surfaces": ["src/shared-model.swift"],
        "evidence": ["repository audit 2026-08-10"],
        "unknowns": ["migration volume unmeasured"]
      }
    }
  }
}
```

Planning is a separate owner-authored course overlay. A promotion adds a direct
target, a deferral removes that target from the effective course without changing
its story status or dependency edges, and ordering breaks uptake ties through the
ordered target's prerequisite closure. The base target manifest remains intact and
visible as `base_targets`; the composed result is `effective_targets`. `plan
analyze` is read-only and reports new prerequisite closure, ready/blocked impact,
displaced recommendations and V1 targets, milestone/release implications, and
provenance. `plan apply` requires an explicit rationale and expected revision,
writes atomically, records an audit revision, refreshes derived views, and fails a
stale browser/CLI revision instead of winning silently. `plan undo` restores the
prior accepted state as another audited revision.

The self-contained `file://` constellation only displays the accepted course.
Priority controls appear under `vizzer serve`; writes require same-origin loopback
requests plus a per-server CSRF token. The endpoint accepts graph item IDs, never
paths, and validates every ID against the current graph.

With `priority.enabled` and `planning.enabled` both on, use the served
constellation's left list: pick stories by checkbox, shift-click range
or **Select all visible**, then push them to the top, defer them or release them
from backlog as one audited revision. Right-click a story to push just that one.
Right-clicking a story on the map offers the same push, plus zooming to it or its group
and showing everything it depends on.
The list shows each story's rank and sorts by it; **Default order** turns that off.

Accepted owner overrides use a theme-aware magenta planning channel: a solid halo
marks promoted or explicitly ordered work, a dashed halo and slash mark a punt, and
quieter dotted halos mark stories downstream of a punt. The connecting magenta paths traverse only
authored hard-dependency edges and brighten on inspection; the dossier names the
owner course and lists the affected downstream stories. Planning therefore remains
visually distinct from lifecycle, release, activity, and recommendation evidence.

The optional activity feed records a story id, agent/task label, state, exact
`completed/total` checkpoints, timestamp, current checkpoint, and optional explicit
related story ids. Its separate optional `questions` array records only researched
owner decisions: a stable id, story and owner, 2–3 options with tradeoffs, one
recommended option and rationale, a falsifier, and evidence. A blocked work record
does not become a question by implication. Open questions remain in `questions`;
accepted answers move into the configured answer overlay with the exact question
snapshot and fingerprint, answer kind/value, author, timestamp, and monotonic
revision. The served Answer transaction also appends a structured evolution event
to the source story: prompt, options, recommendation, owner answer, deviation,
falsifier, and evidence. This makes the repository record authoritative across LLM
vendors and detects an answer to a stale, changed question instead of silently
accepting it.

Vizzer never hides an open question merely because its supporting packet is
incomplete. Missing owner, falsifier, recommendation/rationale, or evidence text
is rendered as `(not provided)` on the story card, with a **needs attention** note
naming every missing field; the repaired snapshot and its `problems` list also
remain in the answer ledger. Questions that cannot attach to a card (unknown story,
duplicate id, or an unrepairable id/story/prompt/options packet) are listed with
their prompt, options, and reason in `graph.activity.unlisted_questions` until that
exact wording is answered. The combined count appears on every constellation view,
at the top of `awaiting-owner.md` and `dashboard.md`, and on the final refresh
summary line. `problems` is not part of the question fingerprint and is omitted
when empty, preserving well-formed question fingerprints and snapshots.

Active nodes pulse; explicitly authored active links pulse;
dependency edges merely touching active work receive steady emphasis so the view
does not claim the relation itself is being edited. Stale, blocked, paused, and
complete records remain inspectable but do not pulse. `prefers-reduced-motion` is
honored. Delivery, Activity, Structure, and Progress are independently switchable
lenses.

A question may also propose what to test. Its optional `testingPlan` is an ordered
list of at most 100 cases, each with exactly `id`, `action` and `expected`, each a
single line of text:

```json
"testingPlan": [
  {"id": "multi-join", "action": "Join three selected paths.",
   "expected": "One path remains; one Undo restores all three."}
]
```

The served card shows the plan as a checklist, with every case checked at first.
The owner unchecks what the plan should leave out, then answers as usual; the
answer carries the checked ids as `includedCaseIds` (an empty list means none).
Checking a case never chooses an answer, and it never records that a test ran or
passed. Revising the plan clears an unsent choice while keeping any text the owner
wrote; rewording the question around the same plan keeps the checked cases too.

Each option and the question title also has a feedback icon. Its comment box accepts
1..2000 characters; answers may carry a question `comment` and `optionComments`
whose keys must name current option ids. Comments alone are accepted as a freeform
answer: a question comment becomes the answer text, while option-only comments use
`No option chosen. See my comments on the options.` The option chooser, including
**Suggest something else**, remains available. Comments appear on answered cards,
in `awaiting-owner.md` and `decision-journal.md`, and in the story evolution event;
revision corrections preserve and may change them. Empty comment fields are omitted,
so existing ledger entries, graph JSON, and evolution events remain byte-compatible.

Question discovery is a repository-review responsibility, not a keyword heuristic:
scan specs, plans, active work, and implementation evidence; read the surrounding
contracts; distinguish decisions from operational blockers; research options before
adding a question record. Any model may author the same answer schema after applying
the same validation rules; accepted answers are retained as auditable owner decisions
and are no longer counted as open questions.

## Concurrent workstreams

Workstreams make a Claude session, a Codex session, a local model, and a human
planner coordinate through one provider-neutral contract. Durable intent lives in
versioned `vizzer/workstreams.json`: objective, story scope, allowed and shared
paths, lead/reviewer, checkpoint, dependencies, discussion, rationale, and audit
revision. Use `workstreams rollover` when the current discussion segment is full:
it seals the exact old file in `vizzer/workstream-journal/` and starts an empty
current segment linked back to it. The view and API read the whole journal in
oldest-first order, and sealed segments are never edited. Live process identity lives separately in ignored
`.vizzer/runtime/sessions.json` with a renewable lease. A crashed client therefore
goes stale instead of retaining ownership by folklore.

```bash
python3 vizzer/engine workstreams apply --file split.json \
  --expected-revision 0 --actor Ryder --rationale "separate token and canvas risk"
python3 vizzer/engine workstreams rollover --expected-revision 1 --actor Ryder \
  --rationale "continue the discussion in a new segment"
python3 vizzer/engine sessions start --id codex-tokens --actor Codex --model Spark \
  --role lead --workstream tokens --branch codex/tokens --worktree ../tokens \
  --expected-revision 0
python3 vizzer/engine sessions heartbeat --id codex-tokens --expected-revision 1
python3 vizzer/engine sessions stop --id codex-tokens --expected-revision 2
```

All mutations are compare-and-swap and run under a repository mutation lock. The
Workstreams view exposes overlapping stories, shared/exclusive path collisions,
stale leases, checkpoints, and peer discussion. Peers may record reversible
implementation decisions. Product, scope, or contract disagreements must link an
open owner question and escalate; two models agreeing does not manufacture product
authority. That would be efficient, certainly, but also nonsense.

Served mode exposes a read-only `/api/workstreams` snapshot so a long-running view
can update without regenerating HTML. Agents mutate through the atomic CLI; owner
priority and question decisions keep their separate guarded loopback controls.

The answer ledger is append-only and provider-free. Each entry carries a contiguous
ledger revision and the fingerprint returned for the current question:

```json
{
  "schema": 1,
  "revision": 1,
  "answers": [{
    "revision": 1,
    "questionId": "question:render-authority",
    "fingerprint": "<64 lowercase hex characters from the current question>",
    "answeredAt": "2026-08-10T18:30:00Z",
    "answeredBy": "Ryder",
    "kind": "option",
    "optionId": "shared",
    "text": null
  }]
}
```

A freeform answer uses `"kind": "freeform"`, a non-empty `text`, and a null
`optionId`. Optional `comment` and `optionComments` fields follow the constraints
above and are omitted when empty. Prefer the served endpoint because it performs
compare-and-swap and atomic persistence. An agent writing the file directly must
preserve the same
schema, current fingerprint, contiguous revisions, option membership, and audit
fields; merely remembering an answer in Claude, Codex, or Gemini does precisely
nothing to project authority. Direct ledger authors must then run
`python3 vizzer/engine decisions --all --yes`; `refresh` emits a warning for any
accepted answer missing from its story. The command is idempotent and appends only
an evolution event—it does not claim the story's normative scope or acceptance has
already been reconciled.

To change a recorded answer, use **revise answer** on its card in the served
constellation. It posts to `POST /api/questions/<encoded-id>/revise` with the
answer fields plus `"supersedes": <revision>`, the revision being corrected. The
correction is appended as a new entry with that `supersedes` value; the original
entry is never edited or removed, and the highest revision for a question
fingerprint is the operative answer.

When implementation or specification follow-through actually lands, record that
separate state instead of leaving the accepted answer permanently labeled pending:

```bash
python3 vizzer/engine decisions question:render-authority --apply \
  --summary "Routed staged export through the shared evaluator and strengthened its named gate." \
  --evidence src/export.py --evidence tests/test_export.py --yes
```

This appends a fingerprint-bound application event to the same source story. It
does not mark delivery or lifecycle complete; those still require the Story's
named acceptance and normal lifecycle evidence.

The generated `vizzer/views/decision-journal.md` is the model-friendly index for
future shaping. It keeps accepted and open decisions together, calls out departures
from the recorded recommendation, links every event to its story, and labels
normative application as pending or applied from the matching story event. Agents
should use that history to explain why a story changed and to avoid reintroducing
options already rejected by evidence.

Progress history is narrower than generic Git activity on purpose. Only forward
lifecycle transitions, removed hard dependencies, and increased explicit checkpoint
counts create a circle-check trail. A one-time Git backfill compares exact historical
`Status`/`Deps` headers and ignores prose-only commits. Only work with recorded
start/eligibility evidence can become stalled; untouched idea, backlog, parked, and
unknown work never receives a `?`. The graph stores stable timestamps and anchors;
the browser derives brightness, age text, and marker size at display time so an
unchanged project does not become stale merely because a clock advanced.

The constellation keeps progress and version visually independent: lifecycle progress
controls circle fill opacity, while release horizon controls a separate outer-ring
opacity. Both span 50–100% before temporary filtering dim. The newest check and any
question marker overlap their story circle as badges; older checks trail outward.
Pointer proximity adds a subtle continuous glow, exact containment adds a hit ring,
and clicked selection remains visibly distinct.

For repositories with more than one product or a deep specification tree, the
**Hierarchy** view preserves the normalized group ancestry instead of flattening it
into capability labels. It nests the current filtered slice under the repository's
authored groups, reports delivery completion at each branch, and leaves ungrouped
records explicit. Structural ownership is intentionally distinct from many-to-many
facets: a Core-affecting Notes story remains owned by its authored Notes epic while
still appearing when the Core facet is selected.

Constellation `file://` mode is explicitly read-only: it renders open questions and
accepted decisions, but it does not offer a placebo Answer button that cannot save.
Run `python3 vizzer/engine serve` for the write-capable question cards. That
loopback UI reads `GET /api/questions` and submits validated answers to
`POST /api/questions/<encoded-id>/answer`; the repository overlay, not browser state
or a particular LLM session, remains authoritative.

When story chat is enabled, the served story reader offers **Discuss** with Claude or Codex. Proposed changes enter the existing browser draft when accepted, and Save writes the story.

The optional **Reviews** view keeps source Definition of Done, derived steps, agent execution,
captured evidence, and owner repetition as separate claims. Agents append only agent runs through
`vizzer review record`; served owner forms append an independent owner event and never overwrite
the agent's pass. Visual rows require structurally valid screenshot evidence, but Vizzer does not
pretend that a screenshot proves acceptance. See [Repeatable review workflows](wiki/guides/review-workflows.md)
for plan, adapter-registry, evidence, CLI, and security contracts.

A project can also declare the programs that open its app or check a step. The owner then gets an
**Open for review** button that opens a copy of the fixture, never the original, and an agent can run
`vizzer review preverify` first. Both are off by default; the
[same guide](wiki/guides/review-workflows.md#opening-the-app-and-checking-first) shows the configuration.

The title bar's 14/18/22-point A control changes sidebar and dossier reading text without inflating
chips. The left rail is pointer- and keyboard-resizable. Both settings are session-scoped so a
glasses-on choice does not mutate project data.

Nested specification groups can be expanded down to individual Story links. Expansion state and
the optional background reference image are isolated by the browser origin and configured
project identity. Set a unique `project.id` (or `render.background_project_id`) to remember rail
expansion within the browser session and save the background between visits. IDs accept 1–120
letters, digits, dots, underscores, colons, or hyphens; keep an ID stable when renaming a project.
Without an explicit ID, the picker remains available for the current page,
but Vizzer does not persist project-specific browser state because two same-named projects at the
same URL cannot be distinguished safely.

**Background** accepts PNG, JPEG, or WebP images up to 5 MiB and 24 million pixels, with adjustable
0–50% strength. The image stays in this browser's IndexedDB storage; it is not uploaded or written
into project sources. It appears behind the constellation and stays hidden in other views.
A failed replacement retains the previous image; **Remove image** clears the saved background.

Projects that rename Stories can opt into `render.story_aliases`, a project-local schema-1 JSON
file such as:

```json
{
  "schema": 1,
  "aliases": {
    "story:old-name": "story:new-name"
  },
  "historical_question_ids": [],
  "historical_questions": []
}
```

Aliases must resolve to current Story IDs. Cycles, unknown targets, aliases that shadow current
IDs, malformed files, and paths outside the project are rejected with warnings. Historical owner
questions are opt-in: list their exact `question:` IDs and provide matching entries with the
original `story_id`, validated `canonical_target`, `status: "historical"`, and a `source_reason`.
Vizzer keeps those questions visible in a separate historical section and preserves their source
identity; it never infers that an unlinked question is obsolete.

Constellation file mode uses portable repo-relative Markdown links. `serve` binds
only `127.0.0.1` (an ephemeral port by default); its POST-only item-id endpoint
resolves the current graph source inside the repository, rejects traversal,
unknown/missing sources, and then delegates to the platform default application.
No checked-in view needs an absolute workstation path. The explicit Obsidian link
option remains available for local vault users. <!-- codex-sequence-2026-08-08 -->

Status `role` controls dashboard placement. Built-in roles are `active`,
`regression`, `ready`, `done`, and `hold`; project-specific role names are
allowed but are not rendered into a built-in queue. Omitting `role` preserves
the pre-role lifecycle behavior. When a configured DAG contains `milestones`,
Vizzer preserves their authored phase order and renders the first incomplete
milestone in `dashboard.md`. <!-- codex-sequence-2026-08-08 -->

`description` documents the meaning of a status. `next` is an optional list
of allowed successor status names: omitting it preserves the legacy
unconstrained lifecycle, while `next = []` declares a terminal status. Vizzer
validates duplicate names, malformed metadata, undefined successor names, and
attempts to move a `done = true` status back to unfinished work before any
derived artifact is written. A shipped story should stay shipped; capture a
regression or follow-up as separate work (or a configured flag/gate), rather
than silently downgrading the completed story. <!-- codex-sequence-2026-08-08 -->

Config is parsed by a small built-in TOML subset (sections, table-arrays,
strings/bools/ints/string-arrays) so the engine stays stdlib-only on
Python ≥ 3.9.

### Merging answers recorded on two branches

The answer ledger only grows, in revision order. When two branches each add
answers, a text merge conflicts, and settling it line by line can glue two
answers together. Run this once in each clone, then commit `.gitattributes`:

```bash
python3 vizzer/engine answers install-merge
```

Git then keeps every answer from both sides by revision. If one revision holds a
different answer on each side, the merge stops with both whole files between
conflict markers, because only the owner can settle it. Hosted merge buttons do
not run local merge drivers, so merge such a branch in a clone that has it.

### Keeping a served checkout current

A checkout that runs `vizzer serve` falls behind unless something merges the
upstream branch. Set `autosync.enabled` and `autosync.checkout_branch`, then have
your scheduler run this every few minutes:

```bash
python3 vizzer/engine autosync             # add --dry-run to fetch and check only
```

It merges and refreshes the views, or changes nothing and says why. It stops when
the checkout is on another branch, has staged changes or a Git operation under
way, or holds a modified, untracked or ignored file that upstream also changed. A
conflicting merge is undone. It never stashes, resets or pushes. `serve` waits to
save an answer until the merge is done. The repository's Git hooks do not run for
this merge, because one that runs Vizzer would wait for it forever.

Give it a checkout that only Vizzer and your scheduler change. Git offers no way
to hold the branch or the files still between the checks and the merge. If another
program switches branches in that instant, autosync reports it and prints the
command that undoes the merge. If one creates an ignored file that upstream also
adds in that instant, Git can overwrite it.

Exit status is `0` when current or merged, `1` when a person is needed and `2`
when it is off, misconfigured or on a system without Unix file locks (Windows).
The reason for a `1`, with the commit to merge by hand, stays in
`vizzer-autosync.blocked` in the Git directory until a run succeeds. A project
that commits files Vizzer also writes locally will stop whenever upstream changes
them. Autosync does not restart `serve`; restart it after an engine update.

### One page for every project

The hub lists the projects on this computer and opens each one's own views. It
can also gather read-only lists from the owner's other Tailscale computers.
Register a folder once, then run the hub:

```bash
python3 vizzer/engine hub add ~/code/my-project   # --name, --worktree
python3 vizzer/engine hub list
python3 vizzer/engine hub serve --open            # http://127.0.0.1:8470/
python3 vizzer/engine ask --example               # complete question JSON
python3 vizzer/engine ask question.json            # file it in registered main
python3 vizzer/engine ask --check                  # expose anything a graph hid
```

On a computer with projects, name the one computer allowed to gather its list.
On the main computer, name each computer to gather from. For example:

```bash
# On the computer named studio:
python3 vizzer/engine hub share main
# On the computer named main:
python3 vizzer/engine hub gather studio
python3 vizzer/engine hub list
```

Both computers must run their hubs and belong to the same owner's Tailscale
network. Tagged and shared-in computers are excluded. Short or full Tailscale
names work. The commands remember the computer's stable node ID, so its name
or addresses may change without changing which computer is trusted. Rerun the
commands if you configured sharing or gathering in the earlier name-only
version. Sharing publishes only the local project list on Tailscale Serve port
8471 while the hub runs. Publication is confirmed through Serve status. Run `hub
share --off` to stop sharing, or `hub gather studio --off` on the main computer
to remove that computer using its configured name. Changes take effect during
the next background round.
Gathered cards can be hidden or moved locally. Their project pages and answers
are accessed on the computer named on the card. When a computer cannot answer,
its last known figures and questions remain readable, dated and excluded from
the totals. Lists are limited to 1 MiB, 200 projects and 500 questions per
project. `hub list` reports the sharing and gathering state, including limits
that prevent sharing and failures to save the last gathered list.

The page starts with every unanswered owner question, grouped by project, including
malformed, historical and side-checkout-only questions with the reason a project's
graph hid them. Selecting a question unfolds it; its answer link opens it in that project.
The project-row and summary question counts are exactly the number listed, even when
the progress graph is old. The rest of the page is a dashboard: a summary line counts
work in progress and items shipped in the last 7 days. Each row shows whether the project is running,
progress (toward its release target first, if it names one), open questions, what is
in progress, blocked or a bug, what shipped this week and how old the data is. The
figures follow the project's own views; one that cannot be worked out reads as
unknown. Progress data older than 7 days is dimmed and left out of progress totals;
the source-backed question inventory is independent of graph age.

Hide a project you are not working on with its Hide button. It moves to a folded list
at the bottom, which still counts its open questions, and leaves the totals. Hiding
stops nothing. To show related projects under one heading, give them a family:

```bash
python3 vizzer/engine hub family my-project Apps    # no family name takes it out
```

The Theme menu offers the same built-in and private themes as a project's map, and
the hub remembers the choice. An edited private theme appears after a reload.

Opening a stopped project starts its server with its
own engine; opening one that already runs uses that server. When the hub stops, it
stops only the servers it started.

While the hub runs, it watches each project's source files and refreshes the views
once changes have settled for three seconds. A refresh writes the project's
generated files. Turn it off for one project with `hub watch <name> off`.

A project runs its own copy of Vizzer unless you choose the hub's:

```bash
python3 vizzer/engine hub engine my-project shared   # or: own
```

A shared project gets every fix and private theme when the hub is updated and
restarted, with no copy to keep current. Its settings, answers and files stay where
they are. Switching is refused, with a list, when the project's copy has files or
edits the hub's Vizzer lacks; `--drop-local-changes` overrides that. A folder with
`vizzer/vizzer.toml` and no copy can be registered and is always shared. If someone
refreshes a shared project with its old copy, the hub redraws the pages.

The hub listens on this computer only. Projects can be registered from the
command line, never from a web page, because opening a project runs the engine in
its folder: register only folders you trust. The list lives in `~/.vizzer/hub.json`
(`VIZZER_HOME` moves it). `hub remove <name>` takes a project off the list and
leaves its files alone. The hub needs macOS or Linux.

## Archiving (opt-in, off by default)

`python3 vizzer/engine archive --yes` moves fully-ingested source files (by
default only TODO files) into `vizzer/archive/`, which is gitignored.
**Archived files leave git tracking** — the command warns and refuses to run
without `--yes`. Widen the scope via `archive.adapters` only if you mean it.

## Design context

Two portable research notes explain the assumptions behind the assessor and the
work-source model:

- [Story sizing and portfolio selection](wiki/concepts/story-sizing-and-portfolio-selection.md)
- [PRDs and living product specs](wiki/concepts/prds-and-living-product-specs.md)

They are guidance, not runtime contracts. Projects remain free to use stories,
issues, RFCs, PRDs, or another source form; Vizzer cares about explicit authority,
evidence, and graph semantics, not which acronym won the meeting.

## How agents use this

Installation appends a managed block to your `CLAUDE.md` or `AGENTS.md`
(created if neither exists) between `<!-- vizzer:begin -->` /
`<!-- vizzer:end -->` markers — it tells agent sessions to read the graph for
orientation, update source stories/issues/ledgers first, then run `refresh`
after completion, issue discovery, status changes, or dependency changes.
`update` rewrites only that block; your other instructions are never touched.

## Safety

Vizzer never executes project code. Its usual writes stay inside `vizzer/`
plus the managed doc block and one `.gitignore` line.
**`vizzer copy apply --to CHECKOUT --write` is the only command that writes
to an app's files outside `vizzer/`.** It replaces only tracked catalogs with no staged or
unstaged changes. It never stages, commits or pushes. Without `--write` it
only previews the changes.

The optional session-history service additionally reads local Claude/Codex transcript
files, but retains only public messages and tool names in a machine-local SQLite
index and cache-owned work-history archive; reasoning, command arguments, and tool output
are excluded.

## Contributing safely

Every change lands by pull request, through required CI and code-owner review.
CI runs locally: `python3 scripts/ci_local.py --post` tests the pushed head commit
in a fresh worktree (React views, the suite on Python 3.9-3.13, the zipapp build)
and posts each result as the commit status the main-branch ruleset requires.
Markdown that agents read (the managed `CLAUDE.md`/`AGENTS.md` block,
product-spec stories, and question answers) is reviewed as code, because it can
carry prompt injection. Vendored bundles under `third-party/` change only via a
reproducible rebuild that CI checks, so a bundle change always shows up as an
explicit, reviewable diff.

## License

MIT.

### Progress pathing and owner editing

[Progress pathing](wiki/guides/progress-pathing.md) records checkpoint evolution for annotated playback. The same guide covers sidebar Markdown answers, editable Story revisions with exact review diffs, optional tag colors, and opt-in macOS login services.


### Mapping a journey

Open **Views → Journeys**. Switch between **User journey** and **Technical
tasks** at the same step. **Gaps** lists unresolved checks in order. Click a
story to inspect it, or follow **Used in** from a story to its other journeys.

Edit [vizzer/journeys.json](vizzer/journeys.json) and run `python3 vizzer/engine refresh`.
The file is an ordered array. Each journey has a unique lowercase slug `id`,
a `title`, a `goal` and an array of `steps`. Each step has its own `id`,
an `action`, an optional `how` instruction, a technical `task`, an expected
`outcome` and one or more `checks`. Each check has a `name`, an optional
`evidence` note and a canonical `story` ID, a `verify` question or both.

A check is covered only when its linked story has shipped and no explicit
verification remains. Record the result in the project before replacing
`verify` with an evidence note and the supporting story. Unmatched stories
stay visible. Journey coverage never blocks navigation or modifies delivery status.
