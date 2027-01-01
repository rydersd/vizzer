# Read a story in the details pane, and write beside it

> Status: shipped
> Release: R2
> Deps: [story-read-and-edit](story-read-and-edit.md)
> Tags: constellation, stories, editing
> Appetite: medium

## Origin

Ryder, 2027-01-01: "read story still doesn't open the md file in the vizzer details pane
with a back to the details. when reading stories we should also create an intex for the
sections of stories so user can jump around in long ones. Also, stories should be
editable / discussable directly within vizzer. side by side view, with the story updating
as the user makes changes."

Until now "Read story" covered the whole window, so the map and the question were gone
while reading.

## Intent

Reading a story is a step inside the details pane, not a journey away from it. Writing
shows the story as it will read, while it is written.

## Acceptance

Reading
- "Read story" shows the story in the details pane. The map stays where it was and can be used.
- The pane's first line has a Back button that names where it goes: "Back to details" or
  "Back to question". Back, and Escape, return to the same place: scroll position, chosen
  option, unsent words and keyboard focus.
- Where no details pane is open, for example from the release guide, the story opens over the page as before.
- A link to another story opens that story in the same place. "Previous story" goes back one.
- "Widen" shows the same story over the page, with its comments beside it. "Narrow" brings
  it back into the pane. The place in the text is kept, and the browser remembers the choice.
- Selecting another story on the map closes the reader and shows that story's details.
  Unsaved words are kept, as today.

Sections
- A story with three or more headings has an index of its sections, in their order, with
  the lower level indented. Choosing one scrolls there and moves the keyboard focus to it.
- The index marks the section being read while the text scrolls.
- In the pane the index is a "Sections" menu that stays in view. Widened, it is a column at the left.
- Headings with the same words each lead to their own place.

Writing
- Edit opens two columns over the page: the words being written and, beside them, the
  story as it will read.
- The story beside follows within 250 ms after the last key in the Markdown source, and
  within 400 ms in the formatted editor, which waits 200 ms itself. Typing stays under
  60 ms on the longest story of a project.
- The section being written is in view in the story beside.
- Below 900 px there is room for one column: "Write" and "Read" switch between them.
- Save, drafts, a file changed meanwhile, and refused saves work as in
  [Read and edit a story where it opens](story-read-and-edit.md). Save returns to reading,
  in the place where Edit was pressed.

Talking about it
- Comments on chosen words work in the pane, in the widened view and beside the text
  being written. In the pane they are listed below the story.

## Not included

A conversation with an agent that changes the story. It waits for Ryder's answer to
`question:discuss-a-story-with-an-agent`.

## Named tests

- `web/tests/story-pane.spec.ts::a_story_opens_in_the_pane_and_back_returns_to_the_same_place`
- `web/tests/story-pane.spec.ts::a_question_keeps_its_choice_while_its_story_is_read`
- `web/tests/story-pane.spec.ts::the_index_jumps_to_sections_and_follows_the_reading`
- `web/tests/story-pane.spec.ts::widen_and_narrow_keep_the_place_and_are_remembered`
- `web/tests/story-pane.spec.ts::the_story_beside_follows_what_is_written`
- `web/tests/story-pane.spec.ts::one_column_on_a_narrow_window`
- `web/tests/story-pane.spec.ts::comments_work_in_the_pane_and_while_writing`
- `web/tests/story-pane.spec.ts::another_story_on_the_map_closes_the_reader_and_keeps_the_draft`
- `web/tests/story-pane.spec.ts::a_comment_stays_on_its_words_while_the_story_is_rewritten`
- `web/tests/story-pane.spec.ts::escape_in_the_story_beside_keeps_the_last_words`
- `web/tests/story-pane.spec.ts::the_pane_follows_a_choice_and_fresh_data_while_a_story_is_read`
- `web/tests/story-pane.spec.ts::two_headings_need_no_index_and_escape_returns_to_the_text`
- `web/tests/story-pane.spec.ts::choosing_another_story_keeps_the_last_words`
- `web/tests/story-pane.spec.ts::leaving_the_page_keeps_the_last_words`
- `tests/test_story_comments.py::Reader::test_node_reader_comment_logic`

## Test plan (RC)

On the iPad and on the Mac: read a long story in the pane, jump through its sections, turn
the map meanwhile, edit it beside the live story, save, and check the file.
