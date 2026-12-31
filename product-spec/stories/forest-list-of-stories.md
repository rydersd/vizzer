# Reach every story without a pointer

> Status: backlog
> Deps: [forest-select-a-story](forest-select-a-story.md), [forest-filters](forest-filters.md)
> Release: R2
> Tags: constellation, forest

Part of [read a leaf and see what it needs](forest-read-a-story.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner can read and open any story by keyboard or with a screen reader.

## Acceptance

- Every story can be reached and opened without a pointer: a grove in the list opens to its stories.
- Each entry's spoken name has the title and whether it is finished, open or waiting.
- Stories the filters exclude stay in it and say so.
- Closing a story opened from the list returns the focus to its entry.

## Named tests (planned)

- `web/tests/forest.spec.ts::every_story_opens_from_the_keyboard`
- `web/tests/forest.spec.ts::spoken_names_say_finished_open_or_waiting`
- `web/tests/forest.spec.ts::excluded_stories_stay_in_the_list_and_say_so`
- `web/tests/forest.spec.ts::closing_returns_the_focus_to_the_list_entry`

## Test plan (RC, not automated)

Go through one grove with VoiceOver.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
