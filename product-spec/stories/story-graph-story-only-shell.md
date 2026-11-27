# Story graph story-only shell

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "Installing into Spurious Interrupt"), approved by the owner on 2026-11-27. Split out of [Story graph view](story-graph-view.md) by owner ruling 2026-11-27 ("start with your recs"). Built by Task 12 step 1 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- A project with no spec tree shows the Story graph and the project library and hides empty work views (designer call).
- When the work graph has no delivery items, the landing page links straight to the Story graph.

## Named tests

- (planned) `tests/test_render_story_graph.py::test_story_only_project_links_to_story_graph`

## Open contract questions

- None beyond those in the design. Task 12 steps 2 to 5 (installing into Spurious Interrupt, seeding, the owner's acceptance check) are orchestrator steps, not Story acceptance.
