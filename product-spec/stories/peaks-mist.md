# Mist between the peaks

> Status: building
> Deps: [peaks-map](peaks-map.md)
> Release: R3
> Tags: constellation, peaks, motion

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Owner intent

Ryder, 31 Dec 2026: "one more thing for the carns, have misty clouds floating through the peaks."

## Acceptance

- Banks of pale mist drift slowly at mid-slope. Nearer peaks stand in front of them, and farther ones fade behind.
- Over a cairn behind it, mist has at most 30 percent of its strength, so finished and unfinished can still be told apart.
- There is none in front of the peak one is in, and none when looking from straight above.
- **Mist** turns it off and on, and the choice is kept in that browser.
- With reduced motion it stands still. It also stops when another view is open or the page is hidden.
- Movement never delays a click, and the land is not redrawn for it: at rest it uses at most a sixth of the time, on a
  project with 1,500 Stories too.

## Not included

Mist that means something, and other weather.

## Chosen while building

- While the land moves, the mist lifts within a sixth of a second. It gathers again once the land rests. Turning a project with
  1,500 Stories already uses all the time there is for a picture, and mist left behind would lie in front of the wrong peaks.
- The mist lies on a sheet of its own. When the land rests, the outlines of five layers of ground and stones are cut out once;
  after that only the clouds move. This is done three milliseconds at a time, because a click in the middle of it took up to 66 ms
  when it was done in one go. It stops when the mist is turned off or nobody sees the page.
- It is on until someone turns it off, and the choice counts for every project in that browser.
- A cloud needs two to four minutes to cross the land, always to the right of the view. **New land** brings other clouds.
- The buttons below the map are a little narrower, so that seven take no more room than six did and the map keeps its height.
- The numbers of the peaks and every cairn in front of a cloud stay free of mist.

## Named tests

- `web/tests/peaks-mist.test.ts::mist_thins_over_cairns_behind_it`
- `web/tests/peaks-mist.test.ts::mist_drifts_to_the_right_and_comes_back_after_fading_out`
- `web/tests/peaks-mist.test.ts::each_bank_lies_on_the_edge_between_two_layers`
- `web/tests/peaks-mist.test.ts::no_bank_is_before_the_open_peak_or_over_its_top`
- `web/tests/peaks-mist.test.ts::mist_that_failed_once_gathers_when_it_is_wanted_again`
- `web/tests/peaks-mist.test.ts::gathering_stops_at_once_when_nobody_sees_it`
- `web/tests/peaks-mist.test.ts::mist_of_another_land_never_shows`
- `web/tests/peaks.spec.ts::the_thickest_mist_leaves_every_stone_and_the_cut_sides_readable`
- `web/tests/peaks.spec.ts::new_land_keeps_its_own_weather`
- `web/tests/peaks.spec.ts::no_mist_before_the_open_peak_or_from_above`
- `web/tests/peaks.spec.ts::mist_button_choice_is_kept`
- `web/tests/peaks.spec.ts::mist_drifts_while_the_land_is_not_drawn_again`
- `web/tests/peaks.spec.ts::mist_stands_still_with_reduced_motion_and_in_another_view`
- `web/tests/constellation-perf.spec.ts::peaks_mist_uses_a_sixth_of_the_time_at_most`

## Owner check

In Safari, leave it open for some minutes. Is the mist calm, and enough of it? The mockup was tested only in Chrome.
