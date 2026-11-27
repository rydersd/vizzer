# Story wiki seed

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "Seeding from the wiki"), approved by the owner on 2026-11-27. Built by Task 4 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- The adapter proposes a first graph from what exists: movements from the outline rows, scenes from the section and scene documents, beats from beat lists, shots from the numbered prompt files.
- Lettered prompt files (`00a`, `08a`) are distinct shots in sequence, not angles or alternates, and seed as sibling shots in filename order.
- Alternates are seeded only where a file states alternatives outright.
- The import duplicates existing content into each node's folders. Where a node's text is one section of a longer page, that section is copied out as its own file.
- Originals are never moved, edited or deleted.
- Each copy records its origin and the original's hash. If the original later changes, the node shows an "original changed" flag with an action to pull the new text into the folder as an extra file; nothing is overwritten.
- Content that appears in more than one place is copied once per distinct text, and identical text is not duplicated twice on one node.
- The first pass copies text only (story pages and prompt files); asset folders and images are not copied by the seed.
- Seeded nodes are `proposed` unless the source states otherwise. The store folder is excluded from the import (designer call).
- The seed is a one-time proposal. A later import only adds material it has not seen, into an "unplaced" tray; it never moves, renames, relinks or deletes a node the owner touched. A differing wiki state shows a "wiki says" flag and does not change the node (designer call).
- Shots with no beat, and material that cannot be attributed to a movement, land under placeholder parents or in the unplaced tray, marked `proposed` (designer call).

## Named tests

- (planned) `tests/test_story_graph_seed.py::test_seed_builds_four_levels_from_fixture`
- (planned) `tests/test_story_graph_seed.py::test_originals_are_byte_identical_after_seed`
- (planned) `tests/test_story_graph_seed.py::test_beat_text_is_copied_out_as_its_own_file`
- (planned) `tests/test_story_graph_seed.py::test_dialogue_section_is_copied_to_script`
- (planned) `tests/test_story_graph_seed.py::test_lettered_prompt_is_a_sibling_shot`
- (planned) `tests/test_story_graph_seed.py::test_stated_alternatives_become_a_group`
- (planned) `tests/test_story_graph_seed.py::test_duplicate_prompt_is_copied_once`
- (planned) `tests/test_story_graph_seed.py::test_images_are_not_seeded`
- (planned) `tests/test_story_graph_seed.py::test_reseed_only_adds_unplaced_and_keeps_owner_edits`
- (planned) `tests/test_story_graph_seed.py::test_store_is_excluded_from_globs`
- (planned) `tests/test_story_graph_seed.py::test_changed_original_is_flagged_and_pull_adds_a_file`
- (planned) `tests/test_story_graph_seed.py::test_orphan_shot_gets_placeholder_parents`

## Open contract questions

- Resolved 2026-11-27: the plan now follows the design. A section headed `dialogue` or `script` in a copied source goes to the node's `script/` folder.
