# Point at a leaf to see what it waits for

> Status: backlog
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

## Named tests (planned)

- `web/tests/forest.spec.ts::pointing_at_a_leaf_names_what_it_waits_for`
- `web/tests/forest.spec.ts::pointing_draws_lines_to_what_the_story_needs`
- `web/tests/forest.spec.ts::moving_away_restores_the_forest`

## Test plan (RC, not automated)

Point at ten waiting stories in a real project and compare what is named with the stories themselves.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
