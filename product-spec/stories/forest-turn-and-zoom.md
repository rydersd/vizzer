# Turn, tilt and zoom the forest

> Status: backlog
> Deps: [forest-map](forest-map.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: the map "can have the view orbited to review different angles", and "that lets us see the
dimensionality of the forrest and the trees."

## Acceptance

- Dragging turns the land and tilts it, from side view to straight above. Scrolling or pinching zooms at the pointer.
- **From above** and **From the side** go to those views. **Whole forest** returns to the start.
- Choosing a grove in the list or its disc flies into it and fades the others. Escape and Whole forest fly out.
- What stands behind a hill or a trunk is hidden from every angle.
- With the keyboard: arrows turn and tilt, plus and minus zoom, Escape goes out. The map can take focus, shows it, and
  says in its spoken name what the keys do.
- One finger turns the land and two zoom on a phone or iPad. The page does not scroll while a finger is on the map.
- With reduced motion, the view changes at once instead of flying.
- Opening a story, changing a theme or changing the window size keeps the angle.

## Not included

Moving the land sideways by hand, and saving an angle for later.

## Named tests (planned)

- `web/tests/forest.spec.ts::drag_turns_and_wheel_zooms_at_the_pointer`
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
