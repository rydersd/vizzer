# Reach every story without a pointer

> Status: building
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

## Named tests

- `web/tests/forest.spec.ts::every_story_opens_from_the_keyboard`
- `web/tests/forest.spec.ts::spoken_names_say_finished_open_or_waiting`
- `web/tests/forest.spec.ts::excluded_stories_stay_in_the_list_and_say_so`
- `web/tests/forest.spec.ts::closing_returns_the_focus_to_the_list_entry`
- `web/tests/forest.spec.ts::an_open_list_keeps_the_other_groves_and_their_brackets_near`

## State

2027-01-01: built. Decided while building, not by Ryder: the chosen grove gets a line "Stories" below its row, and
pressing it opens them. They do not open by themselves, because a large grove would push the groves it needs, and their
brackets, out of sight. Once open they stay open from grove to grove. They scroll in a box of their own and are in order
of title. A filled dot is finished, an outline open, a dotted one waiting. Closing a story returns to the entry also when
another story was opened from the panel on the way. Escape leaves the grove and puts the focus on its row.

## Test plan (RC, not automated)

Go through one grove with VoiceOver.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
