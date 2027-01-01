# Go into one grove

> Status: building
> Deps: [forest-zoom](forest-zoom.md)
> Release: R2
> Tags: constellation, forest

Part of [turn, tilt and zoom the forest](forest-turn-and-zoom.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner can look at one capability alone, then return to the whole forest.

## Acceptance

- Choosing a grove in the list, or its disc on the land, flies into it and fades the others. With reduced motion the view
  changes at once.
- **Whole forest** flies out. So does Escape when no story is open. When one is, Escape closes it first.
- With nothing selected, the land turns about the grove's centre. With a story selected it turns about the leaf, as
  outside.
- Closing a story, changing a theme or changing the window size stays in the grove.
- A grove can be chosen and left by keyboard.

## Named tests

- `web/tests/forest.spec.ts::choosing_a_grove_goes_in_and_escape_comes_out`
- `web/tests/forest.spec.ts::list_and_disc_go_to_the_same_grove`
- `web/tests/forest.spec.ts::escape_closes_the_story_before_it_leaves_the_grove`
- `web/tests/forest.spec.ts::in_a_grove_the_land_turns_about_the_grove_or_the_selected_leaf`
- `web/tests/forest.spec.ts::reduced_motion_jumps_into_a_grove`
- `web/tests/forest.spec.ts::the_grove_survives_theme_and_window_size`
- `web/tests/forest-view.test.ts::a_grove_fills_the_map_and_lies_wholly_in_it`
- `web/tests/forest-view.test.ts::another_window_size_during_the_flight_into_a_grove_ends_at_the_whole_grove`
- `web/tests/forest-view.test.ts::a_grove_still_fits_when_the_screen_is_turned_sideways`

## State

2027-01-01: built, as in the approved mockup: only the chosen grove keeps its number on the land, and the others are faint,
fainter still where they stand before it. Decided while building, not by Ryder: in the list the chosen grove is bold with a
black disc, because red is only for a selected story. The text below the map says how much of the grove is finished. From
above and From the side show the whole grove while no story is selected. New land and New trees stay in the grove. Escape
in a search field with words in it clears the search first.

## Test plan (RC, not automated)

In a project with 25 or more capabilities, go into five groves, from the list and from their discs.

## Approval

- 2026-12-31: the wording was approved as part of [turn, tilt and zoom the forest](forest-turn-and-zoom.md),
  and moved here when that Story was split (`question:forest-story-splits`).
