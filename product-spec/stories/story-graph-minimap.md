# Story graph: minimap

> Status: specced
> Deps: [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

The owner asked for it on 2026-11-28: "also. needs a minimap". The placement and behaviour below are designer calls proposed the same day; the owner's "a" answered the companion edge-add question and is read as confirming both stories.

## Acceptance

- **Overview.** A small map in a corner of the canvas shows every card of the level being viewed, as plain shapes, plus a rectangle marking the part on screen.
- **Navigation.** Clicking in the map centres the view there; dragging the rectangle pans the view with it. Neither changes the level or the selection.
- **Stays current.** The map updates on pan, zoom, level change and graph change.
- **Never in the way.** It does not overlap the sidebar, the unplaced tray or the question panel at any window size the view supports (designer call: bottom corner away from the tray).
- **Ordinary work.** A pan or zoom frame with the map drawn still finishes within the 60 ms budget, and on the synthetic graph the map adds no more than a few milliseconds per frame. Colours come from tokens only.

## Named tests

- (planned) `tests/story_graph_canvas.cjs` `minimap maps a click to the matching world point`
- (planned) `tests/story_graph_canvas.cjs` `minimap viewport rectangle matches the camera`
- (planned) `tests/browser_story_graph_smoke.js` minimap visible, does not overlap the sidebar or tray, click recentres, drag pans, frames within 60 ms

## Open contract questions

- None.
