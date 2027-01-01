# Sand, stone and ink

> Status: idea
> Deps: [garden-raked-sand](garden-raked-sand.md)
> Release: R3
> Tags: garden, appearance, motion

Part of [the garden view](garden-view.md).

## Owner intent

Ryder, 31 Dec 2026: "more sand particles", then "the stones are too perfect, add a little bit of noise to them and variety,
otherwise it's good".

## Acceptance

- Two finishes: lit **sand**, shown first, and **ink**. The choice is remembered.
- In sand, grains of several sizes lie over the furrows as well as between them. They are finer in crowded gardens.
- The dots that mean "not finished" always lie on top of the grain.
- No two stones share an outline. Stones differ in length, bluntness, colour, markings and wear. Each formation has a main
  sort with a few others. A stone's look says nothing about its Story, and a size difference always means a bigger or
  smaller Story.
- Both finishes have a light and a dark form that follow the page's theme. Text keeps 4.5:1 contrast, and pebbles and empty
  places stay easy to tell apart in both.
- The garden is raked as it opens, in about two seconds, and can be used meanwhile. With reduced motion it is simply there.
- Red marks only what is selected or needs attention.

## Named tests (planned)

- `web/tests/garden-stones.test.ts::outlines_differ_and_stay_inside_their_place`
- `web/tests/garden-stones.test.ts::look_never_changes_with_status_or_size`
- `web/tests/garden.spec.ts::finish_choice_is_remembered`
- `web/tests/garden.spec.ts::raking_can_be_interrupted_and_is_skipped_with_reduced_motion`
- `web/tests/garden-states.spec.ts::both_finishes_match_their_approved_pictures_in_light_and_dark`

## Owner check

Whether the sand and stones look right, in Safari, in light and dark. The dark form has not been designed yet and needs a
mockup first.
