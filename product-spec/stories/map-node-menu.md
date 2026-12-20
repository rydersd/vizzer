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
