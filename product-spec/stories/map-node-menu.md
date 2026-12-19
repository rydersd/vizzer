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
