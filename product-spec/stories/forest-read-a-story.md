# Read a leaf and see what it needs

> Status: backlog
> Deps: [forest-map](forest-map.md), [forest-turn-and-zoom](forest-turn-and-zoom.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: "when a capability is selected, the links to the dependencies should be drawn as lines connecting to
the related capabilities, simple bracket shapes showing where other dependencies are, displaying to the right of the
list." Later the same day, for all views: "when i click on a story, keep the relationships visible".

## Acceptance

- Pointing at a leaf names the story, its status, and each unfinished story it needs, with that story's grove when it is
  another one. The rest of the forest fades, and lines join the leaf to the stories it needs.
- Clicking a leaf selects its story, without moving the view, and opens the story panel the map uses. Closing it returns
  to the same angle and grove.
- While a story is selected, its links stay drawn at full strength: to what it needs, in the attention color and ending
  in a dot, and to what needs it, in a thinner line in ink. A line is dashed while the story at its needed end is not
  finished. They stay while the view turns or zooms, inside a grove, in another grove, and while another leaf is pointed
  at: pointing adds to what is drawn and removes nothing.
- Where an end is out of sight, the line leaves toward it and ends in a small arrowhead with its name, where it leaves
  the map. Two or more ends in one grove out of sight share a name, such as "3 in Lending". This is the look for every
  view that draws a selected story's links.
- A story selected on the map is selected when the forest opens, and the other way round.
- Selecting a grove draws a bracket beside the list: a ring at the grove, and an arm to each grove it needs. A solid arm
  means every story it directly needs there is finished, a dashed one that some are not. The needed groves have hollow
  discs on the land.
- Pointing at a grove in the list or on the land marks it in both places and joins the two with a line.
- The header's filters, counters and search apply. A leaf they exclude is drawn faint and cannot be pointed at, but
  stays, because a missing leaf would look like a story that does not exist. (On the map a filter removes the node.) The
  list keeps its counts.
- Every story can be reached and opened without a pointer: a grove in the list opens to its stories. Each entry's spoken
  name has the title and whether it is finished, open or waiting. Stories the filters exclude stay in it and say so.
- When the list is longer than the window it scrolls, and an arm to a grove out of sight ends at the list's edge.

## Not included

What waits for a story that is only pointed at.

## Named tests (planned)

- `web/tests/forest.spec.ts::pointing_at_a_leaf_names_what_it_waits_for`
- `web/tests/forest.spec.ts::clicking_a_leaf_opens_the_story_panel_and_closing_returns`
- `web/tests/forest.spec.ts::links_of_the_selected_story_stay_while_turning_and_zooming`
- `web/tests/forest.spec.ts::another_grove_keeps_the_selected_story_and_its_links`
- `web/tests/forest.spec.ts::a_link_to_a_story_out_of_sight_says_where_it_goes`
- `web/tests/forest.spec.ts::selection_is_shared_with_the_map`
- `web/tests/forest.spec.ts::brackets_match_the_dependencies_between_groves`
- `web/tests/forest.spec.ts::filters_and_counters_fade_leaves`
- `web/tests/forest.spec.ts::pointing_at_a_grove_marks_it_in_the_list_and_on_the_land`
- `web/tests/forest.spec.ts::a_long_list_scrolls_and_brackets_end_at_its_edge`
- `web/tests/forest.spec.ts::every_story_opens_from_the_keyboard`
- `web/tests/forest.spec.ts::pointing_elsewhere_keeps_the_links_in_both_directions`
- `web/tests/forest.spec.ts::a_line_is_dashed_while_the_needed_story_is_unfinished`
- `web/tests/forest.spec.ts::ends_out_of_sight_in_one_grove_share_a_name`
- `web/tests/forest.spec.ts::an_arm_is_dashed_when_one_needed_story_is_unfinished`
- `web/tests/forest.spec.ts::excluded_stories_stay_in_the_list_and_say_so`
- `web/tests/forest.spec.ts::closing_a_story_returns_the_focus`

## Test plan (RC, not automated)

In a project with 25 or more capabilities, choose three groves and compare the brackets with the stories' own
dependencies. Go through one grove with VoiceOver.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
- 2026-12-31, afterwards: Ryder asked for the relationships to stay visible. Not decided by Ryder: also drawing what
  needs the story, and keeping it selected when another grove is chosen.
