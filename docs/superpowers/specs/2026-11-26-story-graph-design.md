# Story graph: a fiction tracker inside Vizzer

Date: 2026-11-26. Status: design awaiting owner approval. Nothing is built.

First project to use it: Spurious Interrupt (a story wiki in a folder outside this repository, at
`Documents/Spurious Interrupt`). That folder is not a Git repository and has no Vizzer install yet.

Labels used below: **Owner said** is a requirement in the owner's words. **Call** is a decision the designer made
that the owner has not ruled on and may correct.

## Intent

The owner is developing a non-linear story with about fifty shot prompts, nine story areas, renders still to come
and long shot descriptions. The material lives in Markdown and text files, and the relationships between pieces
(what leads to what, which versions compete, which angles cover one shot) live only in his head and in prose.

He wants a living node graph where he can see the story at four distances, regroup and rewire it by hand, hold
competing versions side by side, and see each piece's prompts, images, text and notes in one place. The graph should
later feed an illmater project, and he will probably integrate it there.

## Goals

Owner said:

1. Four zoom levels, far to near: **movements → scenes → beats → shots**. A beat holds several shots.
2. Any node can hold several sub-nodes.
3. A shot can hold several **angles**, and angles can be wired together visually.
4. Beats (and other nodes) can be grouped and relinked by hand in the graph.
5. Selecting nodes and grouping them creates **alternates**.
6. Each node can carry prompts, image thumbnails, story text and notes.
7. Long text is summarised automatically by whichever LLM is working with Vizzer. A four-page shot description
   becomes two sentences, and the summary shows on the node.
8. The result can feed an illmater project later.
9. Nodes that are images show a thumbnail at a set size. The picked image is larger than the unpicked ones, for
   example twice the size.
10. In story mode Vizzer lays the graph out as a **linear timeline with branching along it**: a linear progression
    of constellations of nodes.
11. Each time a node is created it gets its own set of folders: **story, script, images, vo+sounds, notes**.
12. The sidebar shows the selected node's contents in panels that match those folders.
13. Keyboard: arrow keys jump around the graph, Enter zooms in, the space bar pans.
14. Midjourney shot images are not in the project yet; they will arrive over time.
15. For an existing project, the import takes content that sits in disparate folders and **duplicates it into the
    organised node structure**. In Spurious Interrupt that means the wiki's story text and prompt files.

## Non-goals

- Exporting to illmater. The illmater schema has not been read. This design only fixes the graph file as the
  contract an exporter would read.
- Generating images, or running Midjourney.
- Writing or rewriting story prose from the graph. The node panel shows source text read-only and offers the
  existing "open source file" action; prose is edited in the owner's editor.
- Generalising the existing story reader or its edit queue. Both are tied to product-spec stories (`story:` ids,
  the spec-tree glob, `.md` only) and stay as they are.
- Multi-user editing or sync.
- Changing any existing Vizzer work-tracking view.

## Anti-goals

These would make the feature a failure even if it works:

- A generated image, an import guess or an LLM summary becomes story canon without the owner selecting it. The
  project's rules keep `owner-established`, `proposed`, `historical` and `open` distinct; the graph must carry that
  state on every node and never raise it by itself.
- The graph rewrites or reorders the wiki's source files to match what was wired.
- The owner's hand-made wiring is lost or silently rearranged by a refresh or a re-import.
- Any interaction (pan, zoom, select, drag, wire, open a node) takes longer than 60 ms with the full Spurious
  Interrupt graph loaded.

## Constraints

- Vizzer stays dependency-free: system `python3` only, no API keys, no model SDK.
- Vizzer's product spec is append-only. This arrives as new Stories (listed at the end), never as edits that narrow
  an existing capability.
- Summaries must be model-neutral, following the existing owner-question pattern: Vizzer emits a packet, any agent
  writes back a validated record, and the provider is metadata, never authority.
- Served writes follow the existing rules: loopback only, paths confined to the project, no symlink targets,
  atomic replace.
- The project folder may not be under Git, so the store cannot rely on Git for history or undo.

## Approaches considered

**A. Story mode inside Vizzer (chosen).** A new adapter reads the story wiki, a new node-graph view sits in the
existing shell, and hand-made structure saves to one plain graph file in the project. Reuses the shell, story
reader, comments, served-write machinery and install. Costs: Vizzer's spec gains fiction concepts, and work-only
fields (release, lifecycle status, owner questions) must stay out of story mode.

**B. A separate tool copying Vizzer's shell.** Easier to lift into illmater, but forks roughly 5,000 lines of view
code that then drifts from Vizzer's fixes.

**C. Build in illmater now.** Dropped: the owner said integration comes later and illmater's source was not found.

The owner described the feature throughout as something Vizzer does, and asked for summaries to be written by "whatever
llm is working with it". A was taken on that basis; he has not said the letter. Approval of this document confirms it.

The existing constellation view is an automatic 2D-canvas cluster layout. It is not reused as the editor. Hand-placed
nodes, drawn wires and level-by-zoom are a new view under every approach.

## Design

### Story mode

**Call.** A project opts in with a `[story_graph]` section in `vizzer/vizzer.toml` naming its story roots. With it
present, the shell shows a "Story graph" view. Story nodes are a separate data set from the work graph; they do not
appear in the roadmap, dashboard, completion sheet or constellation, and gain no release or lifecycle status.

### Where it lives

Owner said: in Spurious Interrupt the organised structure is a folder named `Spurious Interrupt - viz` inside the
existing project folder.

**Call.** The store folder is a setting, `[story_graph] store = "Spurious Interrupt - viz"`, written `<store>` in
this document. It holds the graph file, the summaries file, the journal and every node folder. Vizzer's own engine
installs in the project's `vizzer/` folder as usual, and the import reads the rest of the project without writing
to it. The store folder is excluded from the import so copies are never re-imported.

Owner said: the user can do whatever they want with their existing content, but once content is in the structure,
Vizzer controls the organisation.

**Call.** What that means in practice:

- Outside the store, Vizzer never writes, and nothing the owner does there (moving, renaming, deleting originals)
  changes the graph. The "original changed" flag is information only.
- Inside the store, Vizzer owns the layout: which folders exist, their names and where each node's folder sits.
  Organisation changes go through Vizzer (the graph view or the agent change-set command), not through Finder.
- The owner still owns the content of the five folders: adding, editing and removing files in them by any means is
  normal use.
- `check` reports any hand-made change to the layout (a renamed, moved or missing node folder, or a folder Vizzer
  did not create). It recreates missing empty folders, and flags everything else for the owner without deleting it.

### The graph file

**Call.** One authored JSON file, `<store>/graph.json`, in the project. It is durable source input, not
derived output, and is the contract illmater will later read. It carries `"schema": 1`.

Nodes:

| Field | Meaning |
|---|---|
| `id` | Stable, never reused. Not derived from the title or position. |
| `level` | `movement`, `scene`, `beat`, `shot` or `angle`. |
| `parent` | One parent id, or none for a movement. A node sits in exactly one place in the hierarchy. |
| `order` | Position among siblings. |
| `title` | Short label. |
| `state` | `owner-established`, `proposed`, `historical` or `open`. Imported nodes take the state the wiki states, else `proposed`. Only the owner raises it. |
| `folder` | The node's folder, holding the five content folders described under Node folders. |
| `origins` | For imported content: where each copied file came from (original path, optional heading anchor, and a hash of the original at copy time). Provenance only; the node's content is the copy in its folder. |
| `selected` | Which files in the node's `images` folder the owner has picked. Every other image there is a candidate. |
| `lane` | Which branch lane the node sits in, when the owner has moved it off the main line. Position along the timeline comes from `order` and the links, not from free coordinates. |

Links join two nodes and have a kind:

- `causal`: this happens before that in the world.
- `audience`: the viewer sees this before that.
- `cut`: between angles or shots, this cuts to that.
- `related`: a free connection with an optional label.

The story has two orders (world chronology and audience assembly). They are two link kinds over one hierarchy, so a
beat lives in one scene yet appears in both sequences.

Alternate groups hold two or more node ids, with an optional `chosen` member.

**Call.** Alternate rules:

- Members share one parent and one level. A node belongs to at most one group.
- Links into and out of the stretch attach to the group, so swapping the chosen member never rewires the timeline.
  Links between a member's own children stay on those children.
- Unchosen members and their subtrees stay in the file and in the contract illmater reads, marked as unchosen. They
  draw as branch lanes.

**Call.** Who may write what:

- Agents may change structure through a CLI command that applies a validated change set (add, move, relink, group,
  attach, note). This lets the owner say "add this beat" in a session.
- Four things are owner-only and can be set only in the browser: raising a node's `state`, marking an image
  `selected`, marking an alternate `chosen`, and pinning a summary. The node panel has a state control for this.
  This follows the existing split where served writes are the owner's and the CLI passes `allow_owner=False`.

**Call.** `order` is the sequence among siblings where no link in the active order says otherwise. `lane` is stored
per order kind, since a node can sit on the main line causally and on a branch for the audience. Switching the order
toggle re-lays the timeline from stored data; it changes nothing in the file.

**Call.** Levels are strict: a movement holds scenes, a scene beats, a beat shots, a shot angles. The file also
keeps a short append-only journal of changes beside it, bounded in size, giving undo without Git.

### Node folders

Owner said: every node, when created, gets folders named story, script, images, vo+sounds and notes.

**Call.** Folders live at `<store>/nodes/<id>-<slug>/` with the five subfolders created empty. The
layout is flat, one folder per node, and the hierarchy lives only in the graph file. Regrouping or reordering a
node therefore never moves files or breaks a path. The slug is the title at creation and is not renamed later.

The folders are the content. Whatever is in them shows on the node; there is no separate attach step:

| Folder | Holds | Shown as |
|---|---|---|
| `story` | Prose for this node (`.md`, `.txt`). | Text. |
| `script` | Dialogue and action lines. | Text. |
| `images` | Renders, and the prompt text that produced them as `.txt` or `.md` beside them. | Thumbnails, with prompts listed and copyable. |
| `vo+sounds` | Voice-over and sound files. | A list with playback. |
| `notes` | Working notes. | Text; a note typed in the sidebar saves here as a file. |

An image dropped into `images`, in Finder or by dragging onto the node, appears as a candidate on the next refresh.
This settles how renders arrive: they are added to node folders as they are made. Imported nodes get their folders filled with copies of the existing material (see Seeding).

### Seeding from the wiki

The adapter proposes a first graph from what exists:

- Movements from the nine rows of `wiki/story/outline.md`.
- Scenes from `wiki/story/sections/*` and the scene documents.
- Beats from beat lists such as the one in `wiki/story/opening-scene.md`.
- Shots from the numbered files in `wiki/story/prompts/` (`00`…`27`). Lettered files (`00a`…`00g`, `08a`) are
  distinct shots in sequence, not angles or alternates, and seed as sibling shots in filename order.
- Alternates are seeded only where a file states alternatives outright, as
  `la-grav-failure-chase-pairs-v8.2.md` does with its two readings.

**Call.** Mapping details:

- The nine outline rows and the nine section folders cover nearly the same ground. Rows are the movements. A
  section folder seeds scenes under the row that links to it; where two rows link one folder, or one row links two,
  the seed follows the row's own links and marks the result `proposed`.
- Only `opening-scene.md` has a beat list. Shots from other prompt packages (Tokyo, Kai's years, warehouse) get a
  placeholder scene and beat named after their package, marked `proposed`, so they land near the right place. The
  unplaced tray is for material the seed cannot attribute to any movement.

Owner said: the import duplicates existing content into the organised structure.

**Call.** How the copy works:

- Each node's material is copied into its folders: prose into `story`, dialogue and action lines into `script`,
  prompt files into `images`. Where a node's text is one section of a longer page (a beat in `opening-scene.md`,
  a row of the outline), that section is copied out as its own file.
- Originals are never moved, edited or deleted. The wiki keeps working as it does today.
- After the copy, the node's copy is what the graph shows and what illmater will read. Each copy records its origin
  and the original's hash. If the original later changes, the node shows an "original changed" flag with an action
  to pull the new text into the folder as an extra file; nothing is overwritten.
- Content that appears in more than one place (a prompt in both `opening-midjourney.md` and `prompts/`) is copied
  once per distinct text, and identical text is not duplicated twice on one node.
- The first pass copies text only: story pages and prompt files. The asset folders (`orbital_carrier`,
  `underwater_atrium`, `seed_titan`, `street_truck`, `heilo_draft`) hold about 800 Blender frames and textures and
  are not copied by the seed; the owner can drag any of them onto a node, which copies that file in.

**Call.** The seed is a one-time proposal. After it, the graph file wins. A later import only adds material it has
not seen, placed in an "unplaced" tray for the owner to drag in; it never moves, renames, relinks or deletes a node
he has touched. If the wiki later states a different development state for a node, the graph keeps its own and
shows a "wiki says …" flag. A source file that disappears does not affect the node, since the node holds its own copy.

### The view

Owner said: the layout is a linear timeline with branching along it.

**Call.** The timeline runs left to right in the active order (causal or audience). Nodes on the main line sit on
one horizontal track. A branch leaves the main line wherever the story forks and may rejoin it later:

- An alternate group draws as parallel lanes over the same stretch of timeline, one lane per member, forking before
  the group and rejoining after it. The chosen member takes the main line.
- A node with more than one outgoing link in the active order forks into one lane per link.
- Angles inside a shot use the same rule at the nearest zoom: a small timeline of angles joined by `cut` links,
  branching where one angle cuts to more than one.

Because position along the timeline is derived, dragging a node sideways reorders it and dragging it up or down
moves it between lanes; there is no free placement. This replaces the hand-placed coordinates of the first draft.

```
main  ──[Beat 20 wall breakout]──┬──[Beat 22 grav failure, reading A]──┬──[Beat 24 basin blast]──
alt                              └──[Beat 22 grav failure, reading B]──┘
```

Four zoom bands map to the four levels. In each band, nodes of that level are cards; their parents draw as labelled
frames around them; deeper levels collapse to a count ("6 shots"). Zooming further into a shot shows its angles.

```
far                                                             near
[ Movement 8: LA raid ]  →  [ Scene ]  →  [ Beat ]  →  [ Shot 04 subway run ]
                                                         ├ angle: long view
                                                         ├ angle: over shoulder ──cut──▶ angle: glasses POV
```

A card shows the title, the state, the two-sentence summary, one thumbnail (the selected image, else the newest
candidate, marked as a candidate) and counts of prompts, images and alternates.

Editing, all by direct manipulation:

- Drag a node along the timeline to reorder it, between lanes to rebranch it, or onto another parent of the right
  level to regroup it.
- Drag from a node's edge to another node to wire them, then pick the link kind.
- Select several nodes and choose "Group as alternates". The group draws as a stack; one member can be marked chosen.
  Unchosen members stay.
- Add a sub-node from any node.
- Select a node and the sidebar shows five panels matching its folders, in this order: story, script, images,
  vo+sounds, notes, with the summary above them. Text panels are read-only with an "open file" action; the images
  panel has select and unselect; the notes panel accepts a typed note. With several nodes selected, the sidebar
  shows each node's panels in turn.

Owner said: each node on the timeline reads as a constellation. **Call.** At any zoom band a node draws as a small
cluster: its own card with its children as points around it, so the timeline is a row of clusters joined by wires.

Keyboard (owner said arrows, Enter and space; the rest is a call):

- Left and right arrows move the selection along the timeline. Up and down move between branch lanes.
- Enter zooms into the selected node, one level. Escape zooms back out one level.
- Hold the space bar and drag to pan.

**Call.** Deleting a node with children asks first and moves the children to the unplaced tray. An order toggle
switches the drawn sequence between causal and audience links.

### Summaries

Owner said: the LLM working with Vizzer writes them, about two sentences, shown on nodes.

**Call.** The mechanism mirrors owner questions:

1. `python3 vizzer/engine story summaries pending` prints a packet: each node whose combined text (its `story` and `script` folders and its prompts) is long (more than about 600 characters) and has no summary for the current text hash.
2. The agent in the session writes one summary per node and submits them with
   `python3 vizzer/engine story summaries write`.
3. Vizzer validates each: the node exists, the hash still matches the text, at most two sentences and about 320
   characters. It stores them in `<store>/summaries.json` with the hash, time and the model name as
   metadata.
4. The install note in `AGENTS.md`/`CLAUDE.md` tells any agent to clear pending summaries during a refresh.

When the text changes, the old summary stays on the node marked "stale" until replaced. The owner can type a summary
by hand; a hand-written summary is pinned and is never regenerated. Nodes with short text show the text itself.
Nodes with no text of their own (often movements and scenes) get a summary rolled up from their children's
summaries, by the same packet mechanism. Summaries update on refresh, not as he types.

### Thumbnails

Owner said: image nodes show a thumbnail at a set size, and the picked one is larger than the unpicked, for example
twice the size.

**Call.** There is one base thumbnail size per zoom band. A `selected` image draws at twice the base size and a
`candidate` at the base size, both on a node's card and in its image strip. Among alternates, the chosen member's
card draws at twice the size of the others. The base size is a single setting in `[story_graph]`.

Owner said: Midjourney shot images are not in the project yet. They arrive through each node's `images` folder
(see Node folders). The 799 image files already in the project are Blender preview frames and textures and are not
attached by the seed. A URL can be recorded beside a prompt as a reference link but is never fetched, so the
loopback and no-dependency rules hold.

**Call.** Cards must not load originals. Vizzer keeps small cached thumbnails
(about 256 px on the long edge) in its generated directory, regenerable and out of the graph file. How they are
produced without adding a dependency is left to the builder (the existing `images.py` validators and the macOS
`sips` tool are both available); where no thumbnail can be made, the card shows a labelled placeholder, never the
full file.

### Installing into Spurious Interrupt

**Call.** Installing Vizzer into the Spurious Interrupt folder and running the first seed is part of this work.
That project has no spec tree, so a story-only project shows the Story graph and the project library and hides the
empty work views.

**Call.** The 60 ms limit is tested against a synthetic fictional graph of at least Spurious Interrupt's size
(about 10 movements, 60 shots, 200 images). A measured run on the owner's real folder is his acceptance check, not
an automated test.

## Left to the builder

- Canvas rendering details, hit-testing and layout of frames, within the 60 ms limit.
- Exact JSON layout inside the fields above, and the journal format.
- Thumbnail production mechanism.
- Heuristics for the wiki seed, provided the result lands as `proposed` and is fully editable.
- Served route names and module layout, following `serve_extensions.py`.
- Test fixtures: a small fictional story project, not Spurious Interrupt's own files.

## Proposed Stories (additive; need owner confirmation before any is built)

1. **Story graph store**: the graph file, schema, journal, validated served writes, the agent change-set command
   and the owner-only fields.
2. **Story wiki seed**: first import that copies existing content into node folders with recorded origins,
   unplaced tray, non-destructive re-import, "original changed" flag.
3. **Story graph view**: four zoom bands, frames, cards, pan and zoom.
4. **Story graph editing**: place, regroup, wire with link kinds, add sub-nodes, angles within a shot.
5. **Alternates**: group by selection, stack display, chosen member.
6. **Node folders and sidebar panels**: the five folders created with each node, the matching panels, images
   with candidate or selected, thumbnails, sound playback.
7. **Agent-written summaries**: packet, validated write, stale and pinned handling, roll-ups.

8. **Keyboard navigation**: arrows, Enter, Escape, space-drag pan.

Suggested build order: 1, 2, 3, 4, then 5, 6, 7 and 8 in any order.

## Open questions for the owner

1. The Spurious Interrupt folder is not under Git (its `.git` is a stub directory), so the only history of graph
   edits would be Vizzer's own journal. Default: rely on the journal and do not initialise Git there.
