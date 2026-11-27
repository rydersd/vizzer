# Story graph original changed

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "Seeding from the wiki"), approved by the owner on 2026-11-27. Split out of [Story wiki seed](story-graph-seed.md) by owner ruling 2026-11-27 ("start with your recs"). Built by Tasks 4, 7 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Each copy records its origin and the original's hash. If the original later changes, the node shows an "original changed" flag with a "Pull in" action.
- Pull in copies the current original into the node folder as an extra file named `<stem>.updated-<date><ext>`; nothing is overwritten and the original is never touched.

## Named tests

- (planned) `tests/test_story_graph_seed.py::test_changed_original_is_flagged_and_pull_adds_a_file`
- (planned) `tests/test_story_graph_http.py::test_pull_original_adds_file` (assessment)

## Open contract questions

- None beyond those in the design.
