# Islands stay where they are as work gets done

> Status: idea
> Deps: [garden-new-arrangement](garden-new-arrangement.md)
> Release: R3
> Tags: garden, layout

Part of [the garden view](garden-view.md).

## Intent

Learn where things are once. In the mockup, finishing one Story moved islands by up to 9 pixels in one project, and a larger
change could pick a different arrangement.

## Acceptance

- Finishing or reopening a Story moves no island. Only that formation's pebbles may change place.
- Adding or removing a Story moves its own island only as far as needed to avoid a neighbour. An island with no room pushes
  its neighbours by the least that works.
- A new capability takes free sand and moves the others as little as it can. A removed one leaves its place empty.
- A formation keeps its shape while its number of Stories still suits it.
- **New garden** is the only thing that rearranges everything.
- Both gardens of a project remember the same places: what one shows, the other shows.
- If the remembered places are missing or damaged, the garden is arranged from its numbers and no error is shown.

## To settle in the design

Where places are kept. Proposed: in the browser, per project, so nothing is written to the repository. The cost is that two
browsers can show different places after the project changes.

## Named tests (planned)

- `web/tests/garden-places.test.ts::finishing_a_story_moves_no_island`
- `web/tests/garden-places.test.ts::a_growing_island_moves_neighbours_as_little_as_possible`
- `web/tests/garden-places.test.ts::a_new_capability_takes_free_sand`
- `web/tests/garden-places.test.ts::both_gardens_share_places`
- `web/tests/garden-places.test.ts::damaged_places_fall_back_to_the_numbers`
