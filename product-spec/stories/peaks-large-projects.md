# The peaks are quick on a large project

> Status: backlog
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

## Named tests (planned)

- `web/tests/constellation-perf.spec.ts::peaks_interactions_within_60ms`
- `web/tests/constellation-perf.spec.ts::peaks_block_the_page_for_at_most_60ms`
- `web/tests/constellation-perf.spec.ts::peaks_turn_smoothly_with_1500_stories`
- `web/tests/peaks.spec.ts::a_newer_choice_replaces_a_range_in_progress`
- `web/tests/peaks.spec.ts::nothing_is_drawn_before_the_view_is_opened`

## Owner check

On the largest real project in Safari, turn the range for a minute with nothing else running. Nothing stutters.
