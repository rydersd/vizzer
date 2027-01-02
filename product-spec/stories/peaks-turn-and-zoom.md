# Turn and zoom the range, and go into a peak

> Status: shipped
> Deps: [peaks-map](peaks-map.md), [forest-turn](forest-turn.md), [forest-zoom](forest-zoom.md), [forest-enter-a-grove](forest-enter-a-grove.md)
> Release: R3
> Tags: constellation, peaks, navigation, accessibility

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

The owner looks at the range from any side and close up, and goes into one peak.

## Acceptance

- The view turns, tilts, zooms and goes into a peak as the forest does with a grove, by pointer, touch and keyboard, and with
  the same three buttons: whole range, from above, from the side.
- With nothing selected, the view turns about its own centre: inside a peak, about that peak. Letting go of a Story does
  not move the view.

## Named tests

- `web/tests/peaks.spec.ts::dragging_turns_and_tilts_the_range`
- `web/tests/peaks.spec.ts::the_wheel_zooms_at_the_pointer`
- `web/tests/peaks.spec.ts::keyboard_turns_tilts_and_zooms`
- `web/tests/peaks.spec.ts::one_finger_turns_and_two_fingers_zoom`
- `web/tests/peaks.spec.ts::list_and_disc_go_to_the_same_peak`
- `web/tests/peaks.spec.ts::whole_range_returns_to_the_start`
- `web/tests/peaks.spec.ts::reduced_motion_jumps`
- `web/tests/peaks.spec.ts::angle_zoom_and_peak_survive_theme_window_and_new_land`
- `web/tests/peaks.spec.ts::every_button_fits_beside_or_below_the_text`
- `web/tests/peaks.spec.ts::what_the_owner_does_last_wins_before_the_next_drawing`
- `web/tests/peaks.spec.ts::a_button_pressed_while_new_land_is_made_stays_in_the_peak`
- `web/tests/peaks.spec.ts::moving_the_land_while_new_land_is_made_wins_over_the_button_before_it`
- `web/tests/peaks-view.test.ts::a_peak_fills_the_map_and_lies_wholly_in_it`
- `web/tests/peaks-view.test.ts::a_peak_never_hides_its_own_cairns_from_any_angle`
- `web/tests/peaks.spec.ts::without_a_selection_the_view_turns_about_its_own_centre`

## State

2027-01-01: built. It uses the forest's controls, which both views now share. Decided while building, not by Ryder: inside a peak
the other cairns are faint and only its own number stays on the land, as in the forest; the text below says how much of the peak
is finished; New land and New stones show the chosen peak whole again from the same angle.

## Owner check

On an iPad, turn the range with one finger, zoom with two, and go into a peak by its number.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
