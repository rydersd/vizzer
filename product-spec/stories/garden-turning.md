# Turn the garden about the chosen pebble

> Status: idea
> Deps: [garden-reading](garden-reading.md), [garden-raked-sand](garden-raked-sand.md)
> Release: R3
> Tags: garden, navigation

Part of [the garden view](garden-view.md).

## Owner intent

Ryder, 31 Dec 2026, for every new view: "all the new views need to orbit around selected when user clicks a story". Read as the
rule the map already follows, [turn the map about the selected story](orbit-about-selection.md), and not as a view that spins by itself.

## Acceptance

- With a Story chosen, dragging turns the garden about its pebble, which keeps its exact place and size on screen.
- Choosing a Story does not move the view, and the first turn does not make it jump.
- With nothing chosen, or after the Story is closed, the garden turns about its own middle: that of the island you are close to,
  or of the bed, or of the view when that middle is out of sight.
- Away from the middle of the turn the sand follows the hand. A drag that starts on the chosen pebble turns too.
- The left and right arrow keys turn. Two fingers turn and zoom together, and lifting them is not a click.
- The garden stays seen from straight above.
- The light comes from the upper left of the screen at every angle, like a lamp over a tray that is turned. Shadows of pebbles, both
  sides of every furrow and the rims of empty places follow it during the turn, without a jump at the end.
- Island numbers stay upright and stay with their islands.
- **Whole garden** returns to the straight view and is offered whenever the garden is turned.
- Every step answers within 60 ms with 1,327 Stories.

## Not included

Tilting, which Ryder has not asked for, and remembering an angle.

## Named tests (planned)

- `web/tests/garden-turning.test.ts::a_turn_keeps_the_chosen_pebble_in_place`
- `web/tests/garden-turning.test.ts::without_a_choice_the_garden_turns_about_its_middle`
- `web/tests/garden-turning.test.ts::light_keeps_its_direction_on_screen_at_every_angle`
- `web/tests/garden.spec.ts::choosing_and_the_first_turn_do_not_move_the_view`
- `web/tests/garden.spec.ts::drag_arrows_and_two_fingers_turn`
- `web/tests/garden.spec.ts::numbers_stay_upright_with_their_islands`
- `web/tests/garden.spec.ts::whole_garden_returns_to_the_straight_view`

## Owner check

In Safari, and with fingers on an iPad: turning feels natural and the light looks right all the way round.

## Approval

- 2026-12-31: drafted from Ryder's rule for every view. The wording waits for Ryder.
