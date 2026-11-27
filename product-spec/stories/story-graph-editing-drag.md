# Story graph editing: drag

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Editing), approved by the owner on 2026-11-27. Split out of [Story graph editing](story-graph-editing.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the drag part of Task 9 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Drag a node along the timeline to reorder it, between lanes to rebranch it, or onto another parent of the right level to regroup it.
- Beats and other nodes can be regrouped by hand in the graph.
- An order toggle switches the drawn sequence between causal and audience links (designer call); a lane move applies to the active order only.

## Named tests

- (planned) `tests/story_graph_edit.cjs` `drop to the left of a sibling reorders`
- (planned) `tests/story_graph_edit.cjs` `drop on another lane sets the lane for the active order only`
- (planned) `tests/story_graph_edit.cjs` `drop on a frame of the wrong level returns no ops`
- (planned) `tests/test_story_graph_store.py::test_invalid_result_is_refused`

## Open contract questions

- None beyond those in the design.
