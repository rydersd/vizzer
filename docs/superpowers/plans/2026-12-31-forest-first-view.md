# Submenu and first forest view: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Any project can be opened as a forest from a submenu under Constellation, and each project reopens in the view last used.

**Architecture:** The forest is one more routed React view in the constellation page. Plain modules turn the page's data into groves, trees and leaves, then into geometry, then draw it on a canvas outside React. The submenu is a page region drawn from one list of drawings. The engine keeps the routing and remembers the last view.

**Tech stack:** TypeScript 7, React 19, Canvas 2D, Vitest, Playwright, Python 3.9+ standard library. No new package.

**Spec:** [design](../specs/2026-12-31-forest-view-design.md) · [submenu Story](../../../product-spec/stories/constellation-submenu.md) · [first view Story](../../../product-spec/stories/forest-map.md) · [approved look](../../../wiki/themes/forest-view.md), whose code is [forest-demo.html](../../../wiki/themes/forest-demo.html)

## Global constraints

- Every interaction shows its result, or that it is at work, within 60 ms on the 1,500-story fixture.
- "The same project gives the same land and trees each time. A changed status changes that leaf and what waits for it; nothing moves."
- "The map never runs under the list." "No tree stands in a river, and no contour or grove edge crosses one."
- The model is built from all nodes of the page, never from the filtered `snapshot.entries`.
- Colors in this pull request are paper (`--bg`), ink (`--ink`) and attention only. No leaf or water colors; [forest-themes](../../../product-spec/stories/forest-themes.md) adds them.
- Not here: turning, zoom, pointing, clicking, the key, movement, the worker, and story sizes, which have their own Story. Nothing is prepared for them beyond the file split.
- The repository is public: no private theme names, fonts, project names or screenshots of real projects.
- The demo is a reference, not a source to paste. Port the named functions into typed modules of readable code, with the constants unchanged.
- Browser tests go into `test:parity` in `web/package.json`; a new file is not found by itself. Speed tests run alone.
- After the last change under `src/vizzer`, run `uv run -q --python 3.12 python scripts/update_mixed_goldens.py`.
- Commits carry no Claude attribution.

## Review focus

1. **Browser storage refused** (private window, blocked site data): the page opens on Map, and New land still works for this visit. Task 7, Task 6.
2. **A project whose stories have no cluster** (`c` is empty): one grove with the project's name, not an unnamed row. Task 1.
3. **One grove with several hundred stories, or 40 groves:** placing ends, no grove overlaps another. Task 4.
4. **The window or the story panel changes size while the drawing is being made:** the finished drawing fits the new size. Task 6.
5. **Leaving the forest before it is drawn:** the work stops and nothing is drawn into the view that replaced it. Task 6.

## Files

All under `web/src/views/constellation/` unless a path is given.

| File | Responsibility |
| --- | --- |
| `drawings.ts` (new) | The list of drawings: id, name, one line |
| `drawings-menu.tsx` (new) | The submenu region |
| `forest/model.ts` (new) | Page data to groves, trees, leaves and counts |
| `forest/numbers.ts` (new) | Seeded random numbers, hash, small vector helpers |
| `forest/kinds.ts` (new) | The seven kinds: leaf outlines, crowns, branching |
| `forest/tree.ts` (new) | One tree's trunk, limbs, twigs and leaves |
| `forest/land.ts` (new) | Heights, rivers, contours. Knows sites and points to avoid, not trees |
| `forest/plant.ts` (new) | Places trees in groves and groves on the land, in short pieces of work |
| `forest/camera.ts` (new) | Position on screen, and fitting the land in the window |
| `forest/draw.ts` (new) | Paints the planted forest on a canvas |
| `forest/forest.tsx` (new) | List, text, buttons, canvas, stored seeds |
| `engine/last_view.js` (new) | Which view to open, and remembering it |
| `engine/state.js`, `engine/views.js`, `views.tsx`, `model.ts`, `shell-top.tsx` | Route, snapshot fields and region |
| `src/vizzer/render/constellation/{shell.html,layout.css,forest.css}`, `src/vizzer/render/constellation.py` | Menu, layout, new style sheet |

---

### Task 1: Groves, trees and leaves from the page's data

**Files:** Create `forest/model.ts`. Modify `model.ts` (add `ek?: string; e?: string` to `Node`; `projectId?: string; title?: string` are not needed). Test: `web/tests/forest-model.test.ts`.

**Interfaces — produces:**

```ts
export type LeafState = "done" | "open" | "waiting";
export interface Leaf { index: number; id: string; title: string; state: LeafState; parent: string | null }
export interface Tree { id: string; title: string; leaves: Leaf[] }              // leaves in id order
export interface Grove { no: number; id: string; title: string; trees: Tree[]; total: number; done: number; waiting: number }
export interface Forest { groves: Grove[]; barest: Grove | null }                 // barest is null when nothing waits
export function buildForest(data: ConstellationData, groveName: (cluster: string) => string): Forest;
```

Rules the tests pin, beyond the Story:

- A leaf is a node with role `delivery` (absent counts as `delivery`) and no `foundation`. `index` is its place in `data.nodes`.
- Done is `g === "shipped"`, which the renderer sets for every status that counts as done.
- `edges` are `[needed, dependent]`. Ignore an edge to itself. An edge to a node that is not a leaf still counts for waiting.
- A grove is a value of `c`. Groves are in the order of their names (`localeCompare`), then ids, with the empty cluster last; numbers start at 1. The order never depends on a status.
- An epic is `ek` when it is not empty; otherwise the nearest group of kind `epic` above `node.group` in `data.groups`. Stories without one form a tree for each set joined by edges inside the grove. Such a tree's id is its first leaf id.
- `parent`: go through a tree's leaves in id order. The parent is the first dependent in id order in the same tree that does not have this leaf among its own parents.

- [x] **Step 1: Write the failing tests.** A helper `project(stories, groups?)` builds `ConstellationData` from `{ id, status, cluster, epic?, needs? }`.

```ts
test("every_delivery_story_is_one_leaf")          // a reference, a foundation and 3 stories: leaves are the 3, once each
test("groves_match_the_map_clusters")             // clusters b, a, "" -> titles ["A name", "B name", "Project"], no 1, 2, 3
test("trees_are_epics_or_stories_joined_by_dependencies") // epic e: [1,2]; 3 needs 4: one tree; 5 alone: 3 trees
test("epics_with_the_same_title_stay_apart")      // ek "epic:x/capture" and "epic:y/capture", both titled Capture: 2 trees
test("a_needed_story_sits_further_out_on_the_same_twig")  // b needs a: a.parent === "b", b.parent === null
test("a_story_needed_by_several_has_one_place")   // c and b need a: a.parent === "b"; a appears once
test("circles_missing_and_self_dependencies_still_draw_once") // a<->b, c->c: 3 leaves, following parents always ends
test("a_story_is_waiting_only_while_a_dependency_is_unfinished") // needs open: waiting; needs shipped: open; self only: open
test("finished_wins_over_waiting")                // shipped story that needs an open one: "done"
test("the_barest_grove_has_the_largest_waiting_share") // 1 of 2 beats 3 of 9
test("counts_come_from_all_stories_and_ties_go_to_the_first_grove") // 1 of 2 in both: groves[0]; none waits: null
test("a_changed_status_keeps_the_order_and_the_parents") // same input, one status shipped: ids, numbers, parents equal
```

- [x] **Step 2:** Run `cd web && npx vitest run tests/forest-model.test.ts`. Expected: fails, module not found.
- [x] **Step 3:** Implement `buildForest`.
- [x] **Step 4:** Run it again. Expected: 13 passed, one more for dependencies across epics.
- [x] **Step 5:** Commit: `Turn a project's stories into groves, trees and leaves`.

### Task 2: Seven kinds of tree

**Files:** Create `forest/numbers.ts`, `forest/kinds.ts`, `forest/tree.ts`. Test: `web/tests/forest-tree.test.ts`, `web/tests/forest-land.test.ts` (the kinds test the Story names).

**Interfaces — consumes** `Tree`, `Leaf`. **Produces:**

```ts
// numbers.ts
export type Random = () => number;
export type Point = [number, number]; export type Point3 = [number, number, number];
export function random(seed: number): Random; export function hash(text: string): number;
export const lerp: (a: number, b: number, t: number) => number; export const clamp: (v: number, low: number, high: number) => number;
export function resample(points: Point[], step: number): Point[];
export const ROUGHNESS = 0.5;
// kinds.ts
export type Kind = "valley" | "oak" | "sycamore" | "ash" | "ginkgo" | "birch" | "willow";
export const KIND_ORDER: readonly Kind[];             // the demo's ORDER, eight entries, valley twice
export interface LeafArt { line: string; fill?: string }  // SVG path text; fill only when done
export function leafArt(kind: Kind, size: number, state: LeafState, random: Random): LeafArt;
// tree.ts
export interface Limb { path: Point3[]; width: number; parentWidth: number; side: boolean }
export interface DrawnLeaf { leaf: Leaf; at: Point3; base: Point3; from: Point3; bend: Point3; direction: Point3; turn: number; size: number; art: LeafArt }
export interface GrownTree { tree: Tree; kind: Kind; height: number; top: number; wood: number; half: number; foot: number;
  trunk: { at: Point3; width: number; weight: number; gap: boolean }[]; bark: { line: Point[]; weight: number }[]; limbs: Limb[]; leaves: DrawnLeaf[] }
export function growTree(tree: Tree, kind: Kind, salt: string): GrownTree;
```

Port `rng`, `hash`, `resample`, `ink`, `dots`, the species table, `HABIT`, `leafArt` and `growTree` from the demo (lines 54 to 164). Two changes. Path text stays text here; the drawing makes `Path2D` from it. A leaf's outline takes its random numbers from `hash(leaf.id + salt + "art")` and its place from `hash(leaf.id + salt)`, so a status cannot shift any later number.

- [x] **Step 1: Write the failing tests.** Compare numbers after rounding to 6 places.

```ts
// forest-tree.test.ts, 40 leaves in 6 dependency chains
test("the_same_tree_grows_twice")            // growTree(t,k,"a") toEqual growTree(t,k,"a"), for each kind
test("another_salt_gives_another_shape")     // some leaf's `at` differs by more than 1
test("every_leaf_is_drawn_once_inside_the_crown") // leaves.length === 40; |at.xy| <= half*1.6; 0 < at.z < height
test("a_needed_story_is_further_from_the_wood")   // for leaves with a parent: `from` equals the parent leaf's `base`
test("one_story_makes_a_young_tree")         // 1 leaf: finite numbers only, at least one limb
test("only_finished_leaves_are_filled")      // art.fill defined exactly for done; waiting art.line is dots (many "a" arcs)
// forest-land.test.ts
test("the_seven_kinds_branch_differently")   // same 40 leaves: the 7 triples (limb count, mean limb rise, top/height), rounded to 2 places, are all different
```

- [x] **Step 2:** Run `npx vitest run tests/forest-tree.test.ts tests/forest-land.test.ts`. Expected: fails, module not found.
- [x] **Step 3:** Implement the three modules.
- [x] **Step 4:** Run again. Expected: 7 passed.
- [x] **Step 5:** Commit: `Grow the seven kinds of tree from a story list`.

### Task 3: The land

**Files:** Create `forest/land.ts`. Test: `web/tests/forest-land.test.ts`.

**Interfaces — produces:**

```ts
export interface Site { x: number; y: number; radius: number; wet: boolean }           // wet: rivers like to pass here
export interface Post { x: number; y: number; clear: number }                          // rivers keep this far away
export interface RiverPoint { x: number; y: number; z: number; nx: number; ny: number; width: number; along: number }
export interface River { points: RiverPoint[]; joins: { river: number; point: number } | null }
export type Contour = [x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, style: number];
export interface BankPiece { corners: [Point3, Point3, Point3, Point3]; bank: [Point3, Point3] | null; at: number; side: 0 | 1 }
export interface Land { width: number; depth: number; columns: number; rows: number; heights: number[]; rise: number; riverWidth: number;
  byRow: Contour[][]; byColumn: Contour[][]; rivers: River[];
  water: { rowLow: BankPiece[][]; rowHigh: BankPiece[][]; columnLow: BankPiece[][]; columnHigh: BankPiece[][] } }
export function* makeLand(width: number, depth: number, seed: string, sites: Site[], posts: Post[]): Generator<void, Land>;
export function heightAt(land: Land, x: number, y: number): number;
export function isWet(land: Land, x: number, y: number, share?: number): boolean;      // share of the river's width, 0.5 by default
export function addDryLine(land: Land, from: Point3, to: Point3, style: number): void; // cut at the banks
```

Port `runWater` and `makeLand` (lines 166 to 219). `Land` is plain data, so a worker can return it later. `makeLand` yields after each river and after every 8 rows of contours.

- [x] **Step 1: Write the failing tests.** `land(seed)` runs the generator with 8 sites, 2 of them wet, and 30 posts.

```ts
test("rivers_run_downhill_and_side_rivers_end_on_another") // z never rises along a river; joins point is at the last point, within 0.01
test("no_tree_stands_in_water_and_rivers_run_downhill")    // no post is wet, for seeds "a", "b", "c", "d"
test("contours_and_grove_edges_stop_at_the_banks")         // 5 samples on every contour, and on a line added across a river: none wet at share 0.48
test("the_same_seed_gives_the_same_land")                  // toEqual; another seed: heights differ
test("land_without_sites_still_works")                     // one site, no posts: finite heights
```

- [x] **Step 2:** Run `npx vitest run tests/forest-land.test.ts`. Expected: the five fail.
- [x] **Step 3:** Implement `land.ts`.
- [x] **Step 4:** Run again. Expected: 6 passed.
- [x] **Step 5:** Commit: `Make land with contours and rivers from a seed`.

### Task 4: Planting, in short pieces

**Files:** Create `forest/plant.ts`. Test: `web/tests/forest-land.test.ts`.

**Interfaces — consumes** Tasks 1 to 3. **Produces:**

```ts
export interface Seeds { land: string; trees: string }
export interface PlantedTree { grown: GrownTree; grove: number; x: number; y: number; z: number }  // on the land
export interface PlantedGrove { grove: Grove; kind: Kind; x: number; y: number; z: number; radius: number }
export interface Planted { land: Land; groves: PlantedGrove[]; trees: PlantedTree[] }
export function* plant(forest: Forest, seeds: Seeds): Generator<void, Planted>;
export function inPieces<T>(work: Generator<void, T>, signal: AbortSignal, budgetMs?: number): Promise<T>; // budget 8; rejects with signal.reason
```

Port `build` (lines 220 to 236, without the list and links). A grove's kind is `KIND_ORDER[(no - 1) % 8]`. Trees in a grove are ordered by leaf count, then id. Willow groves are the wet sites. `plant` yields after each tree and each round of placing groves. `inPieces` runs until the budget is used, then continues from a `MessageChannel` message, because timers wait longer.

- [x] **Step 1: Write the failing tests.**

```ts
test("a_status_change_moves_nothing")   // one story shipped: every x, y, z, limb and leaf place is equal; only art and state differ
test("new_land_and_new_trees_change_only_their_own") // land seed: trees' shapes and places inside the grove equal, heights differ; trees seed: shapes differ, land made with the same seed string
test("groves_do_not_overlap")           // 1 grove of 400, and 40 groves of 1 to 60: centre distance >= sum of radii; all inside the land
test("work_in_pieces_gives_the_same_forest_and_can_be_stopped") // toEqual the direct run; abort: rejects and the generator is not advanced again
```

"Only the trees" follows the Story for shapes. Groves of another width need other room, so their sites can shift; the test does not claim otherwise.

- [x] **Step 2:** Run `npx vitest run tests/forest-land.test.ts`. Expected: the four fail.
- [x] **Step 3:** Implement `plant.ts`.
- [x] **Step 4:** Run again. Expected: 10 passed.
- [x] **Step 5:** Commit: `Place the trees and groves on the land`.

### Task 5: Drawing

**Files:** Create `forest/camera.ts`, `forest/draw.ts`. Test: `web/tests/forest-draw.test.ts`.

**Interfaces — produces:**

```ts
// camera.ts
export interface Camera { turn: number; tilt: number; scale: number; x: number; y: number; z: number; shiftX: number; shiftY: number }
export interface Size { width: number; height: number }
export interface Projection { x(px: number, py: number): number; y(px: number, py: number, pz: number): number; far(px: number, py: number): number }
export function project(camera: Camera, size: Size): Projection;
export function fitCamera(planted: Planted, size: Size): Camera;         // turn -0.5, tilt 0.56; margins 28 px sides, 22 px top and bottom
// draw.ts
export interface Paint { paper: string; ink: string; labelFont: string }
export interface Disc { grove: number; x: number; y: number; radius: number }
export function drawForest(context: CanvasRenderingContext2D, planted: Planted, camera: Camera, size: Size, ratio: number, paint: Paint): Disc[];
```

Port `px`, `py`, `far`, `fit`, `tone`, `wear`, `along`, `draw`, `drawTree`, `drawEdge`, `drawLabels` and `disc` (lines 243 to 382) without the wind, the focus on one grove and the traces. Order: land strips from far to near, each filled with paper so it hides what is behind it, then the trees that stand on it. Finished leaves are filled with ink at 14%. Rivers are two bank lines, with nothing drawn between them.

- [x] **Step 1: Write the failing tests.** A recording context (a `Proxy` that keeps calls and property values) stands in for the canvas.

```ts
test("the_whole_land_fits_the_window")       // 1200x700, 420x700, 700x300: corners and tree tops inside the margins
test("every_grove_has_one_numbered_disc_inside_the_window") // fillText got "1".."n" once each; no two discs overlap for 7 groves
test("finished_open_and_waiting_leaves_are_drawn_differently") // one tree each: done has a 14% fill, open none, waiting twigs use setLineDash
test("drawing_twice_gives_the_same_calls")
```

- [x] **Step 2:** Run `npx vitest run tests/forest-draw.test.ts`. Expected: fails, module not found.
- [x] **Step 3:** Implement both modules.
- [x] **Step 4:** Run again. Expected: 4 passed.
- [x] **Step 5:** Commit: `Draw the forest on a canvas`.

### Task 6: The forest view

**Files:** Create `forest/forest.tsx`, `src/vizzer/render/constellation/forest.css` (register `__VIZZER_FOREST_CSS__` in `constellation.py` beside `journeys.css`, and in `shell.html`). Modify `views.tsx`, `model.ts`, `engine/state.js:371` (add `forest` to `ROUTE_VIEWS`), `engine/views.js` (`reactSnapshot`), `shell.html:3` (add `forest` to `vizzer-views`), `web/package.json`, `scripts/map_fixtures.py`. Test: `web/tests/forest.spec.ts`, `tests/test_hub_dashboard.py`.

**Interfaces — consumes** Tasks 1 to 5. **Produces:** `Forest({ snapshot }: { snapshot: Snapshot })`. `Snapshot` gains `groveName(cluster: string): string` (the engine's `capabilityTitle`, or the project's title for the empty cluster) and `storageScope: string` (`${projectId}|${location.pathname}`, exported from `state.js`, which Task 7 uses too).

Layout and behaviour:

- `#viewpanel` in this view starts at the left edge with no padding and does not scroll. `#rail`, `#railcollapsed` and `#railresize` are hidden, because the forest's numbered list takes the rail's place. Search stays above it. The list is as wide as the rail, at least 236 px.
- At 760 px and narrower the list is under the map, each with its own space.
- Structure: `section.forest` holds `ol.forest-list` (each row a `span` for number, name and "3 of 9"), `div.forest-map > canvas[role=img][aria-label="Forest map of N groves"]`, `p.forest-text[role=status]`, and the buttons **New land** and **New trees**.
- Text: `“{grove}” is the barest grove: {waiting} of {total} stories wait for something unfinished.` or `Nothing waits.` While drawing: `Drawing the forest…` in the map area.
- A selected story that is not a leaf adds: `“{title}” is not in the forest, because it is not a delivery story.` The snapshot carries `selected: number`, and `openNode` in `engine/dossier.js` renders the view again when the forest is open.
- No delivery stories: `No delivery stories in this project.` and no canvas. When the filters leave nothing, the page's own `#viewempty` shows, as on the map.
- The first render shows list, counts and text. The planting starts after that frame is painted, in `inPieces`, stopped by an `AbortController` on unmount or by a newer choice.
- A `ResizeObserver` draws again at the new size; a theme change does too (observe `data-theme` and the `media` of `style[data-vizzer-scheme]`). Neither plants again.
- Seeds are kept in `localStorage` under `vizzer:forest-seeds:${storageScope}` as `{"land":"…","trees":"…"}`. Absent, unreadable or refused storage means the project's id for both. A new seed is 8 random letters and digits.

New fixtures: `map-forest.html` (7 groves, all three states, a circle, a missing and a self dependency, two epics with one title, a reference document), `map-flat.html` (12 stories, no groups), `map-empty.html` (no items).

- [x] **Step 1: Write the failing tests** in `web/tests/forest.spec.ts`, opening `#forest` directly (Task 7 adds the menu):

```ts
test("list_and_map_do_not_overlap")        // at 1440, 1000 and 390 px, with and without the story panel: rectangles do not intersect
test("leaf_marks_match_the_status")        // screenshot of map-forest.html at 1440x900, reduced motion, light and dark
test("new_land_is_kept_for_the_project")   // press, reload: same stored seeds, same canvas pixels; another path: not affected
test("projects_without_capabilities_or_stories_open") // flat: one row named after the project; empty: the sentence; no page error
test("filters_that_leave_nothing_say_so")  // search "zzz": #viewempty has the map's words
test("the_forest_opens_without_browser_storage") // localStorage getter throws: list and drawing appear, New land changes the picture
test("a_resize_while_drawing_fits_the_new_size") // resize before the canvas says ready: canvas size equals its box times the ratio
test("leaving_before_it_is_drawn_stops_the_work") // to #dashboard at once: no canvas, no page error, dashboard content stays
```

The canvas gets `data-ready="true"` after a finished drawing; tests wait for that. In `tests/test_hub_dashboard.py`, `test_a_project_with_a_forest_keeps_one_map_link` uses `page_with(root, "constellation", "forest", "dashboard")` and expects the views `Map` and `Dashboard` only.

- [x] **Step 2:** Add `tests/forest.spec.ts tests/constellation-submenu.spec.ts` to `test:parity`. Run `npm run build && npx playwright test tests/forest.spec.ts` in `web`. Expected: fails, no `.forest`.
- [x] **Step 3:** Implement. Draw the canvas in an effect; React never re-renders it.
- [x] **Step 4:** Run `npm run build && npx playwright test tests/forest.spec.ts`, then `uv run -q --python 3.12 --with pytest python -m pytest -q tests/test_hub_dashboard.py -k "forest or view_names"`. Expected: 8 and 2 passed. Look at both screenshots beside the demo before keeping them.
- [x] **Step 5:** Commit: `Add the forest as a view of the constellation page`.

### Task 7: Submenu and last view

**Files:** Create `drawings.ts`, `drawings-menu.tsx`, `engine/last_view.js`. Modify `shell.html:59`, `shell-top.tsx`, `engine/views.js`, `engine/state.js:372-388`, `engine/bootstrap.js`, `layout.css:33-36`. Test: `web/tests/constellation-submenu.spec.ts`.

**Interfaces — produces:**

```ts
// drawings.ts
export interface Drawing { id: string; name: string; use: string }
export const DRAWINGS: readonly Drawing[] = [
  { id: "constellation", name: "Map", use: "See every link, and answer questions" },
  { id: "forest", name: "Forest", use: "See which capability is held up" },
];
```

```js
// engine/last_view.js
export function firstView(hash, stored, routes)   // -> { view, address }: address is the hash to put in place, or null
export function rememberView(view, params)        // writes only when params has no "story" and no "question"
```

Rules:

- `shell.html` keeps `<a href="#constellation" data-view="constellation" aria-current="page">Constellation</a>`, now inside `<div id="drawings">`. The region replaces it when there are two or more drawings: a heading `Constellation`, then one link for each in a `role="group"` named by the heading. Name and line are both inside the link.
- `Views` in the summary becomes `Views: Map` or `Views: Forest` while a drawing is open, and `Views` on any other page.
- The stored key is `vizzer:last-view:${storageScope}`. Without an address, the stored view opens if `ROUTE_VIEWS` still has it, and its address replaces the current one (`history.replaceState`), so Back works. An address without a known view opens Map, as today.
- `switchView` renders the menu again. It does not touch selection, search, filters, theme or panel.

- [ ] **Step 1: Write the failing tests.**

```ts
test("lists_only_the_drawings_that_exist")     // menu open: links Map, Forest with their lines, then Dashboard
test("one_drawing_leaves_a_plain_entry")       // render the region with DRAWINGS.slice(0, 1): one link "Constellation"
test("button_and_submenu_name_the_drawing_in_use")
test("changing_the_drawing_keeps_selection_search_filters_and_theme") // Map -> Forest -> Map: sel, search text, one filter off, theme, open panel
test("a_drawing_without_the_selected_story_says_so_and_keeps_the_panel") // select the reference, go to Forest
test("address_and_back_button_choose_the_drawing")  // served and file://; Back returns to Map
test("last_view_is_remembered_for_the_project")     // Forest, reopen without address; the same with Dashboard
test("a_view_that_is_gone_falls_back_to_the_map")   // stored "peaks"
test("a_story_link_opens_the_map_and_is_not_remembered") // stored forest; #?story=… and #constellation?story=… open Map; stored stays forest
test("a_journey_link_keeps_its_step")               // #journeys?journey=…&step=…: address unchanged, not lost on reload
test("projects_with_the_same_name_do_not_share_the_last_view") // two paths, one name
test("keyboard_and_narrow_screen")                  // 390 px: Tab and Enter reach Forest; menu inside the window; Escape returns the focus
test("works_by_touch_at_390_px")                    // hasTouch, tap
test("the_page_opens_on_the_map_without_browser_storage")
```

Also add to `forest.spec.ts`: `forest_opens_from_the_views_menu_and_from_a_file`.

- [ ] **Step 2:** Run `npx playwright test tests/constellation-submenu.spec.ts`. Expected: fails.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the file again, the added forest test, and the suites that use this menu: `tests/slim-header.spec.ts tests/journeys.spec.ts tests/map-journeys-reviews-more.spec.ts tests/text-size.spec.ts`, and `pytest tests/test_render_constellation.py -k "view_menu or interactive_views or routes"`. Expected: all pass.
- [ ] **Step 5:** Commit: `Put the drawings in a submenu and reopen the last view`.

### Task 8: Speed, record and pull request

**Files:** Modify `web/tests/constellation-perf.spec.ts`, `product-spec/current-behavior.md`, `product-spec/changes.md`, both Stories, `tests/golden/mixed/constellation.html`, the bundles under `src/vizzer/render/web/`.

- [ ] **Step 1:** Add `forest_opens_with_list_and_counts_within_60ms` and `changing_the_drawing_answers_within_60ms`. Both use the 1,500-story `constellation.html`. Each takes 5 samples, each in a newly opened page, and every sample must be at most 60 ms from the click to the painted list, counts and text. They also print the time until `data-ready` and the longest task, without a limit; [forest-large-projects](../../../product-spec/stories/forest-large-projects.md) sets those limits.
- [ ] **Step 2:** Run each alone, on a quiet machine: `npx playwright test tests/constellation-perf.spec.ts -g "forest_opens|changing_the_drawing"`. Expected: 2 passed. If one fails, find the slow part before anything else.
- [ ] **Step 3:** Make two pictures of `map-forest.html`'s invented project, one from the page and one from the demo with the same stories. List every difference in the pull request. Check three real projects by eye in Safari; those pictures stay on this computer.
- [ ] **Step 4:** Record the behaviour in the two product-spec files. Set both Stories to `shipped` only for tests that ran and passed.
- [ ] **Step 5:** Merge `origin/main`, run `npm run build` in `web`, then the golden script. Commit, push, and open the pull request with `Spec: product-spec/stories/constellation-submenu.md` and `Spec: product-spec/stories/forest-map.md`.
- [ ] **Step 6:** Review by someone who did not write it. Then `python3 scripts/ci_local.py --post`. Expected: 7 of 7. Merge.

## Decided here, not by Ryder

- In the forest, the numbered list takes the place of the story list on the left, instead of standing beside it.
- Groves are listed by name.
- The two lines in the submenu, and `Views: Forest` on the button.
- Leaves have no colour of their own until the themes Story.
