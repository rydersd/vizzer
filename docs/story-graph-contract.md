# Story graph file contract

Status: the model is implemented in `src/vizzer/story_graph_model.py`; the store, CLI and views are not yet. This page is what illmater's integration will be written against. The design is in the [story graph design](superpowers/specs/2026-11-26-story-graph-design.md); the work is planned in the [story graph plan](superpowers/plans/2026-11-27-story-graph.md). Behavior is specified by the Stories listed in [current behavior](../product-spec/current-behavior.md), starting with [Story graph store](../product-spec/stories/story-graph-store.md).

## Schema number and compatibility

`graph.json` and `summaries.json` each carry `"schema": 1`. A reader that sees any other number must refuse the file and name both numbers. Vizzer never overwrites a file it cannot parse.

Unknown top-level fields and unknown per-node fields are preserved on every load and save round trip. A consumer such as illmater may add its own fields (for example an external id) to the top level or to a node, and Vizzer will keep them unchanged. Unknown fields on a link and on an alternate group are preserved the same way, in each object's `extra` (owner ruling 2026-11-27, "start with your recs"; assessment). Fields inside an origin are not covered by this rule.

Optional keys take a default on load: link `label` becomes `""`, node `lanes` `{}`, `selected` `[]`, `origins` `[]`, `wiki_state` null, group `chosen` null, and top-level `links`, `alternates` and `unplaced` `[]`. Vizzer always writes every key. Nodes are written sorted by id, so equal graphs produce identical bytes; links and alternates keep their list order, which is meaningful.

## Store layout

All paths are relative to the store folder, a setting named `store` in the `[story_graph]` section of `vizzer/vizzer.toml` (for Spurious Interrupt, `Spurious Interrupt - viz`). The store must resolve inside the project root, and neither it nor anything Vizzer writes in it may be a symlink. Writes are atomic.

| Path | Contents |
|---|---|
| `graph.json` | The authored graph. Source input, not derived output. |
| `.lock` | Lock file held (exclusive `flock`) for the whole read-check-write of every change or undo, so two processes cannot both pass the revision check. Holds no data; not part of the contract. A change that is refused for shape, field types or owner-only reasons is rejected before the store folder or `.lock` is created. |
| `summaries.json` | Node summaries. |
| `snapshots/<revision>.json` | Previous revisions, newest 100 kept, used for undo. |
| `nodes/<id>-<slug>/notes/<UTC timestamp>.md` | A note added by an `add_note` change. Undoing the change that added a note leaves the note file in place, so nothing is lost. |
| `nodes/<id>-<slug>/` | One folder per node (see below). |
| `removed/` | Folders of deleted nodes, kept so undo can restore them. |

## `graph.json`

Top level:

| Field | Type | Meaning | Required |
|---|---|---|---|
| `schema` | integer | Always `1`. | yes |
| `revision` | integer | Increases by one on every successful write. A write against an older revision is refused as a conflict. | yes |
| `next_id` | integer | Counter for new ids. Ids are never reused. | yes |
| `nodes` | object | Map of node id to node. | yes |
| `links` | array | Links between nodes or alternate groups. | no |
| `alternates` | array | Alternate groups. | no |
| `unplaced` | array of node ids | Nodes with no parent that are not movements. | no |

Node:

| Field | Type | Meaning | Required |
|---|---|---|---|
| `id` | string | `n` followed by the counter zero-padded to four digits, for example `n0001`. Stable, never reused, not derived from title or position. | yes |
| `level` | string | `movement`, `scene`, `beat`, `shot` or `angle`. | yes |
| `parent` | string or null | Id of the single parent, exactly one level above. Null for a movement, and for nodes in `unplaced`. | yes |
| `order` | integer | Position among siblings. | yes |
| `title` | string | Short label. | yes |
| `state` | string | `owner-established`, `proposed`, `historical` or `open`. Only the owner raises it. Seeded nodes are `proposed`. | yes |
| `wiki_state` | string or null | The state word the copied source text states (one of the four states), or null. Information only: nothing reads it to change `state`; the owner may confirm it, which sets `state` (owner ruling 2026-11-27, "start with your recs"). | no |
| `folder` | string | Node folder relative to the store, `nodes/<id>-<slug>`. Set at creation and never changed by a rename. | yes |
| `lanes` | object | Branch lane per order kind (`causal`, `audience`), when the owner has moved the node off the main line. Position along the timeline comes from `order` and links, not coordinates. | no |
| `selected` | array of strings | File names in the node's `images` folder the owner picked. Every other image there is a candidate. Entries are file names with no path separator. | no |
| `origins` | array | Provenance of copied content (see Origin). | no |

Origin (one per file copied in from an existing project):

| Field | Type | Meaning | Required |
|---|---|---|---|
| `file` | string | The copy's path inside the node folder, relative, one or more components (for example `story/outline.md`); no `..`, no leading `/`. | yes |
| `path` | string | The original's path relative to the project root. | yes |
| `anchor` | string | Heading anchor within the original, or empty. | yes |
| `sha256` | string | Hash of the original unit at copy time: the file's bytes for a whole-file copy (a scene page, a prompt file); the unit's own text lines joined with newlines for a copy of a section (a movement row, a beat, a package section, a script section). Changes are detected per unit, so editing one section flags only that section. | yes |

Link:

| Field | Type | Meaning | Required |
|---|---|---|---|
| `id` | string | `l` plus four digits. | yes |
| `source`, `target` | string | A node id or an alternate-group id. | yes |
| `kind` | string | `causal` (this happens before that in the world), `audience` (the viewer sees this before that), `cut` (between angles or shots) or `related` (free connection). | yes |
| `label` | string | Optional text. | no |
| `extra` | object | Unknown fields, preserved on round trip (not a literal key in the file; unknown keys sit beside the known ones). | no |

`causal` and `audience` links may not form a cycle. `related` links may.

Alternate group:

| Field | Type | Meaning | Required |
|---|---|---|---|
| `id` | string | `a` plus four digits. | yes |
| `members` | array of node ids | Two or more nodes sharing one parent and one level. A node belongs to at most one group. | yes |
| `chosen` | string or null | The chosen member, or null when none is chosen. | no |
| `extra` | object | Unknown fields, preserved on round trip (not a literal key in the file; unknown keys sit beside the known ones). | no |

Links into and out of an alternate stretch attach to the group id, so changing `chosen` never rewires the timeline. Unchosen members and their subtrees remain in the file and are part of the contract; a reader must treat them as unchosen alternatives, not as deleted.

Hierarchy is strict: movement, scene, beat, shot, angle. A node sits in exactly one place. The story's two orders (world chronology and audience assembly) are the `causal` and `audience` link kinds over that one hierarchy.

### Loading from Python (`from_dict`)

`story_graph_model.from_dict(data, *, copy=True)` builds a graph from the parsed JSON. By default it deep-copies `data` first, so the graph shares no lists or dicts with the caller and later changes to `data` cannot reach it. `copy=False` skips that copy (about 8 ms for a 1450-node graph): the graph then holds `data`'s nested values, so use it only for data you own and will not read or change afterwards, such as the result of `json.loads` on a file you just read. Output is identical either way. Consumers that vendor the model keep the safe default.

## `summaries.json`

| Field | Type | Meaning |
|---|---|---|
| `schema` | integer | Always `1`. |
| `summaries` | object | Map of node id to summary record. |

Summary record:

| Field | Type | Meaning |
|---|---|---|
| `text` | string | At most two sentences and about 320 characters. |
| `text_sha256` | string | Hash of the node text the summary was written for. If the node's current text hashes differently, the summary is stale. |
| `at` | string | Time written. |
| `model` | string | Name of the model that wrote it. Metadata only, never authority. |
| `pinned` | boolean | True for a summary the owner typed; never regenerated or marked stale. |
| `kind` | string | `text` (from the node's own text) or `rollup` (from children's summaries). |

A summary is never canon. It does not change a node's `state`.

## Node folder layout

Each node has one folder at `<store>/nodes/<id>-<slug>/`, flat under `nodes/`; the hierarchy is recorded only in `graph.json`, so regrouping a node never moves files. The slug is the lowercased title at creation, runs of characters outside `a-z0-9` collapsed to `-`, at most 40 characters, `node` when empty.

Five subfolders are created empty with the node:

| Folder | Holds |
|---|---|
| `story` | Prose for the node (`.md`, `.txt`). |
| `script` | Dialogue and action lines. |
| `images` | Renders, and the prompt text that produced them as `.txt` or `.md` beside them. |
| `vo+sounds` | Voice-over and sound files. |
| `notes` | Working notes. A note typed in the sidebar saves here as a file. |

Whatever is in these folders is the node's content. Imported content is a copy; the original stays where it was and is recorded in `origins`.

## Who may write

Agents change structure through a validated change set. Raising `state`, marking an image selected, marking an alternate chosen and pinning a summary are owner-only, made in the browser. A consumer must not assume an agent set any of those four values.

## Undo, file modes and edits

`graph.json` carries one Vizzer-written top-level field, `undo_stack`: an array of revision numbers, oldest first, at most 100. Each successful change pushes the revision it started from; undo pops the top number and restores that snapshot as a new revision (revisions only ever increase) with the shortened stack. There is no redo, and a change made after an undo never brings back nodes from the undone branch. `next_id` never goes back on undo, so ids stay unique. A consumer must preserve `undo_stack` like any other unknown field.

An agent's undo is refused when the restore would change a node's `state` or `selected`, or a group's `chosen`; only the owner may undo those.

Files Vizzer writes (`graph.json`, snapshots, notes) have mode `0644`. A change is refused only for problems it introduces: problems already present in a hand-edited file are reported as warnings and do not block other changes.

`clear_lane` (fields `id`, `order_kind`) removes a lane key from a node, whatever the key, so a hand-written bogus lane key can be removed.

## Changes the store accepts

- **Cycles.** A `causal` or `audience` link added or retargeted by a change is refused if it lies on a cycle of its kind in the result, even when the graph already contains another cycle.
- **Number limits.** Every integer field of a change and every `expected_revision` must be an integer from 0 to 1000000000; anything else is refused with a clear message and nothing is written.
- **Undo depth.** Undo can go back up to 100 changes. A snapshot that `undo_stack` still lists is never pruned; only unlisted snapshots beyond the newest 100 are. If a listed snapshot has been deleted by hand, undo skips that entry and uses the next one.
- **Undo and unknown fields.** Undo restores nodes, links, alternates, `unplaced` and `next_id` (never lowered) from the snapshot and keeps the current top-level unknown fields; only `undo_stack` is replaced.
- **Shared folders.** Deleting a node whose `folder` another node also lists is refused.
- **`add_origin`** (`id`, `file`, `path`, `anchor`, `sha256`) appends an origin to a node. **`set_wiki_state`** (`id`, `wiki_state`: one of the four states or null) sets `wiki_state` only and never touches `state`. Both are open to agents.
- **Batch references.** `add_node` may carry `ref` (a name unique within the batch). Later changes in the same batch may write `@<name>` in any node-id field (`id`, `parent`, `after`, `source`, `target`, `chosen`, and entries of `members`) to mean the node that change created. An unknown or repeated name refuses the whole batch. Refs are never stored. A whole tree with origins and links can therefore be created in one change, which one undo reverts.
- The `.lock` file also has mode `0644`.
