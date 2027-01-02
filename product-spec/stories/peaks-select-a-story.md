# Open a stone's Story and keep its links in view

> Status: shipped
> Deps: [peaks-turn-and-zoom](peaks-turn-and-zoom.md), [peaks-point-at-a-stone](peaks-point-at-a-stone.md), [forest-select-a-story](forest-select-a-story.md)
> Release: R3
> Tags: constellation, peaks, navigation, dependencies

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

The owner opens a Story from the range and goes on seeing what it needs and what needs it.

## Acceptance

- Clicking a stone selects its Story and opens the story panel the map uses. The click does not move the view. A Story
  selected in another drawing is selected here, and the other way round.
- While a Story is selected, turning and tilting go about its stone, which keeps its exact place and size on screen, as on
  [the map](orbit-about-selection.md). The first turn does not make it jump. This holds inside a peak, zoomed in, and for
  **From above** and **From the side**.
- The selected Story's links stay drawn at full strength while the view turns and zooms, and are drawn as in
  [the forest](forest-select-a-story.md): to what it needs, in the attention color and ending in a dot; to what needs it, in
  a thinner line in ink. A line is dashed while the needed Story is not finished. Where an end is out of sight, the line leaves
  toward it and ends in a small arrowhead with its name, where it leaves the map. Two or more such ends in one peak share a
  name, such as "3 in Lending". No line runs through a name.
- Going into another peak keeps the Story selected, and the view still turns about its stone.
- Clicking the stone again, clicking bare ground, or Escape lets go of the Story. Escape again goes out of the peak.

## Named tests

- `web/tests/peaks-view.test.ts::the_drawn_stone_of_the_story_is_the_one_that_stays`
- `web/tests/peaks.spec.ts::turning_and_tilting_keep_the_selected_stone_in_place_and_size`
- `web/tests/peaks.spec.ts::escape_closes_the_story_before_it_leaves_the_peak`
- `web/tests/peaks.spec.ts::clicking_a_stone_opens_the_story_panel_and_does_not_move_the_view`
- `web/tests/peaks.spec.ts::a_tap_on_a_stone_opens_its_story`
- `web/tests/peaks.spec.ts::clicking_the_stone_again_or_bare_ground_lets_go`
- `web/tests/peaks.spec.ts::links_of_the_selected_story_stay_while_turning_and_zooming`
- `web/tests/peaks.spec.ts::a_link_that_leaves_the_view_names_its_other_end`
- `web/tests/peaks.spec.ts::another_peak_keeps_the_selected_story_and_its_links`
- `web/tests/peaks.spec.ts::pointing_elsewhere_keeps_the_links`
- `web/tests/peaks.spec.ts::selection_is_shared_with_the_other_drawings`
- `web/tests/peaks.spec.ts::links_to_what_has_no_stone_are_named_below_the_map`

## State

2027-01-01: built. A Story selected in another drawing is what the view turns about. Decided while building, not by Ryder: the
selected stone is drawn in the attention color with a ring, as in the forest.

2027-01-01, when the Story was split: that no line runs through a name had no test. `a_link_that_leaves_the_view_names_its_other_end`
now checks it, and fails when the plate behind the names is taken away.

## Owner check

On an iPad, go into a peak and open three small stones with a finger.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
