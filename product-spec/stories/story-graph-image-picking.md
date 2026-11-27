# Story graph image picking

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "Node folders", "The view" sidebar, "Thumbnails"), approved by the owner on 2026-11-27. Split out of [Story graph node folders and panels](story-graph-node-folders.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the image parts of Tasks 6, 7 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- The images panel shows thumbnails at the base size and lists prompts (copyable); a prompt text file in `images` is listed as a prompt, not an image.
- Select and unselect mark an image as selected (owner-only); a selected image draws at twice the base size and persists.
- An image dropped into the node's `images` folder in Finder appears as a candidate on the next refresh.
- An image dropped on the panel or on a card uploads into `images`; a non-image upload is refused and writes nothing; a name collision gets a numeric suffix.
- Cached thumbnails live in Vizzer's generated directory, out of the graph file; an uncached thumbnail is queued and the page shows a placeholder, never the full file (designer call). Midjourney renders arrive over time through `images`; a URL may be recorded beside a prompt but is never fetched.

## Named tests

- (planned) `tests/test_story_graph_thumbs.py::test_non_image_returns_none`
- (planned) `tests/test_story_graph_thumbs.py::test_oversize_returns_none`
- (planned) `tests/test_story_graph_thumbs.py::test_cache_hit_does_not_invoke_tool`
- (planned) `tests/test_story_graph_thumbs.py::test_missing_sips_returns_none`
- (planned) `tests/test_story_graph_thumbs.py::test_thumbnail_is_made_when_sips_exists`
- (planned) `tests/test_story_graph_http.py::test_upload_of_non_image_is_refused_and_writes_nothing`
- (planned) `tests/test_story_graph_http.py::test_upload_name_collision_gets_suffix`
- (planned) `tests/test_story_graph_http.py::test_uncached_thumb_returns_202_and_queues` (assessment)
- (planned) `tests/test_story_graph_http.py::test_owner_select_image_persists` (assessment)
- (planned) `tests/story_graph_sidebar.cjs` `selected image item has double size`
- (planned) `tests/story_graph_sidebar.cjs` `prompt text in images is listed as a prompt, not an image`

## Open contract questions

- None beyond those in the design.
