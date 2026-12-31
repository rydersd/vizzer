# See a project as groves of trees

> Status: shipped
> Deps: [constellation-submenu](constellation-submenu.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: "the groves should be by capability, and the groves could be laid out on a randomly generated
topographic map"; trees "should have outlines for unfinished transparent fills for finished"; "ginko, birch, oak",
"a couple of valley oaks, and a sycamore", "and an ash variant", "add willows"; "it would be good to get the branching
more accurate to the tree type"; the list "shouldn't conflict with the background".

## Acceptance

- **Forest** is an entry in [the submenu under Constellation](constellation-submenu.md), after Map. It opens at
  `#forest`, from the service and from a file. The hub's list of views does not change.
- Every delivery story is one leaf, once. Groves are the map's own clusters, with the same names, so a project's
  `cluster_level` applies here too. References, documents and the map's added foundation nodes are not leaves.
- In a grove, a tree is an epic, told apart by its id, because two epics can have the same title. Stories without an
  epic form trees by the dependencies that join them inside the grove. A story that another one in the same tree needs
  sits further out on that story's twig.
- A story that several others need still has one place: on the twig of the first of them in id order. The dependency
  that would close a circle is left out of the placing. Every dependency still counts for waiting and is kept for the
  links.
- A story whose status counts as done is a leaf with outline, veins and a transparent fill, whatever it depends on. Any
  other story is an outline. One that directly needs an unfinished story is a dotted bud on a dotted twig, so its tree
  looks bare. A dependency that is missing, or on itself, makes nothing wait.
- The seven kinds are oak, valley oak, sycamore, ash, ginkgo, birch and willow, each with its own way of branching. A
  grove has one kind. Shapes vary from tree to tree.
- The land is drawn as ink contours with uneven weight, and hides what is behind it. No tree stands in a river, and no
  contour or grove edge crosses one.
- Each grove has a numbered disc on the land. A list in its own column gives number, name and "finished of all", counted
  from all delivery stories. The map never runs under the list. Text below names the grove with the largest share of
  waiting stories, the first in the list when shares are equal, or says that nothing waits.
- The same project gives the same land and trees each time. A changed status changes that leaf and what waits for it;
  nothing moves. **New land** changes only the land, and **New trees** only the trees. Both choices are kept for that
  project in that browser.
- A project without clusters is one grove. A project without stories says so, in the words the map uses. When filters
  leave nothing, the message is the map's own for that.
- A story that depends on itself, on a missing story or in a circle is still drawn once, and the view opens.
- On the 1,500-story test project, opening the forest shows the list, the counts and the text within 60 ms, and the
  drawing follows. [The story about large projects](forest-large-projects.md) holds the rest.

## Not included

Turning the view, reading a leaf, the key, other themes than the present one, and movement: the other children.

## Decided here, not by Ryder

The numbered list takes the place of the story list on the left. Groves are listed by name; stories without a
capability form the last grove. The active-work box is hidden while the forest is open, because it would cover groves.
Leaves have no colour until [the themes Story](forest-themes.md).

## Named tests

- `web/tests/forest-model.test.ts::every_delivery_story_is_one_leaf`
- `web/tests/forest-model.test.ts::groves_match_the_map_clusters`
- `web/tests/forest-model.test.ts::trees_are_epics_or_stories_joined_by_dependencies`
- `web/tests/forest-model.test.ts::a_needed_story_sits_further_out_on_the_same_twig`
- `web/tests/forest-model.test.ts::the_barest_grove_has_the_largest_waiting_share`
- `web/tests/forest-model.test.ts::a_story_is_waiting_only_while_a_dependency_is_unfinished`
- `web/tests/forest-model.test.ts::circles_missing_and_self_dependencies_still_draw_once`
- `web/tests/forest-land.test.ts::no_tree_stands_in_water_and_rivers_run_downhill`
- `web/tests/forest-land.test.ts::contours_and_grove_edges_stop_at_the_banks`
- `web/tests/forest-land.test.ts::a_status_change_moves_nothing`
- `web/tests/forest.spec.ts::forest_opens_from_the_views_menu_and_from_a_file`
- `web/tests/forest.spec.ts::list_and_map_do_not_overlap`
- `web/tests/forest.spec.ts::new_land_is_kept_for_the_project`
- `web/tests/forest.spec.ts::projects_without_capabilities_or_stories_open`
- `tests/test_hub_dashboard.py::test_a_project_with_a_forest_keeps_one_map_link`
- `web/tests/forest-model.test.ts::a_story_needed_by_several_has_one_place`
- `web/tests/forest-model.test.ts::finished_wins_over_waiting`
- `web/tests/forest-model.test.ts::epics_with_the_same_title_stay_apart`
- `web/tests/forest-model.test.ts::counts_come_from_all_stories_and_ties_go_to_the_first_grove`
- `web/tests/forest-land.test.ts::new_land_and_new_trees_change_only_their_own`
- `web/tests/forest-land.test.ts::the_seven_kinds_branch_differently`
- `web/tests/forest-model.test.ts::a_group_that_is_no_epic_makes_no_tree`
- `web/tests/forest-land.test.ts::a_line_from_bank_to_bank_leaves_the_water_free`
- `web/tests/forest-land.test.ts::a_long_line_and_a_bank_stop_at_every_river_they_cross`
- `web/tests/forest-land.test.ts::a_large_tree_and_a_large_grove_grow_in_small_pieces`
- `web/tests/forest.spec.ts::leaf_marks_match_the_status`
- `web/tests/forest.spec.ts::filters_that_leave_nothing_say_so`
- `web/tests/constellation-perf.spec.ts::forest_opens_with_list_and_counts_within_60ms`
- `web/tests/forest.spec.ts::the_forest_opens_without_browser_storage`
- `web/tests/forest.spec.ts::a_resize_while_drawing_fits_the_new_size`
- `web/tests/forest.spec.ts::leaving_before_it_is_drawn_stops_the_work`
- `web/tests/forest.spec.ts::a_story_outside_the_forest_says_so`

## Test plan (RC, not automated)

In Safari, open the forest for a project with epics, one with capabilities and no epics, and one with neither. Check that
the seven kinds can be told apart, and that the barest grove named in the text looks barest. Compare one project with the
approved mockup, side by side.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
- 2026-12-31: afterwards Ryder moved the Forest entry into a submenu: "constellation gets a submenu i htink".
- 2026-12-31: assessed by Codex, which did not write it, and corrected. Ryder kept it whole and let building start
  (`question:forest-story-splits`: "Split only the two later ones … Building starts now with the submenu and the first
  forest view").
