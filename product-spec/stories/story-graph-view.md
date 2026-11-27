# Story graph view

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "The view", "Thumbnails", "Installing into Spurious Interrupt"), approved by the owner on 2026-11-27. Built by Task 8 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Four zoom bands map to the four levels, far to near: movements, scenes, beats, shots; zooming further into a shot shows its angles. In each band nodes of that level are cards, their parents draw as labelled frames, and deeper levels collapse to a count.
- The layout is a linear timeline running left to right in the active order (causal or audience), with branching along it. Nodes on the main line share one track; a branch leaves where the story forks and may rejoin (designer call).
- A node with more than one outgoing link in the active order forks into one lane per link. Angles inside a shot use the same rule, joined by `cut` links.
- Position along the timeline is derived from `order` and links; there is no free placement. Switching the order toggle re-lays the timeline from stored data and changes nothing in the file.
- At any zoom band a node draws as a small cluster: its own card with its children as points around it (designer call).
- A card shows the title, the state, the summary, one thumbnail (the selected image, else the newest candidate, marked as a candidate) and counts of prompts, images and alternates.
- Thumbnails draw at one base size per band; a selected image draws at twice the base size and a candidate at the base size. The base size is a single `[story_graph]` setting (designer call).
- Cards never load originals; where no thumbnail can be made the card shows a labelled placeholder (designer call).
- Every interaction (pan, zoom, select, drag, wire, open a node) completes in 60 ms or less, tested against a synthetic graph at least Spurious Interrupt's size. A measured run on the real folder is the owner's acceptance check.
- A damaged graph file shows its error message in place of the canvas.
- A story-only project shows the Story graph and the project library and hides the empty work views (designer call). Moved to [story-only shell](story-graph-story-only-shell.md) by owner ruling 2026-11-27 ("start with your recs").
- Audience order may intercut scenes: beats are sequenced by audience links across parents, and a scene frame splits into one labelled segment per contiguous run of its descendants; with no cross-parent links every frame is one segment (owner ruling 2026-11-27 ("start with your recs")).

## Named tests

- (planned) `tests/story_graph_layout.cjs` `siblings follow causal links before order`
- (planned) `tests/story_graph_layout.cjs` `order toggle changes sequence without mutating graph`
- (planned) `tests/story_graph_layout.cjs` `frames span their descendants`
- (planned) `tests/story_graph_layout.cjs` `audience link across scenes splits the scene frame into segments` (ruling)
- (planned) `tests/story_graph_layout.cjs` `causal order without cross-parent links keeps every frame in one segment` (ruling)
- (planned) `tests/story_graph_layout.cjs` `cyclic links and cyclic parents terminate`
- (planned) `tests/story_graph_layout.cjs` `hitTest returns the card under a point and null in gaps`
- (planned) `tests/story_graph_layout.cjs` `synthetic graph lays out and hit-tests within 60 ms`
- (planned) `tests/test_render_story_graph.py::test_render_disabled_returns_nothing`
- (planned) `tests/test_render_story_graph.py::test_render_inlines_assets_and_escapes_json`
- (planned) `tests/browser_story_graph_smoke.js` canvas non-blank, four wheel steps reach the shot band, corrupt `graph.json` shows the error text
- (planned) `tests/browser_story_graph_smoke.js` `only `/api/story-graph/thumb` image requests are made, and on the synthetic graph a pan, a zoom step and a click-select each finish their frame in 60 ms or less` (assessment)

## Notes

- Split by owner ruling 2026-11-27 ("start with your recs"): the story-only project shell moved to [story-graph-story-only-shell](story-graph-story-only-shell.md).

## Open contract questions

- Resolved 2026-11-27: the plan now follows the design. Thumbnails are cached once at 256 px on the long edge and drawn at `thumb_px` CSS pixels (default 96), or twice that when selected.
