# Story graph editing

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Editing), approved by the owner on 2026-11-27. Built by the non-alternate parts of Task 9 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Beats and other nodes can be regrouped and relinked by hand in the graph.
- Drag a node along the timeline to reorder it, between lanes to rebranch it, or onto another parent of the right level to regroup it.
- Drag from a node's edge to another node to wire them, then pick the link kind.
- Add a sub-node from any node. A shot can hold several angles; angles can be wired together with `cut` links.
- Deleting a node with children asks first and moves the children to the unplaced tray (designer call).
- An order toggle switches the drawn sequence between causal and audience links (designer call).
- An unplaced tray lists unplaced nodes and accepts drags out of it (designer call).
- A write against a stale revision reloads the graph and tells the owner it changed elsewhere.
- An undo action restores the previous revision (designer call).

## Named tests

- (planned) `tests/story_graph_edit.cjs` `drop to the left of a sibling reorders`
- (planned) `tests/story_graph_edit.cjs` `drop on another lane sets the lane for the active order only`
- (planned) `tests/story_graph_edit.cjs` `drop on a frame of the wrong level returns no ops`
- (planned) `tests/story_graph_edit.cjs` `wire to self returns no ops`
- (planned) `tests/story_graph_edit.cjs` `add child under an angle returns an error`
- (planned) `tests/story_graph_edit.cjs` `delete with children needs confirmation`
- (planned) `tests/browser_story_graph_smoke.js` trigger a 409 by applying from the CLI mid-session and assert the reload notice

## Open contract questions

- None beyond those in the design.
