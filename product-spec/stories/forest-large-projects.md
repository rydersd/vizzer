# The forest is quick on a large project

> Status: backlog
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

## Test plan (RC, not automated)

On the largest real project, open the forest in Safari and turn it for a minute with nothing else running.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
