# The line-drawn garden is quick on a large project

> Status: backlog
> Deps: [garden-line-islands](garden-line-islands.md), [garden-line-read](garden-line-read.md), [garden-speed](garden-speed.md)
> Release: R3
> Tags: garden, performance

Part of [the line-drawn garden](garden-line-view.md), which holds the rules that apply here.

## Intent

The mockup breaks the 60 ms rule: on one busy Mac, one run, it took about 500 ms to build the garden with 1,327 Stories.

## Acceptance

Measured on the 1,500-story test project, as the map is:

- Opening the garden shows the list, the counts and the text within 60 ms. The drawing follows when it is ready, and nothing
  blocks the page for longer than 60 ms while it is made.
- Pointing, clicking, opening a list entry, a new arrangement and a theme change each show their result, or that they are at
  work, within 60 ms.
- A second choice while a garden is being made replaces the first.
- Turning, moving and zooming keep the middle frame under 17 ms, and 95 of 100 frames under 34 ms.
- A project that never opens this garden pays nothing for it, and an idle garden paints nothing.

## Named tests (planned)

- `web/tests/constellation-perf.spec.ts::line_garden_interactions_within_60ms`
- `web/tests/constellation-perf.spec.ts::line_garden_turns_smoothly_with_1500_stories`
- `web/tests/garden-line.spec.ts::a_newer_choice_replaces_a_garden_in_progress`
- `web/tests/garden-line.spec.ts::nothing_is_drawn_before_the_view_is_opened`

## Owner check

On the largest real project in Safari, turn the garden for a minute. Nothing stutters.
