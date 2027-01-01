# The garden is quick at every size

> Status: idea
> Deps: [garden-raked-sand](garden-raked-sand.md), [garden-look](garden-look.md)
> Release: R3
> Tags: garden, performance

Part of [the garden view](garden-view.md).

## Intent

The mockup breaks the 60 ms rule. In single runs on one Mac, arranging took 49 to 98 ms with 140 Stories and 236 to 460 ms
with 1,327. Painting in sand took about 0.2 and 0.3 seconds, and preparing the grain about 0.2 seconds once.

## Acceptance

Measured with 140 and with 1,327 Stories, at double resolution, two runs each, in the browser the perf checks use:

- Opening the page, **New garden**, **New formations**, a finish change and a project refresh each show a response within
  60 ms, and no task holds the main thread longer than 60 ms.
- The finished garden follows within 1 second with 1,327 Stories. Until then the bed and the list are there and usable.
- Pointing, clicking, zooming, moving and each step of a turn answer within 60 ms. Moving and turning keep 60 frames a second.
- Asking for another garden while one is being made drops the first.
- An idle garden paints nothing.

## Named tests

Written with the first garden. They draw 78 and 1,501 Stories, the sizes of the two test pages, in a browser that uses the
graphics card. Two runs each at 140 and 1,327 Stories are still to do.

- `web/tests/garden-perf.spec.ts::every_action_answers_within_60ms_small`
- `web/tests/garden-perf.spec.ts::every_action_answers_within_60ms_large` (also holds the finished garden to one second)
- `web/tests/garden-perf.spec.ts::moving_and_turning_keep_frame_rate_small`
- `web/tests/garden-perf.spec.ts::moving_and_turning_keep_frame_rate_large`
- `web/tests/garden-perf.spec.ts::a_newer_request_replaces_the_one_in_progress`
- `web/tests/garden-perf.spec.ts::idle_garden_does_not_repaint`

## Owner check

In Safari with a project of more than a thousand Stories: nothing stutters while the garden is raked, turned, moved and zoomed.
