# Point at a leaf to see what it waits for

> Status: building
> Deps: [forest-map](forest-map.md)
> Release: R2
> Tags: constellation, forest

Part of [read a leaf and see what it needs](forest-read-a-story.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner learns what holds a story up without opening it.

## Acceptance

- Pointing at a leaf names the story, its status, and each unfinished story it needs, with that story's grove when it is
  another one.
- The rest of the forest fades, and lines join the leaf to the stories it needs.
- Moving away restores the forest.

## Not included

What waits for a story that is only pointed at. Reading without a pointer: [the list](forest-list-of-stories.md) does that.

## Named tests

- `web/tests/forest.spec.ts::pointing_at_a_leaf_names_what_it_waits_for`
- `web/tests/forest.spec.ts::pointing_draws_lines_to_what_the_story_needs`
- `web/tests/forest.spec.ts::moving_away_restores_the_forest`
- `web/tests/forest.spec.ts::a_need_in_another_grove_is_named_with_its_grove`
- `web/tests/forest.spec.ts::a_long_list_of_needs_can_be_read_to_its_end`
- `web/tests/forest.spec.ts::the_count_of_needs_that_do_not_fit_is_never_cut_off`
- `web/tests/forest-point.test.ts` (the nearest leaf, hills that hide one, and only the leaves of the grove you are in)

## State

2027-01-01: built. Decided while building, not by Ryder: the lines are ink and not red as in the mockup, because red is only
for a selected story. A line to an unfinished story is broken. The story is named on a card in a corner of the map, at the
top when its leaf is in the lower half. When not all
needs fit on the map, the card says how many more there are. A leaf behind a hill cannot be pointed at. Turning, zooming, pressing the
button, opening a story and going elsewhere end the pointing. A finger cannot point; touching a leaf comes with [selecting a story](forest-select-a-story.md).

## Test plan (RC, not automated)

Point at ten waiting stories in a real project and compare what is named with the stories themselves.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
