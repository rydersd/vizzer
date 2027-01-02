# Hiking trails between the peaks

> Status: shipped
> Deps: [peaks-map](peaks-map.md), [peaks-read](peaks-read.md)
> Release: R3
> Tags: constellation, peaks, dependencies

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Owner intent

Ryder, 31 Dec 2026: "there should be hiking trails between them. paths' cutting into the topology."

## Acceptance

- Trails join neighbouring peaks, and neighbouring cairns on a peak. Every peak, and every cairn of two or more stones,
  can be reached on them.
- A trail is dug into the land: a level bed with short steep banks. Contours bend at it and stop at its edges. Close up,
  short ticks mark the bank.
- Trails wind to avoid steep ground and join older trails where they can.
- Pointing at a peak colors the way to each capability it needs: solid where the needed Stories are finished, dashed where
  some are not. The way uses the trails that are there, and has one of its own only where that would be a long way round.
- A trail by itself says only that two places are neighbours, and the key says so.
- Trails go round cairns. In the mockup some still pass under a loose stone where stones are crowded; here none does.
- A changed status moves no trail.

## Named tests

- `web/tests/peaks-trails.test.ts::every_peak_and_cairn_can_be_reached`
- `web/tests/peaks-trails.test.ts::no_trail_passes_under_a_stone`
- `web/tests/peaks-trails.test.ts::trails_stay_on_the_land_and_bend_gently`
- `web/tests/peaks-trails.test.ts::a_trail_goes_round_steep_ground`
- `web/tests/peaks-trails.test.ts::a_new_trail_joins_an_older_one`
- `web/tests/peaks-trails.test.ts::every_needed_capability_has_a_way`
- `web/tests/peaks-trails.test.ts::a_status_change_moves_no_trail`
- `web/tests/peaks-trails.test.ts::the_way_to_what_a_peak_needs_is_drawn_from_cairn_to_cairn`
- `web/tests/peaks-dig.test.ts::contours_stop_at_the_trail_edges`
- `web/tests/peaks-dig.test.ts::a_trail_is_a_level_bed_with_short_steep_banks`
- `web/tests/peaks-dig.test.ts::the_ground_under_a_cairn_is_not_dug`
- `web/tests/peaks-dig.test.ts::the_edges_of_a_trail_open_where_trails_meet`
- `web/tests/peaks-dig.test.ts::ticks_mark_the_bank_on_the_higher_side`
- `web/tests/peaks-dig.test.ts::every_mark_lies_in_the_strips_of_its_place`
- `web/tests/peaks.spec.ts::the_way_is_solid_when_finished_and_dashed_when_not`

## Notes from the build, 2027-01-01

- That a trail by itself only joins neighbours is said in [the key](peaks-key.md), which came after the trails.
- The way is colored for the peak that is pointed at, on the land, in the list or with the keyboard, and otherwise for the
  chosen peak. Where a solid and a dashed way share a stretch, the stretch is dashed.
- For a chosen peak the text below says what the colored trails are, so the meaning does not rest on color alone.
- Cairns stand a little further apart than before, so that a trail fits between two of them.
- A single stone, loose or the whole of its cairn, has no trail. The one exception: a peak with nothing but single stones
  has a trail to the one on its summit.
- The colored way is drawn over the land, as in the mockup, so it can be followed where a hill hides its trail.
- On the largest lands the ground is made of coarser pieces, so the bed there is less level. Its edges, its ticks and the
  contours that stop at it are the same.
- Under a large cairn the top falls away, so a trail begins a little below the outer stones. That is the shape of the peak as it
  was before, and no trail changes it.

## Owner check

Turn the land to a low angle: do the trails look cut into the slope, not drawn on it?

## Closed 2027-01-02

Every named test passed in the full check round of 2027-01-02, and the work was merged as
[PR #187](https://github.com/rydersd/vizzer/pull/187). Safari itself and an iPad were not tried. The owner check above is still open.
