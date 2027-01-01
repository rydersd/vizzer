# Turn and tilt the forest

> Status: building
> Deps: [forest-map](forest-map.md)
> Release: R2
> Tags: constellation, forest

Part of [turn, tilt and zoom the forest](forest-turn-and-zoom.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner can look at the land from any side, and keep the selected story in view while doing so.

## Acceptance

- Dragging turns the land and tilts it, from side view to straight above. On a phone or iPad one finger does.
- With a story selected, the land turns and tilts about that leaf, not the foot of its tree. The leaf keeps its place,
  within a hundredth of a pixel, and its size, with drag, touch, arrow keys, From above and From the side alike. It turns
  about the story as [the map does](orbit-about-selection.md).
- Selecting a story does not move the view, and the first turn does not make it jump.
- The same holds when the leaf is off the map, as on the present map.
- The camera takes the point to turn about from the drawing. When nothing is selected, each drawing gives its own.
- With nothing selected, the land turns about its own centre. Closing the story does not move the view.
- **From above** and **From the side** go to those views. With reduced motion, the view changes at once instead of
  flying.
- What stands behind a hill or a trunk is hidden from every angle.
- With the keyboard, arrows turn and tilt. The map can take focus, shows it, and says in its spoken name what the keys
  do.
- Opening a story, changing a theme or changing the window size keeps the angle.

## Not included

Moving the land sideways by hand, and saving an angle for later. Zoom and groves have their own Stories.

## Named tests

- `web/tests/forest.spec.ts::dragging_turns_and_tilts`
- `web/tests/forest.spec.ts::a_turn_keeps_the_selected_leaf_in_place`
- `web/tests/forest.spec.ts::selecting_a_story_and_the_first_turn_do_not_move_it`
- `web/tests/forest.spec.ts::every_way_of_turning_keeps_a_story_off_the_map_in_place`
- `web/tests/forest.spec.ts::without_a_selection_the_land_turns_about_its_centre`
- `web/tests/forest.spec.ts::keyboard_turns_and_tilts`
- `web/tests/forest-draw.test.ts::hills_and_trunks_hide_what_is_behind_them`
- `web/tests/forest.spec.ts::angle_survives_theme_and_window_size`
- `web/tests/forest.spec.ts::reduced_motion_jumps_to_above_and_side`
- `web/tests/forest.spec.ts::the_map_shows_focus_and_names_its_keys`
- `web/tests/forest.spec.ts::one_finger_turns_the_land_and_the_page_stays`
- `web/tests/forest.spec.ts::every_button_fits_beside_or_below_the_text`
- `web/tests/forest.spec.ts::a_drag_ends_with_the_left_button_even_when_the_right_one_is_held`
- `web/tests/forest.spec.ts::another_story_while_the_land_flies_moves_nothing`
- `web/tests/forest-view.test.ts::the_painted_leaf_of_the_story_is_the_one_that_stays`
- `web/tests/forest-view.test.ts` (keeping the view when a story opens, the window changes or the land is new)
- `web/tests/land-movement.test.ts` (the movement itself, shared with Peaks)

## State

2027-01-01: built. Decided while building, not by Ryder: when a story opens, the land stays where it is and the story covers
part of it. Another window size fits the land again. With nothing selected, From above and From the side show the whole
land. From the side looks down a little, as in the mockup, so that the ground can be seen. Other land or trees are shown
whole, from the same angle.

## Test plan (RC, not automated)

Until [selecting a story](forest-select-a-story.md) ships, tests select a story on the map and then open the forest.

On an iPad, turn with one finger. On a Mac, use a trackpad and a mouse.

## Approval

- 2026-12-31: the wording was approved as part of [turn, tilt and zoom the forest](forest-turn-and-zoom.md),
  and moved here when that Story was split (`question:forest-story-splits`).
