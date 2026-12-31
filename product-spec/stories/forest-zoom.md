# Zoom the forest at the pointer

> Status: backlog
> Deps: [forest-turn](forest-turn.md)
> Release: R2
> Tags: constellation, forest

Part of [turn, tilt and zoom the forest](forest-turn-and-zoom.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner can go close to a tree and back out without losing the place.

## Acceptance

- Scrolling or pinching zooms at the pointer, or between the fingers. Scrolling turns the map and zooms the forest: the
  controls differ.
- Two fingers zoom on a phone or iPad. The page does not scroll while a finger is on the map.
- With the keyboard, plus and minus zoom.
- When zoomed in, turning still keeps the selected leaf in its place and at its size.
- **Whole forest** returns to the start: angle, zoom and place. With reduced motion it does so at once.
- Opening a story, changing a theme or changing the window size keeps the zoom.

## Named tests (planned)

- `web/tests/forest.spec.ts::the_wheel_zooms_at_the_pointer`
- `web/tests/forest.spec.ts::pinching_zooms_between_the_fingers`
- `web/tests/forest.spec.ts::two_fingers_zoom_and_the_page_does_not_scroll`
- `web/tests/forest.spec.ts::keyboard_zooms`
- `web/tests/forest.spec.ts::a_turn_when_zoomed_in_keeps_the_selected_leaf_in_place`
- `web/tests/forest.spec.ts::whole_forest_returns_to_the_start`
- `web/tests/forest.spec.ts::zoom_survives_theme_and_window_size`

## Test plan (RC, not automated)

On an iPad, pinch with two fingers. On a Mac, use a trackpad and a mouse wheel.

## Approval

- 2026-12-31: the wording was approved as part of [turn, tilt and zoom the forest](forest-turn-and-zoom.md),
  and moved here when that Story was split (`question:forest-story-splits`).
