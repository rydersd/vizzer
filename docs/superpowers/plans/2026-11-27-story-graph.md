# Story Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a story mode to Vizzer: a branching timeline of story nodes (movements → scenes → beats → shots → angles) with per-node content folders, agent-written summaries and hand editing, first used by Spurious Interrupt.

**Architecture:** Story data is a separate data set from the work graph. One authored `graph.json` in a configured store folder is the contract (later read by illmater); node content lives in five folders per node beside it. Python owns the store, validation, seeding, summaries and served routes; a standalone browser page (same pattern as `developer_flow`) owns layout, drawing and interaction through pure, Node-testable JavaScript modules.

**Tech Stack:** Python ≥ 3.9 standard library only; vanilla JavaScript on 2D canvas; pytest; Node `.cjs` tests; headless-Chrome smoke tests following `tests/browser_work_navigation_smoke.js`.

**Spec:** [2026-11-26-story-graph-design.md](../specs/2026-11-26-story-graph-design.md). Executors read it in full before any task.

## Global Constraints

- No new dependencies, no network calls, no API keys. Python stays importable on 3.9.
- Every interaction (pan, zoom, select, drag, wire, open a node) completes in ≤ 60 ms on the synthetic graph in Task 8.
- Vizzer writes only inside the store folder and its own generated output directory. It never writes to, moves or deletes any other project file.
- The store path must resolve inside the project root, and neither it nor any file written in it may be a symlink. Writes are atomic (temp file + `os.replace`), as in `story_edits.py`.
- Owner-only operations: `set_state`, `select_image`, `unselect_image`, `choose_alternate`, `pin_summary`. They are accepted only with `actor="owner"` (served, loopback, CSRF-checked). The CLI always passes `actor="agent"`.
- Nothing raises a node's `state` except `set_state`. Seeded nodes are `proposed` unless the source states otherwise.
- **Illmater contract:** `graph.json` carries `"schema": 1`. `story_graph_model.py` imports nothing from the rest of Vizzer, so illmater can vendor it. Unknown top-level and per-node fields are preserved on every load → save round trip, so illmater can add its own ids later without a Vizzer change.
- Story nodes never enter the work graph (`Graph`, roadmap, dashboard, completion sheet, constellation).
- Existing story reader, edit queue and work views are not modified.
- Tests use the fictional fixture in `tests/fixtures/story_project/`, never Spurious Interrupt's files.
- Log lines use the module logger pattern already in the file being edited; no `print()` outside CLI output.
- Product spec is append-only: Task 0 adds Stories and one `current-behavior.md` section; no existing Story is edited.
- Node `.cjs` tests use `tests/story_graph_test_helper.cjs` (Task 8 step 1): `test(name, fn)` prints `PASS <name>` or
  `FAIL <name>: <message>`, runs only names matching `process.argv[2]` when given, and exits 1 on any failure.
  Node and browser tests are a declared local gate, not CI; PR bodies list them separately.
- Owner rulings 2026-11-27 ("start with your recs"): prompt packages seed one shot per numbered section; audience
  order may intercut scenes (frames split into segments); seeded nodes are `proposed` with the wiki's stated state
  recorded as `wiki_state` and a one-click confirm; the Spurious Interrupt `AGENTS.md` gets Vizzer's managed note
  after a backup; Stories split as proposed; inline rename; movement and scene cards prefer roll-ups; Vizzer's
  product identity adopted. Marked "(ruling)" below.
- Added 2026-11-27 after the story assessment: guard tests marked "(assessment)" below route its high-surprise
  entries; they are part of their task's Step 1.

## Review Focus

1. **Awkward names.** A store folder named `Spurious Interrupt - viz`, the folder `vo+sounds`, and titles with slashes, quotes, emoji or 200 characters must all produce working paths and URLs. (Tests in Tasks 2 and 7.)
2. **A damaged or hand-edited `graph.json`.** Loading must fail with a clear message and must never overwrite the file; the page shows the error instead of an empty graph. (Tests in Tasks 2 and 8.)
3. **Two writers at once.** A browser tab and an agent command, or two tabs, writing against the same revision: the second gets a conflict, and no write is lost. (Tests in Tasks 2 and 7.)
4. **Unexpected files in content folders.** A 300 MB video in `images`, a binary in `story`, a file named `../../x`, an upload that claims to be a PNG and is not. The panel lists what it cannot show, never reads past its size cap, and uploads cannot escape the node folder. (Tests in Tasks 6 and 7.)
5. **Structures that loop or straddle.** A node moved under its own descendant, a causal cycle, an alternate group whose member is moved to another parent, a link to a deleted node. Each is refused or repaired by a stated rule, and the layout terminates. (Tests in Tasks 1, 2 and 8.)

## File Structure

| File | Responsibility |
|---|---|
| `src/vizzer/story_graph_model.py` | Dataclasses, constants, `from_dict`/`to_dict`, `validate`. No Vizzer imports. |
| `src/vizzer/story_graph_store.py` | Store location, load, atomic save, revisions, snapshots and undo, node folders, `apply` operations, layout report. |
| `src/vizzer/story_graph_seed.py` | First import and re-import: copy existing content into node folders with origins. |
| `src/vizzer/story_graph_summaries.py` | Text hashing, pending packet, validated write, pin, stale detection. |
| `src/vizzer/story_graph_thumbs.py` | Cached thumbnails. |
| `src/vizzer/story_graph_http.py` | `StoryGraphHttpExtension`. |
| `src/vizzer/render/story_graph.py` | Renders `story-graph.html`. |
| `src/vizzer/render/story_graph_assets/` | `shell.html`, `app.css`, `layout.js`, `keys.js`, `canvas.js`, `edit.js`, `sidebar.js`, `boot.js`. |
| `src/vizzer/cli.py`, `serve_extensions.py`, `install.py`, `pyproject.toml` | Registration only. |
| `tests/test_story_graph_*.py`, `tests/story_graph_*.cjs`, `tests/browser_story_graph_smoke.js` | Tests. |
| `tests/fixtures/story_project/` | Fictional story project ("Lantern Road"). |
| `product-spec/stories/story-graph-*.md`, `docs/story-graph-contract.md` | Spec Stories and the file contract. |

Configuration read by every task:

```toml
[story_graph]
store = "Spurious Interrupt - viz"   # required; presence enables story mode
thumb_px = 96                         # base thumbnail size; selected draws at 2x

[story_graph.seed]
movements = "wiki/story/outline.md#Causal chronology — what happens in the world"
scenes = ["wiki/story/sections/*/README.md"]
beats = ["wiki/story/opening-scene.md#Beats"]
shots = ["wiki/story/prompts/*"]
```

---

### Task 0: Spec Stories and contract document

**Files:**
- Create: `product-spec/stories/story-graph-store.md`, `story-graph-seed.md`, `story-graph-view.md`, `story-graph-editing.md`, `story-graph-alternates.md`, `story-graph-node-folders.md`, `story-graph-summaries.md`, `story-graph-keyboard.md`
- Create: `docs/story-graph-contract.md`
- Modify: `product-spec/current-behavior.md` (append a "Story graph" section), `product-spec/changes.md` (append one entry)

- [ ] **Step 1:** Write the eight Stories in the format of `product-spec/stories/intake-served-write-durability.md`: `Status: specced`, `Release: R1`, `Tags: story-graph`, an `Origin` naming the design doc and the owner's approval of 2026-11-27, `Acceptance` bullets copied from the matching design section, and `Named tests` listing the test names from the tasks below as `(planned)`. `Deps` follow: seed, view, summaries, node-folders → store; editing, alternates, keyboard → view.
- [ ] **Step 2:** Write `docs/story-graph-contract.md`: every field of `graph.json` and `summaries.json` from Task 1 and Task 5, the folder layout, the schema number, and the rule that unknown fields are preserved. This is the page illmater's integration will be written against.
- [ ] **Step 3:** Run `python3 vizzer/engine refresh && python3 vizzer/engine check`. Expected: exit 0, eight new Stories listed.
- [ ] **Step 4:** Commit.

### Task 1: Model and validation

**Files:**
- Create: `src/vizzer/story_graph_model.py`
- Test: `tests/test_story_graph_model.py`

**Interfaces — Produces:**

```python
SCHEMA = 1
LEVELS = ("movement", "scene", "beat", "shot", "angle")      # strict parent → child order
STATES = ("owner-established", "proposed", "historical", "open")
LINK_KINDS = ("causal", "audience", "cut", "related")
ORDER_KINDS = ("causal", "audience")
CONTENT_FOLDERS = ("story", "script", "images", "vo+sounds", "notes")

@dataclass
class Origin: file: str; path: str; anchor: str; sha256: str
@dataclass
class Node:
    id: str; level: str; title: str; parent: str | None; order: int
    state: str; wiki_state: str | None; folder: str; lanes: dict[str, int]; selected: list[str]
    origins: list[Origin]; extra: dict            # unknown fields, preserved
@dataclass
class Link: id: str; source: str; target: str; kind: str; label: str; extra: dict
@dataclass
class AlternateGroup: id: str; members: list[str]; chosen: str | None; extra: dict
@dataclass
class StoryGraph:
    schema: int; revision: int; next_id: int
    nodes: dict[str, Node]; links: list[Link]; alternates: list[AlternateGroup]
    unplaced: list[str]; extra: dict

def empty_graph() -> StoryGraph
def from_dict(data: dict) -> StoryGraph        # raises StoryGraphFormatError
def to_dict(graph: StoryGraph) -> dict
def validate(graph: StoryGraph) -> list[str]   # human-readable problems, [] when sound
def new_id(graph: StoryGraph, prefix: str) -> str   # "n0001", "l0001", "a0001"; bumps next_id
def children(graph: StoryGraph, node_id: str | None) -> list[Node]   # sorted by order
```

Ids are `<prefix><next_id zero-padded to 4>` and are never reused. A link endpoint is a node id or an alternate-group id. `unplaced` holds ids of nodes with `parent=None` that are not movements.

`validate` reports, each as one message: unknown level, state or link kind; a parent that is missing or not exactly one level above; a node that is its own ancestor; a link endpoint that does not exist; a `causal` or `audience` cycle; an alternate group with fewer than two members, members of different parents or levels, a node in two groups, or a `chosen` id that is not a member; a `selected` entry with a path separator; a `wiki_state` that is not `None` or one of `STATES`.

`wiki_state` (ruling) is the state the copied source text states, recorded by the seed. It is information only:
nothing reads it to change `state`.

- [ ] **Step 1: Write the failing tests**

```python
def test_round_trip_preserves_unknown_fields():
    data = to_dict(empty_graph()); data["illmater"] = {"project": "x"}
    data["nodes"] = {"n0001": {**_node("n0001", "movement"), "illmater_id": "abc"}}
    assert to_dict(from_dict(data)) == data

def test_parent_must_be_exactly_one_level_above():
    g = _graph(_node("n0001", "movement"), _node("n0002", "beat", parent="n0001"))
    assert any("n0002" in p and "scene" in p for p in validate(g))

def test_node_cannot_be_its_own_ancestor(): ...          # n1.parent=n2, n2.parent=n1 → reported, validate returns
def test_causal_cycle_is_reported(): ...                 # a→b→a causal → one message naming both
def test_related_cycle_is_allowed(): ...                 # a→b→a related → []
def test_alternates_must_share_parent_and_level(): ...
def test_node_in_two_alternate_groups_is_reported(): ...
def test_new_id_never_reuses(): ...                      # new_id twice → "n0001", "n0002"; next_id == 3
def test_from_dict_rejects_wrong_schema(): ...           # schema 2 → StoryGraphFormatError naming 2 and 1
def test_unknown_fields_on_links_and_groups_survive(): ... # (assessment) extra keys on a link and a group round-trip
def test_wiki_state_must_be_a_state_or_none(): ...       # (ruling) "canon" → reported; None and "open" → []
```

- [ ] **Step 2:** Run `python3 -m pytest tests/test_story_graph_model.py -v`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the module. `validate` must terminate on cyclic parents (track visited ids).
- [ ] **Step 4:** Run the same command. Expected: all pass.
- [ ] **Step 5:** Commit.

### Task 2: Store, operations, undo and node folders

**Files:**
- Create: `src/vizzer/story_graph_store.py`
- Test: `tests/test_story_graph_store.py`

**Interfaces — Consumes:** everything from Task 1; `Config.get(dotted, default)`.

**Produces:**

```python
class StoryGraphError(ValueError)
class StoryGraphConflict(StoryGraphError)       # revision mismatch
class StoryGraphForbidden(StoryGraphError)      # owner-only op from an agent

def enabled(cfg: Config) -> bool                               # story_graph.store is a non-empty string
def store_dir(root: Path, cfg: Config) -> Path                 # validated, created on first write
def load(root: Path, cfg: Config) -> StoryGraph                # empty_graph() when graph.json is absent
def apply(root: Path, cfg: Config, ops: list[dict], *, actor: str,
          expected_revision: int | None = None) -> StoryGraph
def undo(root: Path, cfg: Config) -> StoryGraph
def node_dir(root: Path, cfg: Config, node: Node) -> Path
def layout_report(root: Path, cfg: Config) -> list[dict]       # [{"kind", "path", "repaired"}]
def slug(title: str) -> str
```

Store layout: `<store>/graph.json`, `<store>/summaries.json`, `<store>/snapshots/<revision>.json` (last 100 kept), `<store>/nodes/<id>-<slug>/{story,script,images,vo+sounds,notes}/`, `<store>/removed/`.

`slug`: lowercase; runs of anything outside `a-z0-9` become one `-`; trimmed; at most 40 characters; `"node"` when empty. `Node.folder` is `nodes/<id>-<slug>`, set at creation and never changed by a rename.

`apply` and `undo` hold an exclusive `fcntl.flock` on `<store>/.lock` for the whole read-check-write, so two
processes cannot both pass the revision check (assessment). `apply` runs all ops against a copy, calls `validate`, and writes only if there are no problems (otherwise raises `StoryGraphError` with the problems). On success it saves the previous file as a snapshot, bumps `revision` by one and writes atomically. A stale `expected_revision` raises `StoryGraphConflict` before anything changes. `undo` is multi-step: each call steps back one more revision through the snapshots (an undo pointer is kept in the
graph's `extra`; a new `apply` clears it). It moves folders the undone change created to `removed/`, and folders it
brings back from `removed/` to `nodes/`.

Operations (`op` plus fields):

| `op` | Fields | Effect |
|---|---|---|
| `add_node` | `level`, `title`, `parent`, optional `after`, optional `wiki_state` | New node, state `proposed`, five empty folders created. |
| `rename_node` | `id`, `title` | Title only. |
| `move_node` | `id`, `parent`, `order` | Regroup or reorder. If it leaves an alternate group's parent, it is removed from the group; a group left with one member is dissolved. |
| `set_lane` | `id`, `order_kind`, `lane` | Branch lane for one order. |
| `delete_node` | `id` | Children become unplaced (`parent=None`, added to `unplaced`); links touching it are removed; its folder moves to `removed/`. |
| `add_link` / `remove_link` | `source`, `target`, `kind`, `label` / `id` | |
| `group_alternates` / `ungroup_alternates` | `members` / `id` | Grouping moves every link between a member and a non-member onto the group id. Ungrouping, or a group dissolving to one member, moves the group's links to the chosen member, else the first. |
| `add_note` | `id`, `text` | Writes `notes/<UTC timestamp>.md`. |
| `set_state`, `select_image`, `unselect_image`, `choose_alternate` | owner-only | `StoryGraphForbidden` unless `actor == "owner"`. |

`layout_report` compares `<store>/nodes/` with the graph: a missing node folder or content subfolder is recreated (`repaired: True`); a folder no node owns, or a node folder that was renamed, is reported with `repaired: False` and left alone.

- [ ] **Step 1: Write the failing tests**

```python
def test_add_node_creates_the_five_folders(tmp_project):
    g = apply(root, cfg, [{"op": "add_node", "level": "movement", "title": "Act One", "parent": None}], actor="agent")
    d = node_dir(root, cfg, g.nodes["n0001"])
    assert sorted(p.name for p in d.iterdir()) == ["images", "notes", "script", "story", "vo+sounds"]

def test_store_name_with_spaces_and_awkward_titles(tmp_project): ...   # store "Lantern Road - viz"; title 'a/b "c" 🚀'*30 → folder exists, slug ≤ 40, inside store
def test_rename_keeps_folder(tmp_project): ...
def test_stale_revision_conflicts_and_writes_nothing(tmp_project): ...  # second apply with expected_revision=0 → StoryGraphConflict; file bytes unchanged
def test_agent_cannot_set_state_select_or_choose(tmp_project): ...      # each → StoryGraphForbidden; revision unchanged
def test_owner_can_set_state(tmp_project): ...
def test_invalid_result_is_refused(tmp_project): ...                    # move a scene under its own beat → StoryGraphError; file unchanged
def test_delete_moves_folder_and_unplaces_children(tmp_project): ...
def test_undo_restores_deleted_node_and_folder(tmp_project): ...
def test_moving_an_alternate_to_another_parent_leaves_the_group(tmp_project): ...
def test_corrupt_graph_json_raises_and_is_not_overwritten(tmp_project): ...  # write "{not json"; load raises StoryGraphError; a following apply raises too; bytes unchanged
def test_store_outside_root_or_symlinked_is_refused(tmp_project): ...
def test_layout_report_recreates_missing_and_flags_foreign(tmp_project): ...
def test_snapshots_are_capped_at_100(tmp_project): ...
def test_two_processes_cannot_lose_a_write(tmp_project): ...      # (assessment) two processes apply at the same expected_revision → one succeeds, one StoryGraphConflict; final graph holds exactly the winner's op
def test_undo_twice_steps_back_two_revisions(tmp_project): ...    # (assessment)
def test_undo_of_add_moves_folder_to_removed(tmp_project): ...    # (assessment) layout_report is clean afterwards
def test_grouping_moves_member_links_to_group(tmp_project): ...   # (assessment)
def test_dissolving_group_repoints_links_to_survivor(tmp_project): ...  # (assessment) validate() == [] afterwards
```

- [ ] **Step 2:** Run `python3 -m pytest tests/test_story_graph_store.py -v`. Expected: FAIL.
- [ ] **Step 3:** Implement. Hold the same process-wide mutation lock other served writes use when called from the server (the HTTP task passes `ctx.mutation_guard()`); the CLI path relies on the revision check.
- [ ] **Step 4:** Run again. Expected: all pass.
- [ ] **Step 5:** Commit.

### Task 3: CLI — `story apply`, `story undo`, layout check

**Files:**
- Modify: `src/vizzer/cli.py` (`_parser`, `main`, `_check`)
- Test: `tests/test_story_graph_cli.py`

**Interfaces — Consumes:** `story_graph_store.apply/undo/layout_report/enabled`. **Produces:** commands `story apply --file <ops.json>`, `story undo`, and `check` output lines.

- `story apply` reads `{"expected_revision": int | null, "ops": [...]}` with the existing `_read_request_file`, calls `apply(..., actor="agent")`, prints `story graph revision <n>`, exit 0. `StoryGraphConflict` → exit 3; other `StoryGraphError` → exit 2 with the problems on stderr.
- Every `story` command exits 2 with `story graph is not configured` when `enabled(cfg)` is false.
- `check` appends one line per `layout_report` entry and one per `validate` problem when story mode is enabled; unrepaired entries and problems make `check` exit non-zero.

- [ ] **Step 1:** Tests: `test_story_apply_adds_node`, `test_story_apply_refuses_owner_only_op` (exit 2, message names the op), `test_story_apply_conflict_exit_3`, `test_story_commands_need_configuration`, `test_check_reports_foreign_folder`.
- [ ] **Step 2–4:** Run `python3 -m pytest tests/test_story_graph_cli.py -v` red, implement, green.
- [ ] **Step 5:** Commit.

### Task 4: Seed — copy existing content into the structure

**Files:**
- Create: `src/vizzer/story_graph_seed.py`, `tests/fixtures/story_project/` (fictional "Lantern Road": an outline table with 3 rows, 3 section READMEs where two rows link one folder, one scene page with a 4-item beat list, 7 prompt files `01`, `02`, `02a`, `03` plus a pairs file stating two alternatives, one prompt duplicated inside a combined page, and an `art/` folder with 2 PNGs)
- Modify: `src/vizzer/cli.py` (`story seed`)
- Test: `tests/test_story_graph_seed.py`

**Interfaces — Consumes:** Task 2. **Produces:**

```python
@dataclass
class SeedReport: created: int; copied: int; duplicates_skipped: int; unplaced: int; changed_originals: list[str]
def seed(root: Path, cfg: Config, *, dry_run: bool = False) -> SeedReport   # dry_run writes nothing; the report lists the planned tree
def changed_originals(root: Path, cfg: Config) -> list[dict]   # [{"node", "file", "path"}] where the original's hash differs
def pull_original(root: Path, cfg: Config, node_id: str, file: str) -> Path   # copies the current original in as "<stem>.updated-<date><ext>"
```

Rules the tests pin (heuristics beyond these are the implementer's, per the spec):

- Movements: one per row of the Markdown table under the `movements` heading; title from the row's second cell; the row text is copied to `story/outline.md`.
- Scenes: one per `scenes` match, parented to the first movement whose row links that folder; the file is copied to `story/`.
- Beats: one per list item, table row or `###` subheading under each `beats` anchor, parented to the scene seeded from that page; the item text is copied out as its own file in `story/`.
- Shots: one per `shots` file, as siblings in filename order, except that a `.md` file with numbered `##` sections
  (`## 1 — …`, `## 2 — …`) seeds one shot per section, titled from the heading, with every prompt in that section
  (storyboard and graphic-novel page alike) copied into the shot's `images/` folder (ruling). Otherwise: lettered files (`02a`) are separate shots, not angles. The file is copied to `images/` (it is a prompt). A shot with no beat goes under a placeholder scene and beat named after its filename stem's package, state `proposed`.
- Script: within any copied scene or beat source, a section whose heading contains `dialogue` or `script`
  (case-insensitive) is copied to that node's `script/` folder instead of `story/` (design: "dialogue and action lines
  into `script`").
- Alternates are created only from a file that states alternatives outright.
- Text identical to something already copied to the same node is skipped and counted.
- Every copy records an `Origin` with the original's path, anchor and SHA-256. Originals are never modified. The store folder and Vizzer's own folder are excluded from every glob.
- Only `.md` and `.txt` are copied. Images and other assets are never seeded.
- A second `seed` adds only originals whose `(path, anchor)` is not already an origin, as unplaced nodes; it never moves, renames, relinks or deletes anything.
- All seeded nodes go through `apply(..., actor="agent")` and are `proposed`. When a node's copied source text
  contains one of the four state words, the first found is recorded as `wiki_state` (ruling). A re-seed updates
  `wiki_state` when the wiki's word changes and never touches `state`.

- [ ] **Step 1:** Tests: `test_seed_builds_four_levels_from_fixture`, `test_originals_are_byte_identical_after_seed` (hash the whole fixture before and after), `test_beat_text_is_copied_out_as_its_own_file`, `test_dialogue_section_is_copied_to_script`, `test_lettered_prompt_is_a_sibling_shot`, `test_stated_alternatives_become_a_group`, `test_duplicate_prompt_is_copied_once`, `test_images_are_not_seeded`, `test_reseed_only_adds_unplaced_and_keeps_owner_edits`, `test_store_is_excluded_from_globs`, `test_changed_original_is_flagged_and_pull_adds_a_file`, `test_orphan_shot_gets_placeholder_parents`, `test_dry_run_writes_nothing` (assessment), `test_beats_from_subheadings` (assessment),
  `test_numbered_package_seeds_one_shot_per_section` (ruling), `test_seeded_state_is_proposed_with_wiki_state` (ruling).
  The CLI gets `story seed --dry-run`.
- [ ] **Step 2–4:** Run `python3 -m pytest tests/test_story_graph_seed.py -v` red, implement, green.
- [ ] **Step 5:** Commit.

### Task 5: Agent-written summaries

**Files:**
- Create: `src/vizzer/story_graph_summaries.py`
- Modify: `src/vizzer/cli.py` (`story summaries pending`, `story summaries write --file`), `src/vizzer/install.py` (one paragraph in the registered agent note)
- Test: `tests/test_story_graph_summaries.py`

**Produces:**

```python
LONG_TEXT = 600; MAX_SUMMARY = 320; MAX_SENTENCES = 2; MAX_FILE_BYTES = 262144
def node_text(root, cfg, graph, node_id) -> str        # story/ + script/ + prompt text in images/, files sorted by name
def text_sha256(text: str) -> str
def pending(root, cfg) -> list[dict]   # {"node_id","level","title","kind": "text"|"rollup","text_sha256","text"}
def write(root, cfg, records: list[dict]) -> int       # records: {"node_id","text_sha256","summary","model"}
def pin(root, cfg, node_id: str, summary: str) -> None # owner-only path; called from HTTP
def summaries_view(root, cfg) -> dict[str, dict]       # node_id → {"text","stale","pinned","kind"}
```

- A node with own text longer than `LONG_TEXT` is `kind: "text"`. A movement or scene with at least one child that has a summary is `kind: "rollup"`, even when it has text of
  its own (ruling); any other node with no own text and a summarised child is a rollup too; its `text` is the children's summaries in order and its hash is over that text.
- `write` stores every valid record and returns the rejected ones with reasons (CLI exits 2 if any were rejected).
  A record is rejected if it names a missing node, a hash that no longer matches, a pinned node, more than two sentences, more than 320 characters, or an empty summary. A sentence ends at `.`, `!` or `?` followed by whitespace or the end, except after a short abbreviation (`Mr`, `Mrs`,
  `Ms`, `Dr`, `St`, `vs`, `etc`, `U.S`, single capital letters).
- A stored summary whose hash no longer matches is returned with `stale: True` and stays until replaced. Pinned summaries are never pending and never stale.
- Files over `MAX_FILE_BYTES` or not decodable as UTF-8 are skipped by `node_text`.
- `summaries.json` is `{"schema": 1, "summaries": {node_id: {"text","text_sha256","at","model","pinned","kind"}}}`. `model` is metadata only.
- Install note text: "When the story graph is enabled, run `python3 vizzer/engine story summaries pending`; write at most two sentences per node and submit them with `story summaries write --file`."

- [ ] **Step 1:** Tests: `test_long_text_is_pending_short_is_not`, `test_write_then_not_pending`, `test_text_change_marks_stale_and_pending_again`, `test_three_sentences_rejects_that_record_only`, `test_abbreviations_are_not_sentence_ends` (assessment), `test_stale_hash_rejected`, `test_pinned_is_never_pending_or_overwritten`, `test_rollup_from_child_summaries`, `test_movement_prefers_rollup_over_own_text` (ruling), `test_binary_and_oversize_files_are_skipped`.
- [ ] **Step 2–4:** Run `python3 -m pytest tests/test_story_graph_summaries.py -v` red, implement, green.
- [ ] **Step 5:** Commit.

### Task 6: Thumbnails

**Files:**
- Create: `src/vizzer/story_graph_thumbs.py`
- Test: `tests/test_story_graph_thumbs.py`

**Produces:** `thumbnail(image: Path, cache: Path) -> Path | None` and `THUMB_EDGE = 256`

- One cache size: 256 px on the long edge (design: "about 256 px on the long edge"). The page draws it at `thumb_px`
  CSS pixels, or `2 * thumb_px` when selected, so one cached file serves both.
- Cache file is `<cache>/<sha256 of image bytes>-256.png`; an existing cache file is returned without work.
- The source is first checked with the existing `vizzer.images` validators; anything that fails, or is larger than 64 MB, returns `None`.
- Produced with `sips -Z 256 -s format png` when `shutil.which("sips")` exists (10 s timeout); otherwise `None`. The caller draws a labelled placeholder for `None`; it never serves the original as a thumbnail.

- [ ] **Step 1:** Tests: `test_non_image_returns_none`, `test_oversize_returns_none`, `test_cache_hit_does_not_invoke_tool` (monkeypatch `subprocess.run` to fail), `test_missing_sips_returns_none` (monkeypatch `shutil.which`), `test_thumbnail_is_made_when_sips_exists` (skipped unless `sips` is present).
- [ ] **Step 2–4:** Run `python3 -m pytest tests/test_story_graph_thumbs.py -v` red, implement, green.
- [ ] **Step 5:** Commit.

### Task 7: Served routes

**Files:**
- Create: `src/vizzer/story_graph_http.py`
- Modify: `src/vizzer/serve_extensions.py` (append `StoryGraphHttpExtension()` to `SERVE_EXTENSIONS`)
- Test: `tests/test_story_graph_http.py` (harness as in `tests/test_developer_view_http.py`)

**Consumes:** Tasks 2, 4, 5, 6; `ServeRequestContext`. **Produces** (all under `/api/story-graph`, 404 when not enabled):

| Route | Result |
|---|---|
| `GET /api/story-graph` | `{"graph": to_dict, "summaries": summaries_view, "changed": changed_originals, "thumb_px": int}`; a load failure returns 500 `{"error": message}`. |
| `GET /api/story-graph/node?id=` | `{"id", "folders": {name: [{"name","kind": "text"\|"image"\|"audio"\|"other","size","text"?,"too_large"?}]}}`. Text content is included only for UTF-8 files up to 262144 bytes. |
| `GET /api/story-graph/file?id=&folder=&name=` | The file's bytes with a type from a fixed extension table. |
| `GET /api/story-graph/thumb?id=&name=` | The cached 256 px PNG. When not cached yet: 202 with no body, and the image is queued for a single background worker thread; the page shows a placeholder and retries. Never runs `sips` inside the request (assessment). |
| `POST /api/story-graph/apply` | Body `{"expected_revision","ops"}` → `apply(..., actor="owner")`. Conflict → 409; other errors → 400 with problems. |
| `POST /api/story-graph/undo` | |
| `POST /api/story-graph/upload?id=&name=` | Raw body saved into the node's `images/`; validated with `vizzer.images`; at most 64 MB; an existing name gets a numeric suffix. |
| `POST /api/story-graph/pin-summary` | `{"id","summary"}`. |
| `POST /api/story-graph/pull-original` | `{"id","file"}`. |

Every POST requires `ctx.same_origin()`, the CSRF token and `ctx.mutation_guard()`, exactly as `DeveloperFlowHttpExtension.post` does. `folder` must be one of `CONTENT_FOLDERS`; `name` must be a single path component and the resolved path must stay inside the node folder.

- [ ] **Step 1:** Tests: `test_get_graph_disabled_is_404`, `test_owner_apply_sets_state`, `test_apply_conflict_is_409`, `test_post_without_csrf_is_refused`, `test_file_name_traversal_is_refused` (`name=../../graph.json`, `name=a/b`, `folder=..`), `test_vo_sounds_folder_is_reachable` (`folder=vo%2Bsounds`), `test_upload_of_non_image_is_refused_and_writes_nothing`, `test_upload_name_collision_gets_suffix`, `test_large_text_file_is_listed_not_inlined`, `test_corrupt_graph_returns_500_with_message`,
  `test_uncached_thumb_returns_202_and_queues` (assessment), `test_owner_select_image_persists` (assessment),
  `test_pin_summary_route` (assessment), `test_pull_original_adds_file` (assessment).
- [ ] **Step 2–4:** Run `python3 -m pytest tests/test_story_graph_http.py -v` red, implement, green.
- [ ] **Step 5:** Commit.

### Task 8: Timeline layout and the view

**Files:**
- Create: `src/vizzer/render/story_graph.py`, `src/vizzer/render/story_graph_assets/{shell.html,app.css,layout.js,canvas.js,boot.js}`
- Modify: `src/vizzer/cli.py` (`_render_graph`: add `story_graph` beside `developer_flow`), `pyproject.toml` (package data `story_graph_assets/*`)
- Test: `tests/story_graph_layout.cjs`, `tests/test_render_story_graph.py`, `tests/browser_story_graph_smoke.js`

**Produces:**

```python
def render(cfg: Config, root: Path) -> dict[str, str]   # {} when disabled, else {"story-graph.html": html}
```

```js
// layout.js — pure, no DOM; exported for Node with `if (typeof module !== 'undefined') module.exports = {...}`
const BANDS = ['movement', 'scene', 'beat', 'shot', 'angle'];
function layoutTimeline(graph, {order, band, thumbPx}) →
  {cards: [{id, x, lane, w, h, scale, childIds}], frames: [{id, x, w, laneMin, laneMax}],
   wires: [{from, to, kind, branch}], width, lanes}
// frames: [{id, segments: [{x, w}], laneMin, laneMax}] — one segment per contiguous run of descendants (ruling)
function hitTest(layout, x, y) → id | null
function bandForZoom(zoom) → 0..4
```

Layout rules:

- Cards are the nodes at `band`; each ancestor draws as a frame spanning its descendants; descendants below the band are not cards.
- Sequence along x (ruling: intercutting): the band's nodes are first listed in hierarchy order (depth-first by
  `order`). Links of the active order kind between any two band-level nodes, in any parents, are then applied as
  constraints by a stable topological sort that keeps hierarchy order wherever the links allow; links that would
  form a cycle are ignored for ordering and still drawn. A link to a node above or below the band applies to its
  band-level descendants or ancestor. Each ancestor frame is drawn as one segment per contiguous run of its
  descendants, so an intercut scene shows as several labelled segments.
- Lane 0 is the main line. An alternate group occupies consecutive x positions' worth of one column: the chosen member (or the first, when none is chosen) on lane 0 and the others on lanes 1…n, with wires forking before and rejoining after. A stored `lanes[order]` moves a node to that lane. A node with several outgoing links in the active order forks one lane per extra target.
- `scale` is 2 for the chosen member of an alternate group and 1 otherwise. Card thumbnails draw at `thumbPx`, or `2 * thumbPx` for a selected image.
- Each card lists `childIds`; `canvas.js` draws them as points around the card (the constellation) and deeper levels as a count.

`canvas.js` draws the layout on one 2D canvas, redrawing only on change (follow the idle-repaint approach in `constellation/canvas.js`); wheel zoom moves between bands with `bandForZoom`. `shell.html` takes its colours from `constellation/tokens.css`, as `developer_flow.py` does. `boot.js` fetches `/api/story-graph`; on an error response it shows the message in place of the canvas. A card shows title, state, summary (with a "stale" mark), one thumbnail (selected, else newest candidate marked "candidate"), and counts.

- [ ] **Step 1: Write `tests/story_graph_test_helper.cjs` (see Global Constraints) and the failing layout tests** (`node tests/story_graph_layout.cjs`)

```js
test('siblings follow causal links before order', ...);          // a(order 0), b(order 1), link b→a causal → x(b) < x(a)
test('order toggle changes sequence without mutating graph', ...); // deepEqual(graph, snapshot) after both layouts
test('alternates share a column on separate lanes, chosen on lane 0 at scale 2', ...);
test('unchosen group puts the first member on lane 0 at scale 1', ...);
test('frames span their descendants', ...);
test('audience link across scenes splits the scene frame into segments', ...);   // (ruling)
test('causal order without cross-parent links keeps every frame in one segment', ...);  // (ruling)
test('cyclic links and cyclic parents terminate', ...);           // returns within the test timeout, every node appears once
test('hitTest returns the card under a point and null in gaps', ...);
test('synthetic graph lays out and hit-tests within 60 ms', ...);  // 10 movements × 4 scenes × 5 beats × 6 shots = 1200 shots, 200 with images; layout + 100 hitTests < 60 ms
```

- [ ] **Step 2:** Run it. Expected: FAIL, `layout.js` missing.
- [ ] **Step 3:** Implement `layout.js`; run. Expected: pass.
- [ ] **Step 4:** Python tests: `test_render_disabled_returns_nothing`, `test_render_inlines_assets_and_escapes_json` (a title containing `</script>` does not close the script block). Implement `render`; run `python3 -m pytest tests/test_render_story_graph.py -v`. Expected: pass.
- [ ] **Step 5:** Implement `canvas.js` and `boot.js`. Browser smoke (`node tests/browser_story_graph_smoke.js <chrome>`): serve the fixture, load the page, assert the canvas is non-blank, four wheel steps reach the shot band, a corrupt `graph.json` shows the error text,
  only `/api/story-graph/thumb` image requests are made (never an original), and on the synthetic graph a pan, a zoom
  step and a click-select each finish their frame in ≤ 60 ms measured with `performance.now()` (assessment). Expected: pass.
- [ ] **Step 6:** Commit.

### Task 9: Editing and alternates

**Files:**
- Create: `src/vizzer/render/story_graph_assets/edit.js`
- Modify: `canvas.js`, `boot.js`, `shell.html`
- Test: `tests/story_graph_edit.cjs`, extend `tests/browser_story_graph_smoke.js`

**Produces** (pure functions returning the `ops` to POST, so they are testable without a browser):

```js
function dropOps(graph, layout, {id, x, y, order}) → ops[]   // reorder → move_node; other lane → set_lane; onto a valid parent frame → move_node
function wireOps(graph, {from, to, kind, label}) → ops[]     // add_link; [] when from === to or the pair already has that kind
function groupOps(graph, ids) → ops[] | {error}              // group_alternates; error text when parents or levels differ or a member is already grouped
function addChildOps(graph, parentId, title) → ops[]         // add_node one level below; {error} under an angle
function deleteOps(graph, id) → {ops, needsConfirm}          // needsConfirm when the node has children
function renameOps(graph, id, title) → ops[]                 // (ruling) rename_node; [] when unchanged or blank after trim
```

`boot.js` posts ops with the current revision, replaces local state with the response, and on 409 refetches and shows "The graph changed elsewhere; reloaded." A link-kind chooser appears after a wire is dropped. The toolbar holds the causal/audience toggle, "Group as alternates" (enabled for a valid selection), "Choose" on an alternate, "Undo", and an "Unplaced" tray that lists `graph.unplaced` and accepts drags out of it. Shift-click and drag-rectangle extend the selection. Double-clicking a card title, or F2 on the selected card,
opens an inline title input: Enter posts `renameOps`, Escape cancels (ruling).

- [ ] **Step 1:** Tests: `drop to the left of a sibling reorders`, `drop on another lane sets the lane for the active order only`, `drop on a frame of the wrong level returns no ops`, `wire to self returns no ops`, `group of mixed parents returns an error`, `add child under an angle returns an error`, `delete with children needs confirmation`, `rename to the same or a blank title returns no ops` (ruling).
- [ ] **Step 2–4:** `node tests/story_graph_edit.cjs` red, implement, green.
- [ ] **Step 5:** Extend the browser smoke: group two beats, choose one, reload, assert the chosen one is on lane 0 and drawn larger; trigger a 409 by applying from the CLI mid-session and assert the reload notice. Expected: pass.
- [ ] **Step 6:** Commit.

### Task 10: Sidebar panels

**Files:**
- Create: `src/vizzer/render/story_graph_assets/sidebar.js`
- Modify: `shell.html`, `app.css`, `boot.js`
- Test: `tests/story_graph_sidebar.cjs`, extend the browser smoke

**Produces:** `function panelsFor(nodeDetail, node, summary, thumbPx) → [{folder, title, items: [...]}]` — always five panels in the order story, script, images, vo+sounds, notes, each present even when empty.

- The summary sits above the panels with "stale" and "pinned" marks and an edit control that posts to `pin-summary`. A state control posts `set_state`.
- Text panels render through the existing `constellation/markdown.js` renderer, read-only, with an "Open file" action (existing open-source route pattern).
- Images panel: thumbnails at `thumbPx`, selected at `2 * thumbPx`, select/unselect buttons, prompt files listed with a copy button, and a drop target that posts to `upload`. Dropping a file on a card on the canvas does the same.
- vo+sounds: a list with an `<audio controls>` element per playable file.
- Notes: files rendered as text plus an input that posts `add_note`.
- Items the route marked `too_large` or `other` show name and size only.
- With several nodes selected, each node's five panels follow in selection order under its title. A node flagged in `changed` shows "Original changed" with a "Pull in" action. A node whose `wiki_state` differs
  from `state` shows "Wiki says: <wiki_state>" with a "Confirm" button that posts `set_state` (ruling).

- [ ] **Step 1:** Tests: `five panels in fixed order even when empty`, `selected image item has double size`, `too_large item has no text`, `prompt text in images is listed as a prompt, not an image`, `differing wiki_state shows a confirm action` (ruling).
- [ ] **Step 2–4:** `node tests/story_graph_sidebar.cjs` red, implement, green.
- [ ] **Step 5:** Extend the browser smoke: select a shot, assert five panel headings; add a note and assert a file appears in the node's `notes/`. Expected: pass.
- [ ] **Step 6:** Commit.

### Task 11: Keyboard

**Files:**
- Create: `src/vizzer/render/story_graph_assets/keys.js`
- Modify: `boot.js`, `canvas.js`
- Test: `tests/story_graph_keys.cjs`

**Produces:** `function nextSelection(layout, currentId, key) → id | null`

- `ArrowRight`/`ArrowLeft`: the nearest card with greater/smaller x on the same lane; if none, the nearest on any lane. `ArrowDown`/`ArrowUp`: the nearest card on the next/previous lane, closest in x. With nothing selected, any arrow selects the first card on lane 0.
- `Enter`: zoom one band into the selected node and select its first child; no change at the angle band or with no children.
- `Escape`: zoom out one band and select the parent.
- Holding Space and dragging pans; Space alone does nothing and never scrolls the page. Keys are ignored while focus is in a text input.
- After a keyboard move the selected card is scrolled into view.

- [ ] **Step 1:** The canvas gets `tabindex="0"`. Tests: `right moves along the lane`, `right at the end of a branch rejoins the main line`, `down moves to the alternate lane at the nearest x`, `no selection selects first main-line card`, `enter on a childless node returns the same id`, `single card: every arrow returns it`. Browser smoke (assessment): after a click on the canvas, ArrowRight changes
  the selection; Enter zooms in and selects the first child; Escape zooms out; typing a space and arrows into the
  note input inserts text and does not move the graph.
- [ ] **Step 2–4:** `node tests/story_graph_keys.cjs` red, implement, green.
- [ ] **Step 5:** Commit.

### Task 12: Story-only projects, then install and seed Spurious Interrupt

**Files:**
- Modify: `src/vizzer/render/constellation.py` or the shell's view menu (add a "Story graph" link when enabled; when the work graph has no delivery items, the landing page links straight to it), `README.md` (one section)
- Test: `tests/test_render_story_graph.py::test_story_only_project_links_to_story_graph`

- [ ] **Step 1:** Write the test, run red, implement, run green. Commit.
- [ ] **Step 2 (orchestrator, not a subagent):** Install Vizzer into `/Users/ryders/Documents/Spurious Interrupt` with the `[story_graph]` configuration shown under File Structure. Before running, confirm `Spurious Interrupt - viz` does not already exist. Copy `AGENTS.md` to `Spurious Interrupt - viz/backups/AGENTS.md.<date>.bak` first; after install, diff it against the backup and confirm only Vizzer's managed block was added (ruling).
- [ ] **Step 3:** Run `story seed --dry-run` and show the owner its report and planned tree. Only after he says go: hash every file outside `vizzer/`, `AGENTS.md` and `Spurious Interrupt - viz/`, run `python3 vizzer/engine story seed`, hash again. Expected: identical. Record the `SeedReport`.
- [ ] **Step 4:** Run `story summaries pending`, write the summaries, run `check`. Expected: exit 0, nothing pending.
- [ ] **Step 5:** Serve, open the page, and record a pan/zoom/select timing on the real graph. Hand the owner the URL, the seed report and the list of nodes under placeholder parents. This is his acceptance check; the Stories do not flip to shipped without it.

---

## Spec coverage

| Design requirement | Task |
|---|---|
| Four levels, sub-nodes, angles | 1, 8 |
| Regroup and relink by hand | 2, 9 |
| Alternates by selection; chosen at 2× | 1, 2, 8, 9 |
| Five folders per node; sidebar panels | 2, 10 |
| Agent-written two-sentence summaries | 5, 10 |
| Thumbnails; picked at 2× | 6, 8, 10 |
| Linear timeline with branches; constellations | 8 |
| Arrows, Enter, Space | 11 |
| Duplicate existing content into the structure | 4, 12 |
| Store named `Spurious Interrupt - viz` inside the project | 2, 12 |
| Vizzer controls organisation inside the store | 2, 3 |
| Owner-only canon, selection, choice, pin | 2, 7 |
| Illmater contract | 0, 1 |
| ≤ 60 ms | 8, 12 |
