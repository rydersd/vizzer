# Ask for a new arrangement

> Status: idea
> Deps: [garden-islands-and-pebbles](garden-islands-and-pebbles.md)
> Release: R3
> Tags: garden, chance

Part of [the garden view](garden-view.md).

## Intent

Let chance make another garden, keep the good ones, and never let chance change what the garden says.

## Acceptance

- **New garden** draws new places, shapes and stones. **New formations** draws new shapes and stones. It keeps the islands'
  arrangement, though an island may shift where its outline changed.
- Of many random arrangements the page keeps the one with the most quiet space, islands near what they need, and no rows.
- Formations come from eleven shapes that suit their size: spiral, open circle, rings, sunflower, crescent, shell, stream,
  lattice, whirl, turtle and small group. An island does not repeat a shape while another fits.
- The arrangement's numbers are in the page's address. The same numbers and the same project data give the same garden in
  any window. Back returns to the last one.
- A new arrangement holds for both gardens of the project.
- Counts, rings, moss, roughness and pebble sizes are the same in every arrangement.

## Named tests (planned)

- `web/tests/garden-chance.test.ts::same_numbers_give_the_same_garden_in_any_window`
- `web/tests/garden-chance.test.ts::meaning_is_identical_across_arrangements`
- `web/tests/garden-chance.test.ts::kept_arrangement_scores_at_least_as_well_as_the_others`
- `web/tests/garden-chance.test.ts::shapes_do_not_repeat_while_others_fit`
- `web/tests/garden.spec.ts::back_returns_to_the_last_garden`
