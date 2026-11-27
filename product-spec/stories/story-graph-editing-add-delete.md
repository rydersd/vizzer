# Story graph editing: add and delete

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Editing), approved by the owner on 2026-11-27. Split out of [Story graph editing](story-graph-editing.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the add and delete part of Task 9 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Add a sub-node from any node; a shot can hold several angles. Adding under an angle is refused.
- Deleting a node with children asks first and moves the children to the unplaced tray (designer call).
- An unplaced tray lists unplaced nodes and accepts drags out of it (designer call).

## Named tests

- (planned) `tests/story_graph_edit.cjs` `add child under an angle returns an error`
- (planned) `tests/story_graph_edit.cjs` `delete with children needs confirmation`
- (planned) `tests/test_story_graph_store.py::test_delete_moves_folder_and_unplaces_children`

## Open contract questions

- None beyond those in the design.
