# Rivers that flow and leaves that stir

> Status: backlog
> Deps: [forest-map](forest-map.md), [forest-turn-and-zoom](forest-turn-and-zoom.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: "just draw the streams with dotted lines, sparse dots, create clean intersections (join at
connections)"; rivers "should have borders that define the mask for the topographic lines"; "water dots shouldn't be
aligned and they should have currents / eddies"; "there is a slight wind shuffling the leaves." Later the same
day, about the mockup: "the forest view has a weird sparseness ot the water, i don't want to create a super taxing view on
the cpu, but it should look more even."

## Acceptance

- Rivers run downhill between two bank lines. A side river ends on the one it joins. Nothing of the land shows between
  the banks.
- Dots cover the water evenly, at one distance on screen for every river, however it is turned or zoomed: no empty
  stretches, clumps or rows. No water is further than two and a half of those distances from a dot. There are at most
  about 1,500 dots; when the water in view needs more, the distance grows everywhere alike.
- The dots drift with a current: fastest in mid-river and in the narrows, wandering from bank to bank, and turning back
  in small eddies inside bends and below joins. They never leave the water.
- Leaves sway and flutter in gusts that cross the land, so one grove stirs after another. Willow and birch move most,
  valley oak least. Trunks stand still, and leaves stay behind what hides them.
- Leaves hold still while one is being read.
- With reduced motion nothing moves. Movement also stops when another view is open or the page is hidden.
- Movement uses at most a sixth of the time at rest, measured over a minute with the page in front, all redrawing
  included, on a project with 1,500 stories too. A click made during it still answers within 60 ms.

## Not included

Weather, seasons and sound. Water or wind that means something.

## Named tests (planned)

- `web/tests/forest-land.test.ts::side_rivers_end_on_the_river_they_join`
- `web/tests/forest-water.test.ts::dots_stay_in_the_water_apart_and_out_of_rows`
- `web/tests/forest-water.test.ts::no_stretch_of_water_is_empty_after_a_minute_or_a_turn`
- `web/tests/forest-water.test.ts::current_is_fastest_in_mid_river_and_in_the_narrows`
- `web/tests/forest-water.test.ts::some_dots_turn_back_in_eddies`
- `web/tests/forest.spec.ts::leaves_move_at_rest_and_hold_while_one_is_read`
- `web/tests/forest.spec.ts::nothing_moves_with_reduced_motion_or_in_another_view`
- `web/tests/constellation-perf.spec.ts::forest_movement_uses_a_sixth_of_the_time_at_most`
- `web/tests/forest-water.test.ts::the_number_of_dots_has_a_limit_at_every_zoom`
- `web/tests/forest.spec.ts::movement_stops_while_the_page_is_hidden`
- `web/tests/constellation-perf.spec.ts::a_click_during_movement_answers_within_60ms`

Also: `web/tests/forest-water.test.ts::dots_go_with_the_river_when_the_land_turns`,
`web/tests/forest-wind.test.ts::groves_stir_one_after_another_willow_more_than_valley_oak_and_nothing_at_zero_wind`, `web/tests/forest-draw.test.ts::recorded_leaves_have_their_covers_in_paint_order`,
`web/tests/forest-water.test.ts::zooming_out_leaves_no_water_empty` and `dots_are_still_spread_after_twenty_minutes`,
`web/tests/forest.spec.ts::leaves_look_the_same_on_their_own_sheet` and `movement_stops_behind_a_story_that_fills_the_page`. `side_rivers_end_on_the_river_they_join` is part of
`no_tree_stands_in_water_and_rivers_run_downhill`.

## How it is built

- The water has a sheet of its own under the land, which is open where the rivers run. Hills and trees cover it without further work.
- At rest the leaves are on a sheet above the land, with the outlines of what hides them. While the land moves they are drawn with it.
- Water and leaves share one pace: at most 30 steps a second, and a step starts no sooner than seven times the time the last ones took.
- Leaves also hold still while a story is open. The water goes on.
- Movement also stops behind a story that fills the page.
- Dots stay with their river when the land turns. New ones come only where water is empty.
- A land whose seed gives no river has no water to move (2 of 30 sample lands). That was so before; "New land" gives another.

## Test plan (RC, not automated)

Leave the forest open for 20 minutes on a laptop. Check that the fan stays quiet and the dots are still evenly spread.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
- 2026-12-31, afterwards: Ryder asked for more even water, which replaces "sparse dots" as the look to aim for.
