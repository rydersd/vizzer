# Right-click menu on the map

> Status: shipped
> Deps: [story-list-priority](story-list-priority.md)
> Release: R1
> Tags: upstream, constellation, planning, dependencies

## Origin

IllTool `render/constellation/node_menu.js`.

## Acceptance

- Right-click on a Story in the constellation, or the context-menu key or
  Shift+F10 with the map focused and a Story open, opens a menu for that Story.
  The Story whose tooltip is showing is the one the menu acts on. Empty map and
  foundation markers open no menu.
- Zoom to story opens the Story and frames it. Zoom to parent frames the Story's
  group. Show all dependencies reveals every Story it depends on, direct or not.
- A shown chain includes Stories a filter hides, on the map only: the left list
  and bulk selection keep their filter. Show all nodes, closing the Story or
  opening another one puts the map back.
- With priority and planning both on in the served page, the menu also offers
  Push to top, with the same selection rules as the left list, and the Story's
  place in the queue. Otherwise both are absent.
- A right-click or a macOS Ctrl-click never also opens the Story or leaves the
  map dragging. The menu cannot navigate away from an answer being written.
- Escape closes only the menu. Arrow keys move through it.

## Not included

Opening the menu by touch and hold.

## Test plan (RC)

On a large project in Safari and Chrome: right-click in a dense cluster and
confirm the menu names the Story the tooltip named; show a chain that crosses a
filter; Ctrl-click; then repeat by keyboard.

## Named tests

- `tests/test_node_menu.py::test_map_menu_targets_one_story_and_reveals_its_whole_dependency_chain`

## Direct inspection and zoom · 2026-12-19

Click a node to see its open prerequisites and the stories for which it is
the last unshipped input. Expand indirect dependents for one shortest hard
path per story. Hover or focus a row to trace the visible path. Click the row
to inspect its path in place, then choose Open story to navigate. Same-group work is labeled separately.

Double-click a node to zoom beside the dossier. Check the left and right
sides, including a node that the opening dossier covers. Single-click a
nearby node or use Open story. The view should center the new story at the
same scale. Escape from the dossier restores the original view. Reduced motion snaps to the same point. The sharp group is the
story's epic, its direct neighborhood for ungrouped work, or the explicitly
focused capability. Only Cyper softens background nodes. In Rez and the other themes
all marks keep their normal outlines.

The first Chrome probe sampled before animation completion. Wait for camera
settling. A route check then found that the first ranked edge could fall off
screen. Labels now try the next visible edge and both sides of the target.
A delayed right-side double-click exposed a separate timer race on d71db17
with the working changes. Chrome delivered click detail 2 to the newly
opened panel when the temporary pointer guard expired. Handle that native
click in capture and verify zoom, target, bounds and row navigation on a
point underneath the panel. An isolated graph test also needed a missing
work-freshness fixture, corrected before its focused pass.

Chrome confirmed that the covered node zooms to the available center, the
visible route labels render, and focusing and opening a row follows its link.

## Interactive story card · 2026-12-19

Click Inputs to separate shipped and pending prerequisites. Impact groups the
stories waiting only on this input separately from other dependents. Activity
orders available evidence by date. Questions link to their existing answer
forms. Standalone items can show group context or source details. Pick a
visible caption or row to inspect the connection, then use Back or Escape.
Keep the camera and original selection while exploring.

In Cyper, open Background and adjust Depth of field (default 65%). Zero
turns it off. The saved browser preference applies on the next visit.
Verify that blur grows with 3D distance from the focused story, especially
in front of and behind it, and increases as the camera zooms in. Overlapping points should stay dim and move smoothly when panning.
With an ungrouped map, pinch over a node and check that its hard
neighbors stay sharp. A named cluster focus takes precedence over the local
group. Connection labels remain real keyboard-accessible controls.

<!-- vizzer:evolution-answer:330eef0fff46e81a76cdf57e82b0e3029b2a6f359b9041c4d62a2406e83b1bf1:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:last-two-items`
- **Answer ledger revision:** `5`
- **Question fingerprint:** `330eef0fff46e81a76cdf57e82b0e3029b2a6f359b9041c4d62a2406e83b1bf1`
- **Accepted by:** owner at `2026-12-21T15:47:58Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You wrote 'The last two items are global features.' Which two items did you mean?

### Options considered

- **The last two counts in the header (tests and completion)** (`header-counts`) — They describe the whole project, so they stay put and never change with what is selected.
- **The last two bullets of the dependency Story** (`story-bullets`) — Escape/close returning nodes and the 60 ms budget are app-wide rules; I drop them from that Story and point to the app-wide rule.
- **Something else (tell me)** (`other`) — I change nothing until I know.

### Recommendation at decision time

**other** — I can't tell from the note alone. Default if no answer: no change.

### Owner answer

**Owner-authored alternative** — the dependencies pulled into view and the other feature I was writing about right after it

### Deviation from recommendation

Owner supplied a direction outside the authored option set; the recorded recommendation was `other`.

### Falsifier retained for later review

If you meant the header counts, the dependency Story keeps its bullets unchanged.

### Evidence available when asked

- `product-spec/stories/open-dependency-periphery.md:30`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:330eef0fff46e81a76cdf57e82b0e3029b2a6f359b9041c4d62a2406e83b1bf1:end -->

<!-- vizzer:evolution-answer:87ed2e3d76309f61e225a327c1089071327929781cf0692205b05b4c6a021685:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:dependency-and-queue-stories`
- **Answer ledger revision:** `6`
- **Question fingerprint:** `87ed2e3d76309f61e225a327c1089071327929781cf0692205b05b4c6a021685`
- **Accepted by:** owner at `2026-12-21T15:48:01Z`
- **Application state:** accepted; normative story/test integration pending

### Question

Two new Stories from your notes today: 'Open dependencies at the edge of the focused view' (product-spec/stories/open-dependency-periphery.md) and 'Active work queue beside the map' (product-spec/stories/active-work-queue.md: send selected dependencies to a queue; a right-side list showing agent or team, Claude/Codex/local model tier, time working, tests run, progress; pinned to the detail panel). Approve them for building?

### Options considered

- **Approve both** (`approve-both`) — I build the dependency view first (the queue's selection depends on it), then the queue.
- **Approve the dependency view only** (`periphery-only`) — The queue waits for another review of its wording.
- **Revise first (tell me what)** (`revise`) — Nothing is built until you approve the revised text.

### Recommendation at decision time

**approve-both** — Both restate your notes with testable criteria. Default if no answer: nothing is built until you approve.

### Owner answer

**Approve both (`approve-both`)** — I build the dependency view first (the queue's selection depends on it), then the queue.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If the queue needs agent control (start/stop), it is a bigger Story and should be split.

### Evidence available when asked

- `product-spec/stories/open-dependency-periphery.md`
- `product-spec/stories/active-work-queue.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:87ed2e3d76309f61e225a327c1089071327929781cf0692205b05b4c6a021685:end -->

<!-- vizzer:evolution-answer:f3d03dc583f2c9741610b5376f5f4a5e059a3f986479ce098e60d8d7683224ce:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:map-icons-zoom`
- **Answer ledger revision:** `7`
- **Question fingerprint:** `f3d03dc583f2c9741610b5376f5f4a5e059a3f986479ce098e60d8d7683224ce`
- **Accepted by:** owner at `2026-12-21T15:48:01Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You said the map icons make sense as indicators when zoomed in but maybe not zoomed out. What should happen to node icons when zoomed out?

### Options considered

- **Hide them below a zoom level; colour and size carry status** (`hide-when-out`) — A calmer overview; you zoom in to see which nodes have questions or bug gaps.
- **Shrink each to a small coloured dot** (`dot-when-out`) — You still spot problem nodes from far out, with less clutter than icons.
- **Keep them as they are** (`keep`) — No change.

### Recommendation at decision time

**dot-when-out** — Problems stay findable at a glance without icon clutter. Default if no answer: no change until you rule.

### Owner answer

**Shrink each to a small coloured dot (`dot-when-out`)** — You still spot problem nodes from far out, with less clutter than icons.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If dots are confused with node colours, hiding is clearer.

### Evidence available when asked

- `src/vizzer/render/constellation/canvas.js`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:f3d03dc583f2c9741610b5376f5f4a5e059a3f986479ce098e60d8d7683224ce:end -->

<!-- vizzer:evolution-answer:8bb8f782f9cd583bc6cd456556af55788c1a0d6b35caca13b8c97685ace66749:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:queue-transport`
- **Answer ledger revision:** `8`
- **Question fingerprint:** `8bb8f782f9cd583bc6cd456556af55788c1a0d6b35caca13b8c97685ace66749`
- **Accepted by:** owner at `2026-12-21T15:48:01Z`
- **Application state:** accepted; normative story/test integration pending

### Question

Work queue: when you send dependencies to the queue, where should they go so agents pick them up?

### Options considered

- **Into the activity feed as 'queued' records** (`activity-feed-queued`) — One file agents already write and vizzer already reads; queued and working items live together.
- **Into a separate queue file** (`separate-queue-file`) — Keeps your intent apart from what agents report; agents must read a second file.

### Recommendation at decision time

**activity-feed-queued** — One source for the queue and the running list. Default if no answer: activity feed.

### Owner answer

**Into the activity feed as 'queued' records (`activity-feed-queued`)** — One file agents already write and vizzer already reads; queued and working items live together.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If agents overwrite the feed and lose queued items, a separate file is safer.

### Evidence available when asked

- `src/vizzer/activity.py:258`
- `vizzer/active-work.json`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:8bb8f782f9cd583bc6cd456556af55788c1a0d6b35caca13b8c97685ace66749:end -->

## Note 2026-12-24: browser tests on the React page

The map page is moving to React. Ryder approved naming the browser tests that take over on 2026-12-24 (`question:react-map-replacement-tests`, "Approve all 11 now"). What this Story promises does not change, and the tests above keep their names. The browser tests ran on the page from before the move and on the new one:

- `web/tests/map-top.spec.ts::a_story_on_the_map_has_a_menu`
