# Turn the map about the selected story

> Status: shipped
> Deps: []
> Release: R1
> Tags: constellation, navigation

## Origin

Ryder, 2026-12-23: "on swiss, and probably everything else, should orbit around
selection."

## Acceptance

- With a story selected, dragging or two-finger scrolling turns the map about that
  story. The story keeps its exact place and size on screen.
- Selecting a story does not move the map, and the first turn does not make it jump.
- With nothing selected, the map turns about its own centre, as before, including
  after a story that was turned about is closed.
- It works the same in every theme, in a focused capability and when zoomed in.

## Named tests

- `tests/test_map_turning.py::test_a_turn_keeps_the_selected_story_in_place`
- `tests/test_map_turning.py::test_without_a_selection_the_map_turns_about_its_centre`
