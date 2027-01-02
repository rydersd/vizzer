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
- While a filter or search leaves some stories out, the list also says beside each grove's name how many of its stories
  match ("6 match"). A grove without a match gets no such line.
- While 50 or fewer stories match, each matching leaf has a thin ring in ink. The selected story keeps its own ring in the
  attention color and gets no second one. In a grove, only that grove's matches are ringed.
- A selected story that the filters exclude stays selected, with its links.

## Named tests

- `web/tests/forest.spec.ts::filters_and_counters_fade_leaves`
- `web/tests/forest.spec.ts::search_fades_leaves_and_keeps_the_counts`
- `web/tests/forest.spec.ts::an_excluded_leaf_cannot_be_pointed_at`
- `web/tests/forest.spec.ts::a_filter_keeps_the_selected_story_and_its_links`
- `web/tests/forest-draw.test.ts::a_willow_strand_fades_unless_it_carries_a_leaf_that_stays`
- `web/tests/forest.spec.ts::the_search_count_stays_clear_of_the_field`
- `web/tests/forest.spec.ts::a_search_rings_the_matches_and_counts_them_in_the_list`
- `web/tests/forest.spec.ts::more_than_fifty_matches_are_counted_but_not_ringed`
- `web/tests/forest-draw.test.ts::a_match_is_ringed_in_ink_and_the_selected_one_only_in_the_attention_color`
- `web/tests/forest-draw.test.ts::in_a_grove_only_its_own_matches_are_ringed`
- `web/tests/forest-draw.test.ts::a_match_behind_the_number_of_a_grove_is_ringed_around_it`

## State

2027-01-01: built. Decided while building, not by Ryder: an excluded leaf keeps about a sixth of its strength, its twig
too, and trunks, branches and ground stay as they are. A search without a match leaves every leaf faint. When the filters
themselves leave nothing, the land is hidden and the page says so, as in the other views. The text below the map keeps
counting every story.

2027-01-01, after it went live: in a large project the strands of the willows hid the leaves a search had found. A strand
now fades too, unless a story that stays hangs on it. The count under the search field is shorter, because it ran over
two lines and into the field, in every view.

2027-01-02: rings and match counts built. Decided while building, not by Ryder: the count stands under the finished count, so
that the names keep their width; the rings step back with the land while a leaf is pointed at; a ring leaves the number of a
grove free, and a match hidden behind a number is ringed around it. In a large forest a search now answers in the list first, and the land follows. Before, the whole land was drawn
before the page answered.

## Test plan (RC, not automated)

Filter a real project by status and by search, and compare the number of full-strength leaves with the counter.
Search a real project for a word that few stories have: the matches are found at a glance, and the rings hide neither leaves
nor land.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
- 2027-01-02: match counts and rings added. Ryder's answer to `question:forest-search-marks`: "Ring each match, and count
  matches in the list", with rings only while 50 or fewer stories match, thin and in ink.
