# The peaks are quick on a large project

> Status: building
> Deps: [peaks-map](peaks-map.md), [peaks-read](peaks-read.md), [peaks-trails](peaks-trails.md), [peaks-stones](peaks-stones.md), [peaks-mist](peaks-mist.md), [forest-large-projects](forest-large-projects.md)
> Release: R3
> Tags: constellation, peaks, performance

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Intent

The mockup breaks the 60 ms rule. In single runs on one busy Mac, building the range took 84 to 129 ms with 140 Stories and
408 to 567 ms with 1,327. Before trails were added it took 15 and 54 ms, so finding the trails is most of it.

## Acceptance

Measured on the 1,500-story test project, as the forest is:

- Opening the peaks shows the list, the counts and the text within 60 ms. The drawing follows when it is ready, and
  nothing blocks the page for longer than 60 ms while it is made.
- Choosing a peak, pointing at a stone, opening a list entry or a Story, New land, New stones and a theme change each show
  their result, or that they are at work, within 60 ms.
- A second choice while a drawing is being made replaces the first. The older one never appears.
- Turning the land keeps the middle frame under 17 ms, and 95 of 100 frames under 34 ms, with mist on. The mockup's middle
  frame is 33 ms with 1,327 Stories.
- Going back to a range already drawn in this visit shows it within 60 ms.
- Projects that never open the peaks pay nothing for them: no work before the view is opened.

## Named tests

- `web/tests/constellation-perf.spec.ts::peaks_interactions_within_60ms`
- `web/tests/constellation-perf.spec.ts::peaks_block_the_page_for_at_most_60ms`
- `web/tests/constellation-perf.spec.ts::peaks_turn_smoothly_with_1500_stories`
- `web/tests/constellation-perf.spec.ts::returning_to_drawn_peaks_within_60ms`
- `web/tests/peaks.spec.ts::a_newer_choice_replaces_a_range_in_progress`
- `web/tests/peaks.spec.ts::nothing_is_drawn_before_the_view_is_opened`
- `web/tests/peaks.spec.ts::a_large_range_has_all_its_marks_when_it_rests`
- `web/tests/peaks.spec.ts::a_large_range_is_finished_after_an_interruption`
- `web/tests/peaks.spec.ts::coming_back_shows_the_range_as_it_was_made_last`
- `web/tests/peaks.spec.ts::a_click_opens_the_stone_that_is_painted_while_a_filter_is_on_its_way`
- `web/tests/peaks-point.test.ts::a_quick_drawing_keeps_every_stone_and_number_in_place`
- `web/tests/peaks-point.test.ts::the_bands_of_a_drawing_show_all_of_it_once`

## Notes from the build, 2027-01-01

- This is the first part: the range as it is now, without trails, more kinds of stone or mist. Each of those adds work, so
  the same four speed tests have to pass again with each of them, and the Story stays open until then.
- The range is made in short pieces, and a newer choice stops an older one.
- While a range of more than 500 Stories moves, finished stones have an even outline without inner lines, and the ground has
  two kinds of height line. Every stone, number and edge of the ground stays in its place. Smaller ranges move with all their marks.
- When it has rested for 140 ms, the same picture is painted over it with all its marks, in four bands from top to bottom,
  one in each frame. Painted at once, it kept the page busy for too long where there is no graphics chip.
- Lines and ground are drawn with the points that show at the current zoom. A point that would move a line by less than about
  an eighth of a pixel, or the ground by less than a quarter, is left out. While the range moves, a height line may run up to
  0.6 pixels beside its place.
- A new zoom needs new points. While the range moves, ten strips get theirs in each frame, and the others use the points of
  the nearest zoom meanwhile. At rest they are worked out before the bands are painted, 8 ms in each frame.
- Measured with 1,500 Stories on a shared Mac, one run: every action shows its result within 33 ms, and the longest pause is
  51 ms, when a peak is chosen. The middle frame while turning takes 17 ms in WebKit, 95 of 100 stay under 18 ms, and
  returning takes 34 to 46 ms. Safari itself and an iPad were not measured.
- The last range made is kept until the page is closed, so that returning to it does not make it again.
- The pointer finds what is painted, also while a new filter is on its way to the sheet.
- Measured again with [trails](peaks-trails.md), one run on a quiet shared Mac: every action shows its result within 32 ms, no
  pause is longer than 50 ms, the middle frame while turning takes 17 ms and 95 of 100 stay under 19 ms, returning takes 32 to
  39 ms. The range is drawn about half a second after opening. Turning has no time to spare for more marks.
- Measured again with [the key](peaks-key.md) open, as on a first visit, one run: the list, counts and text show within 18 ms of
  opening. Actions take up to 24 ms, returning 32 to 44 ms, turning is as before, and the longest pause is 56 ms, when a peak is chosen.
- Measured again with [eight sorts of stone](peaks-stones.md), one run on a quiet Mac: actions take up to 26 ms, returning 33 to
  46 ms, turning is as before, and the longest pause is 57 ms, when the theme changes. An earlier run, while another program used
  a whole core, had two pauses of 62 and 64 ms, so a busy computer can go over the limit.

## Owner check

On the largest real project in Safari, turn the range for a minute with nothing else running. Nothing stutters.
