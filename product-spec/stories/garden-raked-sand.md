# The raked sand shows how the work hangs together

> Status: idea
> Deps: [garden-islands-and-pebbles](garden-islands-and-pebbles.md)
> Release: R3
> Tags: garden, dependencies

Part of [the garden view](garden-view.md).

## Intent

See from across the room how far each capability is, how much leans on it, and where work is stuck.

## Acceptance

- Rings around an island are raked clockwise from its number for the share of its Stories that are finished. The rest of
  each ring is dots. With nothing finished there are only dots; with everything finished the ring closes.
- An island has two rings, and one more for each other capability that needs it, up to seven.
- Sand near an island is rougher the larger the share of its Stories that wait on unfinished ones. Where nothing waits the
  sand is straight.
- An island whose Stories are all finished has moss.
- Straight furrows stop at an island's outer ring and never cross it.
- Finished share, number of capabilities that need it, and number of waiting Stories can each be read as text for every island.
- A key explains these marks. It opens by itself on the first visit, then folds into its button and stays folded.

## Named tests (planned)

- `web/tests/garden-sand.test.ts::ring_is_raked_for_the_finished_share_at_0_half_and_1`
- `web/tests/garden-sand.test.ts::ring_count_follows_capabilities_that_need_it_and_stops_at_seven`
- `web/tests/garden-sand.test.ts::sand_is_straight_when_nothing_waits_and_rougher_as_more_waits`
- `web/tests/garden-sand.test.ts::furrows_never_enter_an_island`
- `web/tests/garden.spec.ts::island_text_states_share_reach_and_waiting`
- `web/tests/garden.spec.ts::key_opens_once_then_stays_folded`
