# A clicked story keeps its relationships in view

> Status: building
> Deps: [open-dependency-periphery](open-dependency-periphery.md), [orbit-about-selection](orbit-about-selection.md)
> Release: R2
> Tags: constellation, dependencies, focus

## Origin

Ryder, 31 Dec 2026: "when i click on a story, keep the relationships visible" "(also for all views)", and "applies to the
cluster view as well."

## What went wrong (seen 31 Dec 2026)

- A line is left out when the story at its other end is off screen, under a panel or hidden by a filter. With the story
  panel open, that hides part of the links of most well-connected stories.
- In the view of one cluster, lines to stories in other clusters are drawn at about a sixth of full strength.

## Acceptance

- While a story is selected, every direct link it has is drawn: what it depends on, what waits for it, and its other
  relations. This holds on the whole map, in the view of one cluster, and while turning or zooming.
- These lines have full strength. Focus on a cluster, search, depth and filters never fade them, and the story at the
  other end is drawn at full strength too when it is on screen.
- When the other end is not visible, the line still leaves toward it and stops at the edge of the open map area, with a
  small mark there. Where several stop close together, one mark shows how many.
- Hovering a mark, or reaching it with the keyboard, names the story or stories; from nine on, the
  first eight and how many more. Choosing a single one opens it. A mark
  for several opens their list in the story panel.
- An open prerequisite that is already pulled to the edge keeps its label and gets no second mark.
- A story shown only as a mark stays filtered: the list and the counts do not change.
- With no story selected, the map is drawn as before.
- A click answers within 60 ms on 1,500 stories. Drawing the links adds no work while nothing is selected.

## Not included

Indirect links. The forest, peaks and garden follow the same rule in their own stories.

## Named tests

- `tests/test_selected_links.py::test_links_to_other_clusters_keep_full_strength_in_a_cluster_view`
- `tests/test_selected_links.py::test_every_direct_link_stays_while_turning_and_zooming`
- `tests/test_selected_links.py::test_a_link_to_a_hidden_story_stops_at_the_edge_with_a_mark`
- `tests/test_selected_links.py::test_a_story_behind_the_panel_keeps_its_lines_on_the_open_map`
- `tests/test_selected_links.py::test_two_hidden_ends_still_show_a_line_to_the_mark`
- `tests/test_selected_links.py::test_a_mark_moves_off_a_prerequisite_label`
- `tests/test_selected_links.py::test_marks_never_cover_each_other`
- `tests/test_selected_links.py::test_a_lit_link_in_another_cluster_can_be_clicked`
- `tests/test_selected_links.py::test_nothing_selected_draws_as_before`
- `web/tests/selected-links.spec.ts::marks_name_and_open_the_hidden_story`
- `web/tests/selected-links.spec.ts::a_filtered_story_stays_out_of_the_list_and_counts`
- `web/tests/selected-links.spec.ts::a_mark_for_several_opens_their_list_in_the_panel`
- `web/tests/selected-links.spec.ts::on_a_phone_a_mark_brings_the_panel_back_with_its_list`
- `web/tests/selected-links.spec.ts::opening_a_story_with_many_links_stays_fast`
