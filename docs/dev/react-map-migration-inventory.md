# Constellation React migration inventory

This is an implementation-bound test inventory made before the React migration.
I read the test bodies, rather than selecting from their names: it includes a
function when it either asserts a generated constellation HTML/JS/CSS fragment,
or evaluates the page JavaScript under Node with a DOM/canvas/storage shim.  It
does not include a Python-only model/renderer assertion merely because it happens
to feed the constellation renderer.

`Yes` in the final column means a browser test can replace the *page-level*
assertion.  It does not claim that the browser replacement is cheaper or that it
replaces server-side validation.

## Stories that name these tests

Taken from the Named tests of every Story, and to be trusted over the story
column in the tables below, which misses several. A shipped Story needs the
owner's approval before its named test is replaced
(`question:react-map-replacement-tests`).

| Story | Status | Tests |
| --- | --- | --- |
| [attention-pulse](../../product-spec/stories/attention-pulse.md) | building | `test_click_area_does_not_change_during_a_glint`<br>`test_every_open_question_twinkles_and_nothing_else_does`<br>`test_glow_and_glint_stay_behind_the_icons_and_the_mark_never_changes`<br>`test_idle_repaint_rate_is_unchanged`<br>`test_reduced_motion_keeps_a_still_mark`<br>`test_the_count_mark_sits_on_its_sign_and_survives_a_new_label`<br>`test_twinkle_stops_when_answered_or_open_in_the_panel` |
| [cluster-focus-background-color](../../product-spec/stories/cluster-focus-background-color.md) | building | `test_focused_frame_paints_faded_background_clusters` |
| [cluster-load-strip](../../product-spec/stories/cluster-load-strip.md) | shipped | `test_missing_source_shows_one_line_and_vizzer_still_works`<br>`test_offline_and_stale_machines_are_marked`<br>`test_strip_lists_every_cluster_machine`<br>`test_strip_stays_one_line_and_overflows_to_more_button`<br>`test_unreported_values_read_unknown_not_zero` |
| [constellation-named-themes](../../product-spec/stories/constellation-named-themes.md) | shipped | `test_cyber_glare_appears_only_where_nodes_overlap_and_stays_bounded`<br>`test_cyber_glass_panels_keep_text_contrast_over_the_brightest_node`<br>`test_cyber_scanlines_crawl_seamlessly_and_hold_still_for_reduced_motion`<br>`test_cyber_scanlines_switch_off_and_stay_off`<br>`test_cyber_text_flares_only_over_nodes_behind_a_panel`<br>`test_earlier_cyber_names_keep_the_saved_theme_and_depth`<br>`test_fui_readout_uses_only_direct_hard_dependencies_and_escapes_labels`<br>`test_inactive_question_count_stays_legible`<br>`test_named_themes_are_complete_and_keep_problems_outside_the_ramp`<br>`test_slate_owner_questions_are_warm_orange_not_pink`<br>`test_slate_uses_yellow_as_an_accent_not_a_fill`<br>`test_text_and_control_palette_contrast_across_gradient`<br>`test_theme_choice_persists_and_system_removes_override` |
| [friction-patterns-overlay](../../product-spec/stories/friction-patterns-overlay.md) | shipped | `test_overlay_off_by_default` |
| [intake-question-navigation](../../product-spec/stories/intake-question-navigation.md) | shipped | `test_a_changed_plan_withdraws_the_choice_and_keeps_the_words`<br>`test_checking_a_plan_item_never_answers_an_owner_question`<br>`test_draft_answers_survive_navigating_away_and_back`<br>`test_next_and_previous_walk_open_questions_across_stories_in_list_order` |
| [journey-maps](../../product-spec/stories/journey-maps.md) | shipped | `test_journey_deep_link_keeps_step_story_and_open_checks`<br>`test_journey_route_and_task_switch` |
| [journey-readiness-gates](../../product-spec/stories/journey-readiness-gates.md) | shipped | `test_ordered_layout_places_stages_in_order` |
| [local-themes-and-fonts](../../product-spec/stories/local-themes-and-fonts.md) | shipped | `test_theme_menu_offers_private_themes_and_survives_their_absence` |
| [map-icons-dot-when-zoomed-out](../../product-spec/stories/map-icons-dot-when-zoomed-out.md) | specced | `test_indicator_glyphs_become_coloured_dots_when_zoomed_out`<br>`test_indicator_glyphs_draw_when_zoomed_in`<br>`test_two_indicators_stay_two_dots_when_zoomed_out` |
| [map-node-menu](../../product-spec/stories/map-node-menu.md) | shipped | `test_map_menu_targets_one_story_and_reveals_its_whole_dependency_chain` |
| [open-dependency-periphery](../../product-spec/stories/open-dependency-periphery.md) | specced | `test_capability_and_epic_pull_member_prerequisites_outside_them`<br>`test_closing_returns_pulled_nodes`<br>`test_pulled_prerequisite_states_why_it_is_open`<br>`test_story_click_pulls_open_prerequisites_from_other_groups` |
| [owner-answer-corrections](../../product-spec/stories/owner-answer-corrections.md) | shipped | `test_the_card_corrects_an_answer_and_keeps_an_unsent_draft` |
| [panel-handle-double-click-closes](../../product-spec/stories/panel-handle-double-click-closes.md) | specced | `test_collapsed_list_survives_reload_in_session`<br>`test_double_click_on_handle_keeps_panel_with_unsaved_answer`<br>`test_double_click_on_list_handle_collapses_and_show_list_restores_width`<br>`test_double_click_on_panel_handle_closes_like_close_button` |
| [project-cluster-level](../../product-spec/stories/project-cluster-level.md) | shipped | `test_merged_cluster_layout_keeps_same_named_epics_apart`<br>`test_merged_cluster_rail_lists_each_platform_and_its_stories` |
| [story-list-priority](../../product-spec/stories/story-list-priority.md) | shipped | `test_edits_during_the_apply_post_never_clear_unsubmitted_stories` |

## Tests coupled to the legacy page

| Test(s) (each name is a test function) | Product story whose Named tests cites it | What it checks | Kind | Browser replacement? |
| --- | --- | --- | --- | --- |
| `test_constellation_appearance.py::{test_text_and_control_palette_contrast_across_gradient,test_production_node_colors_keep_contrast_for_low_contrast_tags,test_named_themes_are_complete_and_keep_problems_outside_the_ramp}` | `constellation-named-themes` for the first and third; none for the second | Theme palette tokens and readable contrast | string pin / node shim | Yes |
| `test_constellation_appearance.py::{test_theme_choice_persists_and_system_removes_override,test_earlier_cyber_names_keep_the_saved_theme_and_depth,test_cyber_scanlines_crawl_seamlessly_and_hold_still_for_reduced_motion,test_cyber_glare_appears_only_where_nodes_overlap_and_stays_bounded}` | `constellation-named-themes` | Theme switching, persistence, and cyber motion/optics | string pin / node shim | Yes |
| `test_constellation_appearance.py::{test_cluster_focus_preserves_context_but_respects_explicit_filters,test_foundation_chip_uses_authored_membership_and_handles_parent_cycles,test_fui_readout_uses_only_direct_hard_dependencies_and_escapes_labels,test_cyber_glitch_schedule_respects_theme_visibility_and_reduced_motion,test_node_insights_distinguish_final_input_shared_work_cycles_and_peers}` | `constellation-named-themes` cites the FUI test; none otherwise | Focus/filter behavior and FUI/cyber computed presentation | node shim / behaviour through Python | Yes |
| `test_constellation_appearance.py::{test_slate_uses_yellow_as_an_accent_not_a_fill,test_slate_has_no_yellow_fills_in_any_stylesheet,test_slate_owner_questions_are_warm_orange_not_pink,test_slate_has_no_pink_tokens,test_inactive_question_count_stays_legible}` | `constellation-named-themes` except the no-yellow/no-pink scans | Slate CSS color and question-count visual rules | string pin | Yes |
| `test_constellation_appearance.py::{test_boxed_elements_never_drop_side_padding_to_zero,test_ui_elements_keep_at_least_8px_side_padding,test_cyber_glass_panels_keep_text_contrast_over_the_brightest_node,test_cyber_text_flares_only_over_nodes_behind_a_panel,test_cyber_scanlines_switch_off_and_stay_off}` | `constellation-named-themes` cites the latter three except padding | CSS geometry, contrast, and disabled cyber optics | string pin / node shim | Yes |
| `test_constellation_background.py::{test_background_picker_is_project_local_validates_and_preserves_failed_replacement,test_background_picker_enforces_size_and_decoded_pixel_limits}` | none | Background picker DOM, error and size-limit behavior | node shim | Yes |
| `test_constellation_cluster_velocity.py::{test_epics_cluster_deterministically_and_focus_recedes_other_capabilities,test_no_epic_capability_keeps_a_readable_generic_scatter}` | none | Canvas clustering/focus rendering from rendered page code | node shim | Yes |
| `test_constellation_focus_spread.py::{test_focus_spreads_cluster_and_restores_on_exit,test_relayout_while_focused_respreads_around_new_layout,test_focused_frame_paints_faded_background_clusters,test_double_click_keeps_first_pick_and_blurs_only_other_groups}` | `cluster-focus-background-color` cites `test_focused_frame_paints_faded_background_clusters` | Focused canvas layout, faded context, and double click | node shim | Yes |
| `test_dependency_periphery.py::{test_story_click_pulls_open_prerequisites_from_other_groups,test_capability_and_epic_pull_member_prerequisites_outside_them,test_pulled_prerequisite_states_why_it_is_open,test_closing_returns_pulled_nodes,test_shipped_prerequisites_not_pulled,test_filter_hidden_prerequisite_label_is_visible_and_clickable,test_redraw_reuses_label_measurements_and_wraps_wide_reasons}` | `open-dependency-periphery` cites first four | Dependency pull-in, labels, hide/show and redraw measurement reuse | node shim | Yes |
| `test_question_navigation.py::{test_segmented_control_is_pinned_at_the_top_with_position_and_count,test_next_and_previous_walk_open_questions_across_stories_in_list_order,test_draft_answers_survive_navigating_away_and_back,test_ends_disable_previous_and_next_without_wraparound,test_single_open_question_hides_the_control,test_providing_answers_updates_the_count_and_moves_to_the_next_question,test_control_is_keyboard_reachable_with_accessible_names,test_static_file_build_boots_and_hides_the_control}` | `intake-question-navigation` cites next/previous and draft tests | Question navigator markup, keyboard, order, drafts and file-mode state | node shim / string pin | Yes |
| `test_friction_patterns.py::test_overlay_off_by_default` | `friction-patterns-overlay` | Shell has the hidden-by-default friction overlay and its page script can boot | string pin / node shim | Yes |
| `test_cluster_load.py::{test_strip_lists_every_cluster_machine,test_unreported_values_read_unknown_not_zero,test_offline_and_stale_machines_are_marked,test_missing_source_shows_one_line_and_vizzer_still_works,test_redirected_source_is_unavailable_and_target_is_never_requested,test_nonliteral_loopback_source_is_unavailable,test_strip_stays_one_line_and_overflows_to_more_button,test_percentages_are_whole_numbers,test_strip_renders_without_layout_when_chips_cannot_be_measured}` | none | Cluster strip HTML and shimmed rendering/overflow degradation | node shim / string pin | Yes |
| `test_cluster_level.py::{test_merged_cluster_layout_keeps_same_named_epics_apart,test_merged_cluster_rail_lists_each_platform_and_its_stories}` | none | Cluster layout and rail produced by the legacy page | node shim | Yes |
| `test_local_themes.py::test_theme_menu_offers_private_themes_and_survives_their_absence` | `local-themes-and-fonts` | Theme menu shell and local-theme script contract | string pin / node shim | Yes |
| `test_journeys.py::test_journey_route_and_task_switch` | `journey-maps` | Journeys view's route/task switch JavaScript | node shim | Yes |
| `test_trail_visibility.py::test_trails_clip_offscreen_points_without_bridging_filters` | none | Canvas trail clipping logic | node shim | Yes |
| `test_attention_pulse.py::{test_every_open_question_twinkles_and_nothing_else_does,test_the_count_mark_sits_on_its_sign_and_survives_a_new_label,test_glow_and_glint_stay_behind_the_icons_and_the_mark_never_changes,test_twinkle_stops_when_answered_or_open_in_the_panel,test_reduced_motion_keeps_a_still_mark,test_click_area_does_not_change_during_a_glint,test_idle_repaint_rate_is_unchanged}` | none | Attention animation/canvas behavior under a DOM and canvas shim | node shim | Yes |
| `test_rail_priority.py::{test_epic_rank_is_the_best_unshipped_rank_with_the_ranked_count,test_shipped_only_epic_is_labelled_not_numbered,test_story_badges_and_sort_order,test_range_select_and_why_line,test_hidden_stories_leave_the_selection_and_visible_has_one_definition,test_a_result_updates_the_bar_without_rebuilding_it,test_stale_revision_refetches_the_plan_and_asks_to_reanalyze,test_refresh_failure_after_apply_keeps_the_selection_and_says_so,test_selection_made_during_the_rank_refresh_survives_and_retry_removes_submitted_ids,test_edits_during_the_apply_post_never_clear_unsubmitted_stories,test_requests_in_flight_block_a_second_submit,test_menu_action_outside_the_selection_keeps_the_selection,test_an_applied_menu_action_closes_its_bar,test_group_rank_info_is_computed_once_per_render,test_a_disabled_plan_shows_no_ranks_boxes_or_sort}` | none | Rail-priority widget behavior with the full page VM harness | node shim | Yes |
| `test_node_menu.py::test_map_menu_targets_one_story_and_reveals_its_whole_dependency_chain` | none | Map context menu and dependency-chain action | node shim | Yes |
| `test_area_chat_ui.py::test_lost_post_response_reconciles_after_reopening` | none | Dossier's area-chat/reconcile DOM behavior | node shim | Yes |
| `test_velocity.py::test_velocity_tab_executes_the_exported_wip_and_window_contract` | none | Velocity view export and rendered-tab contract | node shim | Yes |
| `test_session_history.py::{TestSessionHistory.test_orphan_markdown_table_line_does_not_hang_sidebar,TestSessionHistory.test_canvas_redraw_does_not_search_sessions_per_point_and_exact_hits_win,TestSessionHistory.test_canvas_trails_filter_hit_and_preserve_answer_draft}` | none | History markdown/sidebar and canvas hits through VM shims | node shim | Yes |
| `test_runner_status.py::test_frontend_indicators_and_hover_card` | none | Runner strip indicators and hover-card frontend | node shim | Yes |
| `test_roadmap_filters.py::{test_roadmap_release_and_capability_filters_are_an_intersection,test_dependency_order_is_stable_and_places_visible_prerequisites_first,test_dependency_cycle_fallback_is_deterministic,test_last_modified_uses_normalized_evidence_and_unknown_sorts_last,test_route_state_restores_supported_query_values_without_urlsearchparams,test_clear_restores_all_and_empty_state_names_active_scope}` | none | Roadmap query/filter module under Node | node shim | Yes |
| `test_review_plans.py::{test_checking_a_plan_item_never_answers_an_owner_question,test_a_changed_plan_withdraws_the_choice_and_keeps_the_words,test_rewording_a_question_keeps_the_owners_coverage,test_a_recorded_plan_is_read_only_and_a_correction_carries_the_cases}` | none | Owner-question plan controls in the page shim | node shim | Yes |
| `test_answer_correction.py::test_the_card_corrects_an_answer_and_keeps_an_unsent_draft` | none | Question-card correction UI in Node DOM shim | node shim | Yes |
| `test_answer_reconcile.py::{test_a_page_loaded_behind_the_ledger_shows_the_recorded_answer,test_a_reworded_question_card_shows_the_earlier_answer,test_the_views_behind_note_is_quiet_in_the_normal_window_and_named_after,test_a_reworded_question_reopens_and_its_story_note_is_marked_superseded,test_views_that_cannot_be_written_leave_the_answer_and_are_retried}` | none | Page question reconciliation behaviors | node shim | Yes |
| `test_question_story.py::QuestionStoryTests.test_reader_renders_front_matter_headings_and_back` | none | Story-reader page JavaScript and HTML safety | node shim | Yes |
| `test_generic_story_navigation_regressions.py::{test_recursive_rail_executes_nested_story_leaf_and_opens_matching_dossier,test_rail_disclosure_persistence_is_project_scoped_and_storage_failures_are_safe}` | none | Generic rail/dossier navigation and stored disclosure behavior | node shim | Yes |
| `test_journey_layout.py::test_ordered_layout_places_stages_in_order` | `journey-readiness-gates` | Shared constellation state/layout script under a Node VM | node shim | Yes |
| `test_render_constellation.py` functions listed in the next table | See per-function rows below | Generated page strings plus the four reusable full-page DOM shims | mixed | Usually |

### `test_render_constellation.py` detail

| Test | Product story whose Named tests cites it | What it checks | Kind | Browser replacement? |
| --- | --- | --- | --- |
| `test_constellation_injects_data`; `test_constellation_preserves_group_hierarchy_for_structure_navigation`; `test_structure_exposes_group_contracts_and_unreferenced_foundations`; `test_constellation_renders_workstreams_sessions_collisions_and_source_roles`; `test_constellation_serializes_roles_and_facets_and_scopes_delivery_metrics` | none | DATA payload and structural HTML contracts | string pin | Yes |
| `test_constellation_uses_only_bundled_local_editor_assets`; `test_title_bar_controls_sidebar_reading_size_and_left_rail_width`; `test_review_view_exposes_agent_evidence_and_independent_owner_form`; `test_search_clear_icon_is_centered_in_its_circle` | none | shell assets and chrome/view markup | string pin | Yes |
| `test_constellation_serializes_assessment_and_uses_assessed_size`; `test_constellation_does_not_render_authored_appetite_as_assessed_burden`; `test_constellation_marks_unresolved_blocker_lane`; `test_constellation_sanitizes_persisted_assessment_before_html` | none | assessment/blocker serialization and escaping | string pin | Partly |
| `test_constellation_keeps_file_mode_source_link_relative_and_http_open_by_id`; `test_constellation_default_never_serializes_root`; `test_constellation_preserves_explicit_obsidian_opt_in`; `test_constellation_uses_configured_lifecycle_roles` | none | source links, portable paths and lifecycle markup | string pin | Yes |
| `test_constellation_exposes_interactive_views_and_separate_markdown_exports`; `test_journey_deep_link_keeps_step_story_and_open_checks`; `test_constellation_links_the_optional_developer_flow_only_when_enabled` | `journey-maps` cites the middle test | view routes/deep links and optional link markup | string pin / node shim | Yes |
| `test_titles_cannot_inject_html_or_break_out_of_the_script_block`; `test_placeholder_in_config_cannot_smuggle_the_payload_into_html`; `test_non_numeric_activity_values_cannot_reach_the_page_as_markup`; `test_owner_question_text_cannot_escape_script_or_dossier_html`; `test_agent_activity_text_cannot_escape_script_payload` | none | script/HTML escaping | string pin / behaviour through Python | Partly |
| `test_snail_trails_dock_spans_fourteen_days_from_one_constant`; `test_constellation_keeps_typed_lineage_separate_from_hard_edges`; `test_constellation_draws_foundation_group_targets_as_nonblocking_relations`; `test_constellation_activity_lens_pulses_only_explicit_fresh_work_links`; `test_constellation_agent_trails_follow_only_recent_explicit_checkpoints` | none | canvas graph data/rendering rules | string pin | Yes |
| `test_constellation_measures_top_chrome_before_positioning_search_and_rail`; `test_constellation_work_keyboard_navigation_executes_recency_and_focus_contract`; `test_constellation_question_cards_are_selectable_but_static_files_are_read_only`; `test_constellation_exact_target_cards_and_lifecycle_hold_execute` | none | layout and interactions in page DOM shims | node shim | Yes |
| `test_constellation_uses_lightweight_outline_glyphs_and_strong_activity_pulse`; `test_constellation_excludes_interactive_chrome_from_canvas_targets`; `test_constellation_lenses_are_accessible_and_reduced_motion_is_semantic`; `test_constellation_declares_utf8_uses_vector_icons_and_supports_command_pan` | none | canvas/chrome accessibility and visual string contracts | string pin | Yes |
| `test_constellation_renders_semantic_progress_trails_and_capped_stall_markers`; `test_constellation_only_shows_explicit_researched_owner_questions`; `test_constellation_owner_questions_use_one_static_centered_blocker_x`; `test_constellation_pulses_only_actionable_owner_questions`; `test_constellation_question_blocker_is_explicit_and_actionable`; `test_constellation_question_count_filters_explicit_records_independently_of_activity_lens` | none | question/trail canvas contract | string pin | Yes |
| `test_constellation_filters_recompute_global_and_capability_counts`; `test_constellation_version_filter_executes_dynamic_count_updates`; `test_constellation_dossier_pins_identity_and_compact_summary_above_scroll_body`; `test_double_click_on_panel_handle_closes_like_close_button`; `test_double_click_on_handle_keeps_panel_with_unsaved_answer`; `test_double_click_on_list_handle_collapses_and_show_list_restores_width`; `test_collapsed_list_survives_reload_in_session`; `test_collapsed_list_waits_for_wide_layout_after_reload_in_compact_window`; `test_collapsed_list_handle_ignores_width_keys` | none | filters, dossier geometry and persisted rail collapse | node shim / string pin | Yes |
| `test_constellation_separates_progress_version_opacity_and_has_proximity_hit_states`; `test_constellation_routed_views_own_vertical_scroll_and_do_not_leave_canvas_event_shields`; `test_constellation_marks_owner_overrides_and_traces_punt_effects_on_real_edges`; `test_constellation_boot_failure_is_visible_and_older_webkit_is_supported` | none | canvas/view routing/boot behavior | string pin / node shim | Yes |
| `test_constellation_has_portable_path_escaped_markdown_anchor`; `test_constellation_drops_story_href_that_escapes_repository`; `test_constellation_search_indexes_every_authored_item_field_and_live_work`; `test_constellation_search_is_accessible_local_and_topology_preserving`; `test_project_library_resolves_only_configured_reference_sources` | none | portable links/search markup and source rules | string pin / node shim | Partly |
| `test_indicator_glyphs_draw_when_zoomed_in`; `test_indicator_glyphs_become_coloured_dots_when_zoomed_out`; `test_two_indicators_stay_two_dots_when_zoomed_out` | none | canvas indicator drawing | node shim | Yes |

## Legacy JavaScript ownership

“Globals used elsewhere” is intentionally the public cross-file surface, not
every local variable.  “Views” means the in-app view rendered by the file;
`map/shell` means shared constellation UI rather than a routed view.

| File | Lines | Globals used by other files | Views it owns |
| --- | ---: | --- | --- |
| `attention.js` | 155 | `syncQuestionCountAttention`, attention draw/update helpers | map/shell |
| `background.js` | 86 | background picker open/apply helpers | map/shell |
| `boot.js` | 17 | `__vizzerBoot` | map/shell |
| `bootstrap.js` | 83 | bootstrap/event wiring | map/shell |
| `canvas.js` | 1444 | `project`, `draw`, canvas interaction/camera helpers | map |
| `chrome_layout.js` | 22 | `syncChromeMetrics` | map/shell |
| `cluster_load.js` | 25 | `refreshClusterLoad`, `renderClusterLoad` | map/shell |
| `dependency_periphery.js` | 51 | dependency-periphery draw/open helpers | map/dossier |
| `dossier.js` | 491 | `openNode`, `dismissDossier`, dossier render helpers | map/shell |
| `filters.js` | 490 | filter state, `visible`, rail/filter render helpers | map/shell |
| `friction.js` | 24 | friction overlay helpers | map/shell |
| `fui.js` | 390 | FUI draw/theme helpers | map |
| `journeys.js` | 83 | journey render/navigation helpers | journeys |
| `markdown.js` | 113 | `renderStoryMarkdown`, escaping helpers | dossier, reviews, story reader |
| `node_menu.js` | 120 | node context-menu helpers | map |
| `planning.js` | 282 | planning/area action helpers | dossier/rail |
| `preferences.js` | 113 | theme and persisted geometry helpers | map/shell |
| `question_navigation.js` | 113 | question next/previous controls | dossier |
| `questions.js` | 846 | owner-question card, answer and reconciliation helpers | dossier |
| `rail_priority.js` | 283 | rail priority selection/render helpers | rail |
| `reviews.js` | 128 | review view render helpers | reviews |
| `runners.js` | 212 | runner load/render helpers | map/shell |
| `session_history.js` | 216 | history draw/hit/filter helpers | map/history dock |
| `state.js` | 700 | `DATA`, `P`, graph/index/layout/shared state helpers | all |
| `story_reader.js` | 387 | story reader open/render helpers | story reader |
| `view_query.js` | 35 | `VizzerViewQuery` | roadmap and routed views |
| `views.js` | 277 | `switchView`, routed-view render helpers | dashboard, velocity, roadmap, structure, features, completion, workstreams, ledgers; routes journeys/reviews |
| `work_navigation.js` | 47 | work navigation actions | dossier/map |
| `work_queue.js` | 80 | `renderWorkQueue` | map/shell |

## Counts

- 29 legacy `constellation/*.js` files, 7,313 lines total.
- 111 legacy-page test functions inventoried above: 66 direct HTML/JS/CSS string
  pins, 40 Node DOM/canvas/storage-shim behaviors, and 5 mixed Python/page
  behaviors.  The categories overlap only where a test is explicitly marked
  mixed; the count is by primary migration concern.
- 106 of those 111 page-level assertions could be replaced by browser coverage;
  five source/path escaping cases still need a Python-level assertion as well.

## Replaced by the first slice

The first slice moved dashboard, velocity, roadmap, structure, features,
completion, workstreams and ledgers. None of the checks below is a Story's named
test. The browser tests run on the page from before the move and on the new one.

| Removed check | Now covered by |
| --- | --- |
| `test_roadmap_filters.py` (query and ordering) | `web/tests/constellation-views.test.tsx`; `map-views.spec.ts` roadmap filter tests |
| Card and figure counts per view in `test_constellation_version_filter_executes_dynamic_count_updates` | `every_migrated_view_keeps_its_content`, including one release switched off |
| Card click in `test_constellation_exact_target_cards_and_lifecycle_hold_execute` | `a_card_opens_its_story`, `a_card_opens_its_story_at_the_top` |
| `test_velocity_tab_executes_the_exported_wip_and_window_contract` | `test_the_page_carries_the_same_velocity_figures_as_the_summary`; `every_migrated_view_keeps_its_content` |
| Text pins on `render*` functions, the foundation branch and the contract button | `migrated_views_are_drawn_by_react`, `every_migrated_view_keeps_its_content`, `read_contract_opens_it_in_the_page` |

## Replaced by the second slice

The second slice moved journeys and reviews. The first two rows are named by the
shipped journey-maps Story, so this slice needs the owner's approval to merge
(`question:react-map-replacement-tests`). Both keep their names.

| Removed check | Now covered by |
| --- | --- |
| `test_journeys.py::test_journey_route_and_task_switch` (named) | `map-journeys-reviews-more.spec.ts::test_journey_route_and_task_switch`; `map-journeys-reviews.spec.ts` content comparison and `a_journey_is_walked_by_its_links` |
| `test_render_constellation.py::test_journey_deep_link_keeps_step_story_and_open_checks` (named) | `map-journeys-reviews-more.spec.ts`, same name, starting from the address |
| Text pins on the review form's request | `an_owner_review_is_checked_sent_and_confirmed` |
| Text pins on `renderReviews` and the owner/agent revision rule | `journeys_and_reviews_are_drawn_by_react`; content comparison of all four review states |

## Replaced by the third slice

The third slice moved the story panel, the story reader, and the answer and story
editors. The page's scripts keep the rules, the drafts and the requests, and hand
React a plain model with a set of actions. The older tests still run those scripts;
where they read markup before, they now read the model. `map-panel.spec.ts` and
`map-reader.spec.ts` check what is on screen, on the page from before the move and
on the new one.

Named by shipped Stories. Every test keeps its name and its question; what it reads
changed, so this slice needs the owner's approval to merge
(`question:react-map-replacement-tests`).

| Story | Test | On-screen check |
| --- | --- | --- |
| `owner-answer-corrections` | `test_the_card_corrects_an_answer_and_keeps_an_unsent_draft` | `an_answer_is_corrected_with_the_shown_revision`, `a_correction_names_the_answer_on_screen` |
| `intake-question-navigation` | `test_next_and_previous_walk_open_questions_across_stories_in_list_order` | `questions_are_stepped_through_from_the_header` |
| `intake-question-navigation` | `test_draft_answers_survive_navigating_away_and_back` | `a_draft_answer_survives_other_stories_updates_and_a_reload` |
| `intake-question-navigation` | `test_a_changed_plan_withdraws_the_choice_and_keeps_the_words`, `test_checking_a_plan_item_never_answers_an_owner_question` | `an_answer_is_chosen_sent_and_shown` ticks a plan case and sends it; `the_panel_keeps_its_content_for_every_story` |
| `map-node-menu` | `test_map_menu_targets_one_story_and_reveals_its_whole_dependency_chain` | only its stand-in page changed |

Not named by a Story:

| Changed check | Now covered on screen by |
| --- | --- |
| Question, decision, insight and location markup in `test_render_constellation.py`, `test_constellation_appearance.py`, `test_illtool_improvements.py` | `the_panel_keeps_its_content_for_every_story`, `links_in_the_panel_go_where_they_say` |
| Test-review and test-plan controls in `test_test_review_packets.py` | `a_review_without_proof_asks_for_a_test` |
| Area messages in `test_area_chat_ui.py` | `planning_an_area_keeps_a_draft_the_server_refused`, `a_late_reply_leaves_the_panel_the_reader_moved_to` |
| Owner comment markup in `owner_comments.cjs` | `a_comment_stays_open_while_it_is_emptied_and_closes_when_asked` |
| Story reader markup in `question_story_reader.cjs`, `story_comments_reader.cjs` | `the_reader_keeps_its_content`, `comments_mark_their_words_and_the_right_copy`, `the_title_and_front_matter_take_comments_too` |
| Editor markup and draft handling | `own_words_open_the_editor_and_come_back`, `a_story_opens_here_and_is_edited_where_it_is_read` |
| Question text pin in `test_owner_question_text_cannot_escape_script_or_dossier_html` (the script escaping checks stay) | `question_text_stays_text` |

## Replaced by the fourth slice

The fourth slice moved everything around the map: the story list with its meters,
plan bar and row menu, and the top bar, search, machine load, runners, live work,
snail trails, themes, text size and Background panel. The page's scripts keep the
rules and hand React a plain model with a set of actions, one named region at a time.
The map itself is still drawn by the page's own script.

`map-rail.spec.ts` and `map-top.spec.ts` do the same things on the page from before the
move and on the new one, and compare what both show after every step, with where the
focus is. Three differences are improvements, and the tests say so where they happen:
the focus stays put when the list or the work log is redrawn, an open team stays open
when live work is refreshed, and a state chosen from a view is announced correctly.

Named by Stories. Every test keeps its name and its question; what it reads changed, so
this slice needs the owner's approval to merge (`question:react-map-replacement-tests`).

| Story | Test | On-screen check |
| --- | --- | --- |
| `project-cluster-level` | `test_merged_cluster_rail_lists_each_platform_and_its_stories` | `the_list_looks_the_same_after_every_step` (one level); the merged levels are read from the list's model |
| `cluster-load-strip` | `test_strip_lists_every_cluster_machine`, `test_unreported_values_read_unknown_not_zero`, `test_offline_and_stale_machines_are_marked`, `test_missing_source_shows_one_line_and_vizzer_still_works` | `machine_load_shows_what_fits_and_folds_the_rest` |
| `constellation-named-themes` | `test_theme_choice_persists_and_system_removes_override`, `test_earlier_cyber_names_keep_the_saved_theme_and_depth`, `test_cyber_scanlines_switch_off_and_stay_off` | `themes_text_size_and_the_folded_list_are_remembered` |
| `local-themes-and-fonts` | `test_theme_menu_offers_private_themes_and_survives_their_absence`, `test_theme_families_and_light_and_dark_versions` | `themes_text_size_and_the_folded_list_are_remembered` |
| `hub-master-dashboard` | `test_the_hub_offers_built_in_and_private_themes` | the hub page fills its own menu from the same list of themes |
| `panel-header-folds` | `test_strip_carries_the_title_and_question_stepper` | `the_panel_header_folds_to_a_strip_that_still_steps` |
| `attention-pulse` | `test_the_count_mark_sits_on_its_sign_and_survives_a_new_label` | only its stand-in page changed |
| `map-node-menu` | `test_map_menu_targets_one_story_and_reveals_its_whole_dependency_chain` | `a_story_on_the_map_has_a_menu` |

Not named by a Story:

| Changed check | Now covered on screen by |
| --- | --- |
| List markup, location and foundation marks in `test_illtool_improvements.py`, `test_constellation_appearance.py` | `the_list_looks_the_same_after_every_step`, "a story row opens its story and outside selection marks its rail location" |
| `test_a_result_updates_the_bar_without_rebuilding_it` (removed) | "a result updates the plan bar without moving the writer" |
| Counts, filter, search and lens markup in `test_render_constellation.py` | `counts_states_and_releases_follow_every_click`, `holding_a_state_or_release_shows_only_that_one`, `search_counts_clears_and_says_when_nothing_is_left` |
| Story rows and the size chip in `test_generic_story_navigation_regressions.py`, `test_constellation_focus_spread.py` | "a story row opens its story and outside selection marks its rail location", `counts_states_and_releases_follow_every_click` |
| Background picker in `test_constellation_background.py` | `the_background_panel_takes_an_image_and_gives_it_back`, `a_slider_is_saved_once_when_it_is_let_go` |
| Runner markup in `test_runner_status.py` | `runners_say_how_they_are_and_open_a_card` |
| History markup in `test_session_history.py` | `trails_are_chosen_and_their_records_read` |
| Repair list in `question_attention.cjs` | `questions_that_need_repair_are_listed_and_open` |

## After the fourth slice: stories edited in the reader

The separate story editor is gone; the reader edits the story and saves its file
([Story](../../product-spec/stories/story-read-and-edit.md)). The old page has no such
editor to compare with, so `map-reader.spec.ts` checks the new one by what it does.
`read_contract_opens_it_in_the_page` replaces the check that asked the server to open the
file in another app.
`parity.spec.ts` no longer compares the reader with the old page, because the reader now has
an Edit button and one title. Every other screen is still compared.

## The fifth slice: the map's own scripts

The drawing code and the rules behind the panels were 27 scripts pasted into the page one
after another, sharing every name. They are now modules, and the page holds only its data.

| Part of the page | Source | Bundle |
| --- | --- | --- |
| Start-up check, runs first | `web/src/views/constellation/boot.ts` | `constellation-boot.js` |
| React: views, panel, lists, menus and the canvas elements (`map-stage.tsx`) | `web/src/views/constellation/entry.tsx` | `constellation.js` |
| The project's data | written by `render/constellation.py` | none: `DATA`, `SERVED`, `HISTORY_WINDOW_HOURS` |
| The engine: drawing, input, filters, panel rules | `web/src/views/constellation/engine/` | `constellation-engine.js` |

How the engine's modules fit together:

- They run in the order the old scripts did. Each imports the one before it first, back to
  `dependency_periphery.js`; everything else a module needs from a later one is used only
  inside functions.
- A variable is changed only in the file that owns it. Other files call its setter
  (`setSel`, `setZoom`), at the end of the owning file.
- `appearance.js` (theme and text size) stands alone, because the hub page uses it too,
  through `web/src/views/hub/appearance.ts` and `hub-appearance.js`.
- React draws the canvas elements once and never again; the engine draws on them.

What holds this to the old behaviour:

- `web/tests/map-canvas.spec.ts` records every canvas call on the page from before the move
  and on the new one, through hover, click, orbit, zoom, pan, the story menu and touch, and
  compares them call by call. `parity.spec.ts` compares screenshots in all six built-in themes.
- Those tests run the shipped bundle. They reach the engine by name through
  `VizzerTestDriver.scope`, set at the end of `engine/bootstrap.js`.
- Tests that run the engine in Node, or need more of its names, replace the bundle with the
  modules it was built from: `readable_page` and `map_script` in `tests/constellation_scripts.py`.

Three scripts in `tests/` are run by hand against a served page and use engine names the
shipped page no longer exposes: `browser_live_constellation_matrix.js`,
`browser_live_work_navigation.js` and `browser_live_illtool_smoke.js`. They need a page
passed through `readable_page` first.
