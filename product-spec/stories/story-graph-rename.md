# Story graph rename

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

Added by owner ruling 2026-11-27 ("start with your recs"); the plan's Task 9 carries it ([Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md)). Design: [Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Editing).

## Acceptance

- Double-clicking a card title, or pressing F2 on the selected card, opens an inline title input (owner ruling 2026-11-27 ("start with your recs")).
- Enter saves the new title; Escape cancels and changes nothing.
- A blank or unchanged title makes no change. A rename never changes the node's folder name.

## Named tests

- (planned) `tests/story_graph_edit.cjs` `rename to the same or a blank title returns no ops` (ruling)
- (planned) `tests/test_story_graph_store.py::test_rename_keeps_folder`

## Open contract questions

- None beyond those in the design.
