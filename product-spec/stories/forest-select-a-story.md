# Open a story and keep its relationships in view

> Status: backlog
> Deps: [forest-point-at-a-leaf](forest-point-at-a-leaf.md), [forest-enter-a-grove](forest-enter-a-grove.md)
> Release: R2
> Tags: constellation, forest

Part of [read a leaf and see what it needs](forest-read-a-story.md), which holds Ryder's words,
and of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Outcome

The owner opens a story from the forest and goes on seeing what it needs and what needs it.

## Acceptance

- Clicking a leaf selects its story, without moving the view, and opens the story panel the map uses. Closing it returns
  to the same angle and grove, and the focus goes back to the map.
- While a story is selected, its links stay drawn at full strength: to what it needs, in the attention color and ending
  in a dot, and to what needs it, in a thinner line in ink. A line is dashed while the story at its needed end is not
  finished. They stay while the view turns or zooms, inside a grove, in another grove, and while another leaf is pointed
  at: pointing adds to what is drawn and removes nothing.
- Where an end is out of sight, the line leaves toward it and ends in a small arrowhead with its name, where it leaves
  the map. Two or more ends in one grove out of sight share a name, such as "3 in Lending". This is the look for every
  view that draws a selected story's links.
- A story selected on the map is selected when the forest opens, and the other way round.

## Named tests (planned)

- `web/tests/forest.spec.ts::clicking_a_leaf_opens_the_story_panel_and_closing_returns`
- `web/tests/forest.spec.ts::links_of_the_selected_story_stay_while_turning_and_zooming`
- `web/tests/forest.spec.ts::another_grove_keeps_the_selected_story_and_its_links`
- `web/tests/forest.spec.ts::a_link_to_a_story_out_of_sight_says_where_it_goes`
- `web/tests/forest.spec.ts::selection_is_shared_with_the_map`
- `web/tests/forest.spec.ts::pointing_elsewhere_keeps_the_links_in_both_directions`
- `web/tests/forest.spec.ts::a_line_is_dashed_while_the_needed_story_is_unfinished`
- `web/tests/forest.spec.ts::ends_out_of_sight_in_one_grove_share_a_name`
- `web/tests/forest.spec.ts::closing_a_story_returns_the_focus`

## Test plan (RC, not automated)

Select a story that needs work in three groves. Turn, zoom and change grove, and check that its lines stay.

## Approval

- 2026-12-31: the wording was approved as part of [read a leaf and see what it needs](forest-read-a-story.md),
  and moved here when that Story was split (`question:forest-story-splits`).
- 2026-12-31: Ryder asked for the relationships to stay visible. Not decided by Ryder: also drawing what needs the story,
  and keeping it selected when another grove is chosen.
