# Story graph keyboard navigation

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "The view", Keyboard), approved by the owner on 2026-11-27. Built by Task 11 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Owner said: arrow keys jump around the graph, Enter zooms in, the space bar pans.
- Left and right arrows move the selection along the timeline. Up and down move between branch lanes (designer call).
- Enter zooms into the selected node, one level. Escape zooms back out one level (designer call).
- Hold the space bar and drag to pan.

## Named tests

- (planned) `tests/story_graph_keys.cjs` `right moves along the lane`
- (planned) `tests/story_graph_keys.cjs` `right at the end of a branch rejoins the main line`
- (planned) `tests/story_graph_keys.cjs` `down moves to the alternate lane at the nearest x`
- (planned) `tests/story_graph_keys.cjs` `no selection selects first main-line card`
- (planned) `tests/story_graph_keys.cjs` `enter on a childless node returns the same id`
- (planned) `tests/story_graph_keys.cjs` `single card: every arrow returns it`
- (planned) `tests/browser_story_graph_smoke.js` `after a click on the canvas, ArrowRight changes the selection; Enter zooms in and selects the first child; Escape zooms out; typing a space and arrows into the note input inserts text and does not move the graph` (assessment)

## Open contract questions

- None beyond those in the design.
