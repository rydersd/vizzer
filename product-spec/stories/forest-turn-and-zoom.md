# Turn, tilt and zoom the forest

> Status: backlog
> Deps: [forest-map](forest-map.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: the map "can have the view orbited to review different angles", and "that lets us see the
dimensionality of the forrest and the trees." Later the same day, for every new view: "all the new views need to orbit
around selected when user clicks a story".

## Acceptance

- Dragging turns the land and tilts it, from side view to straight above. Scrolling or pinching zooms at the pointer.
- With a story selected, the land turns and tilts about that leaf, not the foot of its tree. The leaf keeps its exact
  place and size on screen, with drag, touch, arrow keys, From above and From the side alike, in a grove and when zoomed
  in. This is [the map's own rule](orbit-about-selection.md).
- Selecting a story does not move the view, and the first turn does not make it jump.
- With nothing selected, the land turns about its own centre, or the grove's. The same holds while the selected leaf is
  out of sight. Closing the story does not move the view.
- **From above** and **From the side** go to those views. **Whole forest** returns to the start.
- Choosing a grove in the list or its disc flies into it and fades the others. Escape and Whole forest fly out.
- What stands behind a hill or a trunk is hidden from every angle.
- With the keyboard: arrows turn and tilt, plus and minus zoom. Escape closes the story, and the next Escape goes out.
  The map can take focus, shows it, and says in its spoken name what the keys do.
- One finger turns the land and two zoom on a phone or iPad. The page does not scroll while a finger is on the map.
- With reduced motion, the view changes at once instead of flying.
- Opening a story, changing a theme or changing the window size keeps the angle.

## Not included

Moving the land sideways by hand, and saving an angle for later.

## Named tests (planned)

- `web/tests/forest.spec.ts::drag_turns_and_wheel_zooms_at_the_pointer`
- `web/tests/forest.spec.ts::a_turn_keeps_the_selected_leaf_in_place`
- `web/tests/forest.spec.ts::selecting_a_story_and_the_first_turn_do_not_move_it`
- `web/tests/forest.spec.ts::without_a_selection_the_land_turns_about_its_centre`
- `web/tests/forest.spec.ts::choosing_a_grove_goes_in_and_escape_comes_out`
- `web/tests/forest.spec.ts::keyboard_turns_tilts_and_zooms`
- `web/tests/forest.spec.ts::hills_and_trunks_hide_what_is_behind_them`
- `web/tests/forest.spec.ts::two_fingers_zoom_and_the_page_does_not_scroll`
- `web/tests/forest.spec.ts::angle_survives_theme_and_window_size`
- `web/tests/forest.spec.ts::reduced_motion_jumps_instead_of_flying`

## Test plan (RC, not automated)

On an iPad, turn and pinch with fingers. On a Mac, use a trackpad and a mouse wheel.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
- 2026-12-31, afterwards: Ryder asked for turning about the selected story. Not decided by Ryder: turning about the
  centre while the leaf is out of sight.
