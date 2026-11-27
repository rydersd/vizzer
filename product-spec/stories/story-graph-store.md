# Story graph store

> Status: specced
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (sections "Story mode", "Where it lives", "The graph file"), approved by the owner on 2026-11-27. Built by Tasks 1, 2, 3 and 7 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md). The file contract is [docs/story-graph-contract.md](../../docs/story-graph-contract.md).

## Acceptance

- A project opts in with a `[story_graph]` section in `vizzer/vizzer.toml` naming a store folder (designer call). Story nodes are a separate data set from the work graph and never appear in the roadmap, dashboard, completion sheet or constellation.
- The store folder holds `graph.json`, `summaries.json`, a bounded change history and every node folder. Outside the store Vizzer never writes; inside it Vizzer owns the layout (designer call).
- `graph.json` is one authored JSON file carrying `"schema": 1`. It is the contract illmater will later read (designer call).
- Nodes carry `id`, `level`, `parent`, `order`, `title`, `state`, `folder`, `origins`, `selected` and `lanes` (one lane per order kind). Levels are strict: movement, scene, beat, shot, angle. A node sits in exactly one place in the hierarchy.
- `state` is one of `owner-established`, `proposed`, `historical`, `open`, and is never raised by the graph itself.
- Links join two nodes and have a kind: `causal`, `audience`, `cut` or `related`. The two story orders are two link kinds over one hierarchy.
- Agents may change structure through a CLI command that applies a validated change set (add, move, relink, group, attach, note) (designer call).
- Four things are owner-only and can be set only from the browser: raising a node's `state`, marking an image `selected`, marking an alternate `chosen`, and pinning a summary (designer call).
- A short bounded history beside the graph gives undo without Git (designer call).
- A damaged `graph.json` fails with a clear message and is never overwritten; two writers on the same revision get a conflict and no write is lost.
- Served writes follow the existing rules: loopback only, paths confined to the project, no symlink targets, atomic replace.
- `check` reports any hand-made change to the layout (a renamed, moved or missing node folder, or a folder Vizzer did not create), recreates missing empty folders, and flags everything else without deleting it (designer call).
- Unknown top-level, per-node, per-link and per-group fields survive every load and save (owner ruling 2026-11-27 ("start with your recs"); contract rule from the plan).
- A cross-process lock (`<store>/.lock`) is held for the whole read-check-write, so two processes cannot both pass the revision check (owner ruling 2026-11-27 ("start with your recs"); assessment).
- Undo is multi-step: each call steps back one more revision through the bounded history, and a new change clears the undo pointer (designer call 2026-11-27; the owner did not object).
- Grouping alternates moves links between a member and a non-member onto the group; ungrouping or a group dissolving to one member moves its links to the chosen member, else the first, and the graph stays valid (owner ruling 2026-11-27 ("start with your recs")).

## Named tests

- (planned) `tests/test_story_graph_model.py::test_round_trip_preserves_unknown_fields`
- (planned) `tests/test_story_graph_model.py::test_parent_must_be_exactly_one_level_above`
- (planned) `tests/test_story_graph_model.py::test_node_cannot_be_its_own_ancestor`
- (planned) `tests/test_story_graph_model.py::test_causal_cycle_is_reported`
- (planned) `tests/test_story_graph_model.py::test_related_cycle_is_allowed`
- (planned) `tests/test_story_graph_model.py::test_new_id_never_reuses`
- (planned) `tests/test_story_graph_model.py::test_from_dict_rejects_wrong_schema`
- (planned) `tests/test_story_graph_store.py::test_store_name_with_spaces_and_awkward_titles`
- (planned) `tests/test_story_graph_store.py::test_rename_keeps_folder`
- (planned) `tests/test_story_graph_store.py::test_stale_revision_conflicts_and_writes_nothing`
- (planned) `tests/test_story_graph_store.py::test_agent_cannot_set_state_select_or_choose`
- (planned) `tests/test_story_graph_store.py::test_owner_can_set_state`
- (planned) `tests/test_story_graph_store.py::test_invalid_result_is_refused`
- (planned) `tests/test_story_graph_store.py::test_delete_moves_folder_and_unplaces_children`
- (planned) `tests/test_story_graph_store.py::test_undo_restores_deleted_node_and_folder`
- (planned) `tests/test_story_graph_store.py::test_corrupt_graph_json_raises_and_is_not_overwritten`
- (planned) `tests/test_story_graph_store.py::test_store_outside_root_or_symlinked_is_refused`
- (planned) `tests/test_story_graph_store.py::test_layout_report_recreates_missing_and_flags_foreign`
- (planned) `tests/test_story_graph_store.py::test_snapshots_are_capped_at_100`
- (planned) `tests/test_story_graph_cli.py::test_story_apply_adds_node`
- (planned) `tests/test_story_graph_cli.py::test_story_apply_refuses_owner_only_op`
- (planned) `tests/test_story_graph_cli.py::test_story_apply_conflict_exit_3`
- (planned) `tests/test_story_graph_cli.py::test_story_commands_need_configuration`
- (planned) `tests/test_story_graph_cli.py::test_check_reports_foreign_folder`
- (planned) `tests/test_story_graph_http.py::test_get_graph_disabled_is_404`
- (planned) `tests/test_story_graph_http.py::test_owner_apply_sets_state`
- (planned) `tests/test_story_graph_http.py::test_apply_conflict_is_409`
- (planned) `tests/test_story_graph_http.py::test_post_without_csrf_is_refused`
- (planned) `tests/test_story_graph_http.py::test_file_name_traversal_is_refused`
- (planned) `tests/test_story_graph_http.py::test_corrupt_graph_returns_500_with_message`
- (planned) `tests/test_story_graph_model.py::test_unknown_fields_on_links_and_groups_survive` (assessment)
- (planned) `tests/test_story_graph_store.py::test_two_processes_cannot_lose_a_write` (assessment)
- (planned) `tests/test_story_graph_store.py::test_undo_twice_steps_back_two_revisions` (assessment)
- (planned) `tests/test_story_graph_store.py::test_undo_of_add_moves_folder_to_removed` (assessment)
- (planned) `tests/test_story_graph_store.py::test_grouping_moves_member_links_to_group` (assessment)
- (planned) `tests/test_story_graph_store.py::test_dissolving_group_repoints_links_to_survivor` (assessment)

## Open contract questions

- The Spurious Interrupt folder is not under Git, so the only history of graph edits is Vizzer's own journal. Design default: rely on the journal and do not initialise Git there (owner question open in the design).
