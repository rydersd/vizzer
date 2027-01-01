# Filter and search the forest

> Status: shipped
> Deps: [forest-select-a-story](forest-select-a-story.md)
> Release: R2
> Tags: constellation, forest

Part of [read a leaf and see what it needs](forest-read-a-story.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner uses the header's filters in the forest as on the map.

## Acceptance

- The header's filters, counters and search apply. A leaf they exclude is drawn faint and cannot be pointed at, but
  stays, because a missing leaf would look like a story that does not exist. (On the map a filter removes the node.)
- The list keeps its counts.
- A selected story that the filters exclude stays selected, with its links.

## Named tests

- `web/tests/forest.spec.ts::filters_and_counters_fade_leaves`
- `web/tests/forest.spec.ts::search_fades_leaves_and_keeps_the_counts`
- `web/tests/forest.spec.ts::an_excluded_leaf_cannot_be_pointed_at`
- `web/tests/forest.spec.ts::a_filter_keeps_the_selected_story_and_its_links`
- `web/tests/forest-draw.test.ts::a_willow_strand_fades_unless_it_carries_a_leaf_that_stays`
- `web/tests/forest.spec.ts::the_search_count_stays_clear_of_the_field`

## State

2027-01-01: built. Decided while building, not by Ryder: an excluded leaf keeps about a sixth of its strength, its twig
too, and trunks, branches and ground stay as they are. A search without a match leaves every leaf faint. When the filters
themselves leave nothing, the land is hidden and the page says so, as in the other views. The text below the map keeps
counting every story.

2027-01-01, after it went live: in a large project the strands of the willows hid the leaves a search had found. A strand
now fades too, unless a story that stays hangs on it. The count under the search field is shorter, because it ran over
two lines and into the field, in every view.

## Test plan (RC, not automated)

Filter a real project by status and by search, and compare the number of full-strength leaves with the counter.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
