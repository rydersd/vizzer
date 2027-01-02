# Filter and search the range

> Status: building
> Deps: [peaks-select-a-story](peaks-select-a-story.md), [peaks-list-of-stories](peaks-list-of-stories.md), [forest-filters](forest-filters.md)
> Release: R3
> Tags: constellation, peaks, filters

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

The owner uses the header's filters in Peaks and no Story seems to be missing.

## Acceptance

- Filters, counters and search fade stones and never remove them. The list keeps its counts.

## Named tests

- `web/tests/peaks.spec.ts::filters_and_counters_fade_stones_and_keep_counts`
- `web/tests/peaks.spec.ts::search_fades_stones_and_without_a_match_all_are_faint`
- `web/tests/peaks.spec.ts::an_excluded_stone_cannot_be_pointed_at`
- `web/tests/peaks.spec.ts::a_filter_keeps_the_selected_story_and_its_links`
- `web/tests/peaks.spec.ts::excluded_stories_stay_in_the_list_and_say_so`
- `web/tests/peaks-point.test.ts::an_excluded_stone_does_not_hide_the_one_behind_it`
- `web/tests/peaks-point.test.ts::only_an_excluded_stone_is_faint_and_its_outline_too`

## State

2027-01-01: built. Decided while building, not by Ryder, and as in the forest: an excluded stone keeps about a sixth of its strength;
a search without a match leaves every stone faint; only filters that leave nothing hide the land. Measured once with 1,500 Stories
while other checks ran: a search answers in 44 to 83 ms in WebKit, which is for [large projects](peaks-large-projects.md).

## Owner check

Filter a real project by status and by search, and compare the number of full-strength stones with the counter.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
