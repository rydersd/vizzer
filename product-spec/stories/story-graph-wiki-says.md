# Story graph wiki says

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "Seeding from the wiki"), approved by the owner on 2026-11-27. Split out of [Story wiki seed](story-graph-seed.md) by owner ruling 2026-11-27 ("start with your recs"). Built by Tasks 1, 4 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Seeded nodes are `proposed` (owner ruling 2026-11-27 ("start with your recs")).
- The state word the copied source text states is recorded on the node as `wiki_state`; it is information only and never changes `state` (owner ruling 2026-11-27 ("start with your recs")).
- A node whose `wiki_state` differs from its `state` shows "Wiki says: <state>" with a Confirm button; the owner's click sets `state` to that value (owner-only).
- A re-seed updates `wiki_state` when the wiki's word changes and never touches `state`.
- `wiki_state` is `null` or one of the four states.

## Named tests

- (planned) `tests/test_story_graph_seed.py::test_seeded_state_is_proposed_with_wiki_state` (ruling)
- (planned) `tests/test_story_graph_model.py::test_wiki_state_must_be_a_state_or_none` (ruling)
- (planned) `tests/story_graph_sidebar.cjs` `differing wiki_state shows a confirm action` (ruling)
- (planned) `tests/test_story_graph_store.py::test_owner_can_set_state`

## Open contract questions

- None beyond those in the design.
