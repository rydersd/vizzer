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
- With a story selected, the land turns and tilts about that leaf, not the foot of its tree. The leaf keeps its place,
  within a hundredth of a pixel, and its size, with drag, touch, arrow keys, From above and From the side alike, in a
  grove and when zoomed in. It turns about the story as [the map does](orbit-about-selection.md). The controls differ:
  scrolling turns the map and zooms the forest.
- Selecting a story does not move the view, and the first turn does not make it jump.
- The same holds when the leaf is off the map, as on the present map.
- The camera takes the point to turn about from the drawing. When nothing is selected, each drawing gives its own.
- With nothing selected, the land turns about its own centre, or the grove's. Closing the story does not move the view.
- **From above** and **From the side** go to those views. **Whole forest** returns to the start.
- Choosing a grove in the list or its disc flies into it and fades the others. Whole forest flies out. So does Escape
  when no story is open; when one is, Escape closes it first.
- What stands behind a hill or a trunk is hidden from every angle.
- With the keyboard: arrows turn and tilt, plus and minus zoom, and Escape works as above. The map can take focus, shows
  it, and says in its spoken name what the keys do.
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
- `web/tests/forest.spec.ts::every_way_of_turning_keeps_a_story_off_the_map_in_place`
- `web/tests/forest.spec.ts::pinching_zooms_between_the_fingers`
- `web/tests/forest.spec.ts::whole_forest_returns_to_the_start`
- `web/tests/forest.spec.ts::the_map_shows_focus_and_names_its_keys`

## Test plan (RC, not automated)

Until [reading a story](forest-read-a-story.md) ships, tests select a story on the map and then open the forest.

On an iPad, turn and pinch with fingers. On a Mac, use a trackpad and a mouse wheel.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
- 2026-12-31, afterwards: Ryder asked for turning about the selected story. It follows the present map in every case.
