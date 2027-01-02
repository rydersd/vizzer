# Reach every Story of the range from the list

> Status: shipped
> Deps: [peaks-select-a-story](peaks-select-a-story.md), [forest-list-of-stories](forest-list-of-stories.md)
> Release: R3
> Tags: constellation, peaks, accessibility

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

The owner reads and opens any Story without a pointer.

## Acceptance

- A capability in the list opens to its epics and Stories, unfinished ones first, one capability at a time. Without epics it
  opens straight to its Stories. Pointing at an entry marks its stone, and pointing at a stone marks its entry when it is open.
- Each entry's spoken name has the title and whether the Story is finished, open or waiting.

## Named tests

- `web/tests/peaks.spec.ts::a_capability_opens_to_epics_and_stories_unfinished_first`
- `web/tests/peaks.spec.ts::list_entries_and_stones_mark_each_other`
- `web/tests/peaks.spec.ts::every_story_opens_from_the_keyboard`
- `web/tests/peaks.spec.ts::escape_in_the_stories_goes_to_the_row_of_the_peak`
- `web/tests/peaks-model.test.ts::an_epic_and_linked_stories_without_an_epic_are_told_apart`

## State

2027-01-01: built. Decided while building, not by Ryder: the Stories of a peak are open at first, unlike in the forest, and can be
folded; Stories without an epic come last; a marked entry shows its stone and lines without the card.

## Owner check

Go through one peak with VoiceOver.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
