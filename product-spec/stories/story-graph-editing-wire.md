# Story graph editing: wire

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Editing), approved by the owner on 2026-11-27. Split out of [Story graph editing](story-graph-editing.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the wire part of Task 9 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Drag from a node's edge to another node to wire them, then pick the link kind from a chooser.
- A node cannot be wired to itself, and a pair that already has that kind is not wired twice.
- Angles can be wired together with `cut` links.

## Named tests

- (planned) `tests/story_graph_edit.cjs` `wire to self returns no ops`
- (planned) `tests/test_story_graph_model.py::test_causal_cycle_is_reported`
- (planned) `tests/test_story_graph_model.py::test_related_cycle_is_allowed`

## Open contract questions

- None beyond those in the design.
