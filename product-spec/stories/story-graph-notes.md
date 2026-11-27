# Story graph notes

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "Node folders", "The view" sidebar, "Thumbnails"), approved by the owner on 2026-11-27. Split out of [Story graph node folders and panels](story-graph-node-folders.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the notes part of Tasks 2 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- The notes panel shows each note file as text and has an input; a typed note is saved as a timestamped file in the node's `notes` folder.
- Typing in the note input never triggers graph keyboard shortcuts.

## Named tests

- (planned) `tests/browser_story_graph_smoke.js` `select a shot, assert five panel headings; add a note and assert a file appears in the node's `notes/``
- (planned) `tests/browser_story_graph_smoke.js` `typing a space and arrows into the note input inserts text and does not move the graph` (assessment)

## Open contract questions

- None beyond those in the design.
