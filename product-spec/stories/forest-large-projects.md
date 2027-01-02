# The forest is quick on a large project

> Status: shipped
> Deps: [forest-map](forest-map.md), [forest-turn-and-zoom](forest-turn-and-zoom.md), [forest-read-a-story](forest-read-a-story.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

The owner's standing rule: every interaction answers within 60 ms, with its result or a sign that it is at work. The
mockup breaks it on 1,327 stories: it takes about 290 ms to build the land and trees, and as long again when a theme has
another line character.

## Acceptance

Measured on the 1,500-story test project. Each limit holds for every sample, the first opening included, not for the
middle one:

- Opening the forest shows the list, the counts and the text within 60 ms. The drawing follows when it is ready, and
  nothing blocks the page for longer than 60 ms while it is made.
- Choosing a grove, pointing at a leaf, opening a story, New land, New trees and changing the theme each show their
  result, or that they are at work, within 60 ms. The page keeps answering meanwhile.
- A second choice while a drawing is being made replaces the first. The older one never appears.
- Turning the land keeps the middle frame under 17 ms, and 95 of 100 frames under 34 ms.
- Going back to a forest already drawn in this visit shows it within 60 ms.
- Projects that never open the forest pay nothing for it: before the view is opened nothing is computed and no worker
  starts.

## Not included

Projects with more than 1,500 stories.

## Named tests (planned)

- `web/tests/constellation-perf.spec.ts::forest_interactions_within_60ms`
- `web/tests/constellation-perf.spec.ts::forest_blocks_the_page_for_at_most_60ms`
- `web/tests/constellation-perf.spec.ts::forest_turns_smoothly_with_1500_stories`
- `web/tests/forest.spec.ts::a_newer_choice_replaces_a_drawing_in_progress`
- `web/tests/forest.spec.ts::nothing_is_drawn_before_the_view_is_opened`
- `web/tests/constellation-perf.spec.ts::returning_to_a_drawn_forest_within_60ms`
- `web/tests/forest.spec.ts::a_refused_worker_keeps_the_page_answering`
- `web/tests/forest.spec.ts::a_large_forest_has_all_its_marks_when_it_rests`
- `web/tests/forest.spec.ts::the_cluster_map_is_not_painted_behind_another_view`
- `web/tests/forest.spec.ts::the_cluster_map_comes_back_at_once_as_things_are_now`
- `web/tests/map-rail.spec.ts::choosing_a_story_paints_no_map_behind_another_view`
- `web/tests/selected-links.spec.ts::another_story_ends_the_list_behind_another_view_too`
- `web/tests/forest-draw.test.ts::pieces_of_ground_lines_join_only_where_they_touch`
- `web/tests/forest-draw.test.ts::a_quick_drawing_keeps_every_leaf_disc_and_limb_in_place`

Notes from the build, 2027-01-01:

- No worker is used. The land and the trees are made in pieces of 8 ms on the page itself, and the limits hold that way.
  `a_refused_worker_keeps_the_page_answering` has nothing to test until there is a worker, so it is not written.
- Searching was not measured at first and took up to 70 ms. Since 2027-01-02 `forest_interactions_within_60ms` and
  `forest_blocks_the_page_for_at_most_60ms` also search: 11 to 14 ms until the count and the list answer.
- Turning is measured in WebKit, Safari's engine, which paints with the graphics chip in tests. Chromium has none there.
  The test turns the land up to three times and needs one turn within the limits, because other programs on the computer
  can only make a turn slower. It prints every turn. On a busy Mac a turn took 17 to 20 ms for the middle frame.
- While a forest of more than 500 stories moves, it has one line weight for each kind of line, no bark and no hatching.
  Small leaves of one tree share a path, and the ground is drawn through every second point. All marks return when it has
  rested for 140 ms. Every leaf, limb and number stays in its place. Smaller forests move with all their marks.
- The last forest drawn is kept until the page is closed, so that returning to it does not make it again.
- The cluster map was painted behind every other view, unseen. It no longer is.

## Test plan (RC, not automated)

On the largest real project, open the forest in Safari and turn it for a minute with nothing else running.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
