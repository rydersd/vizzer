# Read and edit a story where it opens

> Status: shipped
> Release: R2
> Deps: [react-view-migration](react-view-migration.md)
> Tags: constellation, stories, editing

## Origin

Owner, 2026-12-24: "when i open a story, just open it in vizzer, and i should be able
to read AND edit the story. the stories live in the projects."

Before this, "read story" asked macOS to open the file in another app, and an edit
stayed in Vizzer's own folder without reaching the story.

## Intent

A story is read and changed in one place, on the page it was opened from. The file in
the project is the story: saving writes it.

## Acceptance

- "read story", "read contract" and "Edit story" open one full-page reader in the
  served page. A story has an Edit button there. A contract that is not a story can be
  read and has no Edit button.
- Save writes the story's own Markdown file in its project. The text it replaced, the
  new text and their difference are kept first, in `vizzer/story-edits/`.
- Only what the owner changed is different in the file. Front matter, line endings and
  the blocks left alone stay as they were. A story the formatted editor cannot keep
  exactly opens as Markdown source, and says so.
- If the file changed after the editor opened, nothing is overwritten. The draft stays
  in the browser and the page says what happened.
- Leaving with unsaved words keeps them in the browser. They can be continued or
  discarded.
- A write that fails leaves both the story and its history as they were.
- The views are refreshed after a save. The open map shows the change when it is
  reloaded, and the saved notice says so.

## Not included

Creating, renaming or deleting a story. Editing from a page opened as a file, where
there is no server to write with.

## Named tests

- `tests/test_story_edits.py::StoryEditTests::test_a_save_changes_the_story_file_and_keeps_the_text_it_replaced`
- `tests/test_story_edits.py::StoryEditTests::test_windows_line_endings_are_kept`
- `tests/test_story_edits.py::StoryEditTests::test_a_failed_save_leaves_story_and_history_as_they_were`
- `tests/test_story_edits.py::StoryEditTests::test_mixed_line_endings_stay_on_the_lines_left_alone`
- `tests/test_story_edits.py::StoryEditTests::test_a_change_made_while_saving_is_not_overwritten`
- `tests/test_story_edits.py::StoryEditTests::test_a_story_swapped_for_a_link_is_neither_read_nor_written`
- `web/tests/keep-markdown.test.ts`
- `web/tests/map-reader.spec.ts::a_story_opens_here_and_is_edited_where_it_is_read`
- `web/tests/map-reader.spec.ts::unsaved_words_are_kept_and_a_refused_save_loses_nothing`
- `web/tests/map-reader.spec.ts::a_draft_older_than_the_file_says_so`
- `web/tests/map-reader.spec.ts::a_contract_opens_in_the_reader_without_an_edit_button`
- `web/tests/map-views.spec.ts::read_contract_opens_it_in_the_page`

## Amendment, 2027-01-01: in the details pane

Ryder asked for the story to open "in the vizzer details pane with a back to the details", with an index and a side by side view. [Read a story in the details pane](story-in-the-details-pane.md) replaces the "one full-page reader" above where a details pane is open. Everything about saving stays as it is.
