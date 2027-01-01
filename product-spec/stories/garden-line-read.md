# Go from the list to a stone and back

> Status: backlog
> Deps: [garden-line-islands](garden-line-islands.md), [garden-turning](garden-turning.md)
> Release: R3
> Tags: garden, navigation, accessibility

Part of [the line-drawn garden](garden-line-view.md), which holds the rules that apply here.

## Owner intent

Ryder, 31 Dec 2026: "all the items in the list (capabilities would be expandable yes?" For all new views: "all the new views need
to orbit around selected when user clicks a story", and "when i click on a story, keep the relationships visible ... (also for
all views)".

## Acceptance

- A capability in the list opens to its epics and Stories, unfinished ones first, one capability at a time, and the garden goes
  closer to its island. Without epics it opens straight to its Stories. Each Story row carries a drawing of its own stone.
- Pointing at a row marks its stone, and pointing at a stone marks its row when it is there. Pointing at an epic rings its moss.
- Pointing at an island lays stepping stones to each capability it needs: solid where those Stories are finished, dotted
  where some are not. They go round other islands.
- Clicking a stone selects its Story and opens the map's story panel, and does not move the garden. Choosing a Story in the
  list also brings its stone into view.
- Dragging turns the garden and Shift-drag moves it, as in [the sand garden](garden-turning.md). The left and right arrow keys turn it too. On a
  touch screen two fingers turn and zoom.
- While a Story is selected, the garden turns about its stone, which keeps its exact place and size on screen. The first turn
  does not make it jump.
- With nothing selected, the garden turns about the middle of the island one is close to, or else of the whole garden. When that
  middle is out of sight, it turns about the middle of the view.
- The selected Story's links stay drawn while the garden turns and zooms and when another island is opened. They look as in
  [the forest](forest-select-a-story.md). A line whose other end is out of sight says what it goes to.
- Clicking the stone again, clicking bare sand, or Escape lets go of the Story. Escape again shows the whole garden, upright.
- Numbers and names stay upright when the garden is turned.
- Everything above can be done with the keyboard, and what is selected is announced to a screen reader.

## Named tests (planned)

- `web/tests/garden-line.spec.ts::a_capability_opens_to_epics_and_stories_unfinished_first`
- `web/tests/garden-line.spec.ts::rows_and_stones_mark_each_other`
- `web/tests/garden-line.spec.ts::clicking_a_stone_does_not_move_the_garden`
- `web/tests/garden-line.spec.ts::turning_keeps_the_selected_stone_in_place_and_size`
- `web/tests/garden-line.spec.ts::without_a_selection_it_turns_about_the_middle`
- `web/tests/garden-line.spec.ts::links_stay_and_name_an_end_out_of_sight`
- `web/tests/garden-line.spec.ts::two_fingers_turn_and_zoom`
- `web/tests/garden-line.spec.ts::keyboard_reaches_every_story`

## Owner check

Turn the garden about a stone: does the sand seem to follow your hand? Do you miss tilting? The mockup turns with one finger or
the mouse only, and with nothing selected a drag there still moves the garden.
