# Story graph alternates

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "The graph file", "The view", "Thumbnails"), approved by the owner on 2026-11-27. Built by the alternate parts of Tasks 1, 2, 8 and 9 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Selecting nodes and grouping them creates alternates ("Group as alternates"). The group draws as a stack; one member can be marked chosen. Unchosen members stay.
- Alternate rules (designer call): members share one parent and one level; a node belongs to at most one group.
- Links into and out of the stretch attach to the group, so swapping the chosen member never rewires the timeline. Links between a member's own children stay on those children (designer call).
- Unchosen members and their subtrees stay in the file and in the contract illmater reads, marked as unchosen. They draw as branch lanes (designer call).
- An alternate group draws as parallel lanes over the same stretch of timeline, one lane per member, forking before the group and rejoining after it. The chosen member takes the main line.
- The chosen member's card draws at twice the size of the others.
- Marking an alternate chosen is owner-only.
- Moving a member to another parent removes it from the group; a group left with one member is dissolved (designer call).

## Named tests

- (planned) `tests/test_story_graph_model.py::test_alternates_must_share_parent_and_level`
- (planned) `tests/test_story_graph_model.py::test_node_in_two_alternate_groups_is_reported`
- (planned) `tests/test_story_graph_store.py::test_moving_an_alternate_to_another_parent_leaves_the_group`
- (planned) `tests/story_graph_layout.cjs` `alternates share a column on separate lanes, chosen on lane 0 at scale 2`
- (planned) `tests/story_graph_layout.cjs` `unchosen group puts the first member on lane 0 at scale 1`
- (planned) `tests/story_graph_edit.cjs` `group of mixed parents returns an error`
- (planned) `tests/browser_story_graph_smoke.js` group two beats, choose one, reload, assert the chosen one is on lane 0 and drawn larger

## Open contract questions

- None beyond those in the design.
