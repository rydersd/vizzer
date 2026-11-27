# Story graph sounds

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "Node folders", "The view" sidebar, "Thumbnails"), approved by the owner on 2026-11-27. Split out of [Story graph node folders and panels](story-graph-node-folders.md) by owner ruling 2026-11-27 ("start with your recs"). Built by the vo+sounds part of Tasks 7 and 10 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- The vo+sounds panel is a list with playback (an audio control per playable file).
- A file the panel cannot play is listed by name and size only; the `vo+sounds` folder is reachable despite its `+`.

## Named tests

- (planned) `tests/test_story_graph_http.py::test_vo_sounds_folder_is_reachable`
- (planned) `tests/story_graph_sidebar.cjs` `too_large item has no text`

## Open contract questions

- None beyond those in the design. The plan has no test that plays audio in a browser; playback is on the owner's acceptance check.
