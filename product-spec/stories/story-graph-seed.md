# Story wiki seed

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "Seeding from the wiki"), approved by the owner on 2026-11-27. Built by Task 4 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

Two children were split out by owner ruling 2026-11-27 ("start with your recs"): [original changed](story-graph-original-changed.md) and [wiki says](story-graph-wiki-says.md).

## Acceptance

- The adapter proposes a first graph from what exists: movements from the outline rows, scenes from the section and scene documents, beats from beat lists, shots from the numbered prompt files.
- Numbered prompt packages seed one shot per numbered section, titled from the heading, with every prompt in that section (storyboard and graphic-novel page alike) in the shot's `images` folder (owner ruling 2026-11-27 ("start with your recs")).
- Beats come from list items, table rows and `###` subheadings under a beats heading (owner ruling 2026-11-27 ("start with your recs")).
- Lettered prompt files (`00a`, `08a`) are distinct shots in sequence, not angles or alternates, and seed as sibling shots in filename order.
- Alternates are seeded only where a file states alternatives outright.
- The import duplicates existing content into each node's folders. Where a node's text is one section of a longer page, that section is copied out as its own file; a section headed `dialogue` or `script` goes to `script/`.
- Originals are never moved, edited or deleted. Each copy records its origin and the original's hash.
- Content that appears in more than one place is copied once per distinct text, and identical text is not duplicated twice on one node.
- The first pass copies text only (story pages and prompt files); asset folders and images are not copied by the seed.
- The store folder is excluded from the import (designer call).
- A dry run (`story seed --dry-run`) writes nothing and reports the planned tree (owner ruling 2026-11-27 ("start with your recs")).
- The seed is a one-time proposal. A later import only adds material it has not seen, into an "unplaced" tray; it never moves, renames, relinks or deletes a node the owner touched.
- Shots with no beat, and material that cannot be attributed to a movement, land under placeholder parents or in the unplaced tray, marked `proposed` (designer call). Seeded-node state is covered by [wiki says](story-graph-wiki-says.md).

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
- (planned) `tests/test_story_graph_seed.py::test_orphan_shot_gets_placeholder_parents`
- (planned) `tests/test_story_graph_seed.py::test_dry_run_writes_nothing` (assessment)
- (planned) `tests/test_story_graph_seed.py::test_beats_from_subheadings` (assessment)
- (planned) `tests/test_story_graph_seed.py::test_numbered_package_seeds_one_shot_per_section` (ruling)

## Open contract questions

- Resolved 2026-11-27: the plan now follows the design. A section headed `dialogue` or `script` in a copied source goes to the node's `script/` folder.
- Resolved 2026-11-27 (owner ruling 2026-11-27 ("start with your recs")): a numbered prompt package seeds one shot per numbered section, and `###` subheadings under a beats heading are beats. Whether a dry run's planned tree is shown to the owner before the real seed is the plan's Task 12 step 3.
