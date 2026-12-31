# Mist between the peaks

> Status: backlog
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

## Named tests (planned)

- `web/tests/peaks-mist.test.ts::mist_thins_over_cairns_behind_it`
- `web/tests/peaks.spec.ts::no_mist_before_the_open_peak_or_from_above`
- `web/tests/peaks.spec.ts::mist_button_choice_is_kept`
- `web/tests/peaks.spec.ts::mist_stands_still_with_reduced_motion_and_in_another_view`
- `web/tests/constellation-perf.spec.ts::peaks_mist_uses_a_sixth_of_the_time_at_most`

## Owner check

In Safari, leave it open for some minutes. Is the mist calm, and enough of it? The mockup was tested only in Chrome.
