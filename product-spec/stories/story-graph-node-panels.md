# Story graph node panels

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "Node folders", "The view" sidebar, "Thumbnails"), approved by the owner on 2026-11-27. Split out of [Story graph node folders and panels](story-graph-node-folders.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the folder and panel parts of Tasks 2 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Every node, when created, gets folders named `story`, `script`, `images`, `vo+sounds` and `notes`, created empty, at `<store>/nodes/<id>-<slug>/` (designer call). The layout is flat; the hierarchy lives only in the graph file, so regrouping or reordering never moves files. The slug is the title at creation and is never renamed.
- The folders are the content: whatever is in them shows on the node, with no separate attach step.
- The sidebar shows the selected node's contents in five panels matching the folders, in the order story, script, images, vo+sounds, notes, with the summary above them. With several nodes selected, each node's panels follow in turn.
- Text panels are read-only with an "open file" action; prose is edited in the owner's editor.
- Unexpected files (oversize, binary, awkward names) are listed by name and size without being read past a size cap, and requests cannot escape the node folder.

## Named tests

- (planned) `tests/test_story_graph_store.py::test_add_node_creates_the_five_folders`
- (planned) `tests/test_story_graph_http.py::test_vo_sounds_folder_is_reachable`
- (planned) `tests/test_story_graph_http.py::test_large_text_file_is_listed_not_inlined`
- (planned) `tests/story_graph_sidebar.cjs` `five panels in fixed order even when empty`
- (planned) `tests/story_graph_sidebar.cjs` `too_large item has no text`
- (planned) `tests/browser_story_graph_smoke.js` `select a shot, assert five panel headings`

## Open contract questions

- None beyond those in the design.
