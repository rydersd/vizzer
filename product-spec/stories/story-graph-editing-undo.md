# Story graph editing: undo and reload

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Editing), approved by the owner on 2026-11-27. Split out of [Story graph editing](story-graph-editing.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the undo part of Task 9 and Task 2 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- An undo action restores the previous revision, and repeated undo steps back one more revision each time (designer call; multi-step per the assessment).
- Undoing a delete restores the node's folder; undoing an add moves the created folder to `removed/` and leaves `check` clean.
- A write against a stale revision reloads the graph and tells the owner it changed elsewhere.

## Named tests

- (planned) `tests/test_story_graph_store.py::test_undo_restores_deleted_node_and_folder`
- (planned) `tests/test_story_graph_store.py::test_undo_twice_steps_back_two_revisions` (assessment)
- (planned) `tests/test_story_graph_store.py::test_undo_of_add_moves_folder_to_removed` (assessment)
- (planned) `tests/browser_story_graph_smoke.js` `trigger a 409 by applying from the CLI mid-session and assert the reload notice`

## Open contract questions

- None beyond those in the design.
