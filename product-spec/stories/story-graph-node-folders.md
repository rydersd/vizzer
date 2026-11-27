# Story graph node folders and panels

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "Node folders", "The view" sidebar, "Thumbnails"), approved by the owner on 2026-11-27. Built by Tasks 6 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Every node, when created, gets folders named `story`, `script`, `images`, `vo+sounds` and `notes`, created empty, at `<store>/nodes/<id>-<slug>/` (designer call). The layout is flat; the hierarchy lives only in the graph file, so regrouping or reordering never moves files. The slug is the title at creation and is never renamed.
- The folders are the content: whatever is in them shows on the node, with no separate attach step.
- The sidebar shows the selected node's contents in five panels matching the folders, in the order story, script, images, vo+sounds, notes, with the summary above them. With several nodes selected, each node's panels follow in turn.
- Text panels are read-only with an "open file" action; prose is edited in the owner's editor.
- The images panel shows thumbnails, lists prompts (copyable), and has select and unselect. An image dropped into `images` appears as a candidate on the next refresh.
- The vo+sounds panel is a list with playback.
- The notes panel accepts a typed note, saved as a file in `notes`.
- Midjourney renders arrive over time through each node's `images` folder; a URL may be recorded beside a prompt but is never fetched.
- Cached thumbnails live in Vizzer's generated directory, out of the graph file; where none can be made a labelled placeholder is shown, never the full file (designer call).
- Unexpected files (oversize, binary, awkward names) are listed without being read past a size cap, and uploads cannot escape the node folder.

## Named tests

- (planned) `tests/test_story_graph_store.py::test_add_node_creates_the_five_folders`
- (planned) `tests/test_story_graph_thumbs.py::test_non_image_returns_none`
- (planned) `tests/test_story_graph_thumbs.py::test_oversize_returns_none`
- (planned) `tests/test_story_graph_thumbs.py::test_cache_hit_does_not_invoke_tool`
- (planned) `tests/test_story_graph_thumbs.py::test_missing_sips_returns_none`
- (planned) `tests/test_story_graph_thumbs.py::test_thumbnail_is_made_when_sips_exists`
- (planned) `tests/test_story_graph_http.py::test_vo_sounds_folder_is_reachable`
- (planned) `tests/test_story_graph_http.py::test_upload_of_non_image_is_refused_and_writes_nothing`
- (planned) `tests/test_story_graph_http.py::test_upload_name_collision_gets_suffix`
- (planned) `tests/test_story_graph_http.py::test_large_text_file_is_listed_not_inlined`
- (planned) `tests/story_graph_sidebar.cjs` `five panels in fixed order even when empty`
- (planned) `tests/story_graph_sidebar.cjs` `selected image item has double size`
- (planned) `tests/story_graph_sidebar.cjs` `too_large item has no text`
- (planned) `tests/story_graph_sidebar.cjs` `prompt text in images is listed as a prompt, not an image`
- (planned) `tests/browser_story_graph_smoke.js` select a shot, assert five panel headings; add a note and assert a file appears in the node's `notes/`

## Open contract questions

- None beyond those in the design.
