# See which groves a grove needs

> Status: backlog
> Deps: [forest-enter-a-grove](forest-enter-a-grove.md)
> Release: R2
> Tags: constellation, forest

Part of [read a leaf and see what it needs](forest-read-a-story.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner sees which other capabilities one capability depends on.

## Acceptance

- Selecting a grove draws a bracket beside the list: a ring at the grove, and an arm to each grove it needs. A solid arm
  means every story it directly needs there is finished, a dashed one that some are not. The needed groves have hollow
  discs on the land.
- Pointing at a grove in the list or on the land marks it in both places and joins the two with a line.
- When the list is longer than the window it scrolls, and an arm to a grove out of sight ends at the list's edge.

## Named tests (planned)

- `web/tests/forest.spec.ts::brackets_match_the_dependencies_between_groves`
- `web/tests/forest.spec.ts::an_arm_is_dashed_when_one_needed_story_is_unfinished`
- `web/tests/forest.spec.ts::pointing_at_a_grove_marks_it_in_the_list_and_on_the_land`
- `web/tests/forest.spec.ts::a_long_list_scrolls_and_brackets_end_at_its_edge`

## Test plan (RC, not automated)

In a project with 25 or more capabilities, choose three groves and compare the brackets with the stories' own
dependencies.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
