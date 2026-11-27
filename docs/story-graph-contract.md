# Story graph file contract

Status: specced, not implemented. This page is what illmater's integration will be written against. The design is in the [story graph design](superpowers/specs/2026-11-26-story-graph-design.md); the work is planned in the [story graph plan](superpowers/plans/2026-11-27-story-graph.md). Behavior is specified by the Stories listed in [current behavior](../product-spec/current-behavior.md), starting with [Story graph store](../product-spec/stories/story-graph-store.md).

## Schema number and compatibility

`graph.json` and `summaries.json` each carry `"schema": 1`. A reader that sees any other number must refuse the file and name both numbers. Vizzer never overwrites a file it cannot parse.

Unknown top-level fields and unknown per-node fields are preserved on every load and save round trip. A consumer such as illmater may add its own fields (for example an external id) to the top level or to a node, and Vizzer will keep them unchanged. Unknown fields on a link and on an alternate group are preserved the same way, in each object's `extra` (owner ruling 2026-11-27, "start with your recs"; assessment). Fields inside an origin are not covered by this rule.

## Store layout

All paths are relative to the store folder, a setting named `store` in the `[story_graph]` section of `vizzer/vizzer.toml` (for Spurious Interrupt, `Spurious Interrupt - viz`). The store must resolve inside the project root, and neither it nor anything Vizzer writes in it may be a symlink. Writes are atomic.

| Path | Contents |
|---|---|
| `graph.json` | The authored graph. Source input, not derived output. |
| `.lock` | Lock file held (exclusive `flock`) for the whole read-check-write of every change or undo, so two processes cannot both pass the revision check. Holds no data; not part of the contract. |
| `summaries.json` | Node summaries. |
| `snapshots/<revision>.json` | Previous revisions, newest 100 kept, used for undo. |
| `nodes/<id>-<slug>/` | One folder per node (see below). |
| `removed/` | Folders of deleted nodes, kept so undo can restore them. |

## `graph.json`

Top level:

| Field | Type | Meaning |
|---|---|---|
| `schema` | integer | Always `1`. |
| `revision` | integer | Increases by one on every successful write. A write against an older revision is refused as a conflict. |
| `next_id` | integer | Counter for new ids. Ids are never reused. |
| `nodes` | object | Map of node id to node. |
| `links` | array | Links between nodes or alternate groups. |
| `alternates` | array | Alternate groups. |
| `unplaced` | array of node ids | Nodes with no parent that are not movements. |

Node:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `n` followed by the counter zero-padded to four digits, for example `n0001`. Stable, never reused, not derived from title or position. |
| `level` | string | `movement`, `scene`, `beat`, `shot` or `angle`. |
| `parent` | string or null | Id of the single parent, exactly one level above. Null for a movement, and for nodes in `unplaced`. |
| `order` | integer | Position among siblings. |
| `title` | string | Short label. |
| `state` | string | `owner-established`, `proposed`, `historical` or `open`. Only the owner raises it. Seeded nodes are `proposed`. |
| `wiki_state` | string or null | The state word the copied source text states (one of the four states), or null. Information only: nothing reads it to change `state`; the owner may confirm it, which sets `state` (owner ruling 2026-11-27, "start with your recs"). |
| `folder` | string | Node folder relative to the store, `nodes/<id>-<slug>`. Set at creation and never changed by a rename. |
| `lanes` | object | Branch lane per order kind (`causal`, `audience`), when the owner has moved the node off the main line. Position along the timeline comes from `order` and links, not coordinates. |
| `selected` | array of strings | File names in the node's `images` folder the owner picked. Every other image there is a candidate. Entries are file names with no path separator. |
| `origins` | array | Provenance of copied content (see Origin). |

Origin (one per file copied in from an existing project):

| Field | Type | Meaning |
|---|---|---|
| `file` | string | The copy's file name in the node folder. |
| `path` | string | The original's path relative to the project root. |
| `anchor` | string | Heading anchor within the original, or empty. |
| `sha256` | string | Hash of the original at copy time. |

Link:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `l` plus four digits. |
| `source`, `target` | string | A node id or an alternate-group id. |
| `kind` | string | `causal` (this happens before that in the world), `audience` (the viewer sees this before that), `cut` (between angles or shots) or `related` (free connection). |
| `label` | string | Optional text. |
| `extra` | object | Unknown fields, preserved on round trip (not a literal key in the file; unknown keys sit beside the known ones). |

`causal` and `audience` links may not form a cycle. `related` links may.

Alternate group:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `a` plus four digits. |
| `members` | array of node ids | Two or more nodes sharing one parent and one level. A node belongs to at most one group. |
| `chosen` | string or null | The chosen member, or null when none is chosen. |
| `extra` | object | Unknown fields, preserved on round trip (not a literal key in the file; unknown keys sit beside the known ones). |

Links into and out of an alternate stretch attach to the group id, so changing `chosen` never rewires the timeline. Unchosen members and their subtrees remain in the file and are part of the contract; a reader must treat them as unchosen alternatives, not as deleted.

Hierarchy is strict: movement, scene, beat, shot, angle. A node sits in exactly one place. The story's two orders (world chronology and audience assembly) are the `causal` and `audience` link kinds over that one hierarchy.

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
