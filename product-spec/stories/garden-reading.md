# Read any pebble or island

> Status: idea
> Deps: [garden-islands-and-pebbles](garden-islands-and-pebbles.md)
> Release: R3
> Tags: garden, navigation, accessibility

Part of [the garden view](garden-view.md).

## Owner intent

Ryder, 31 Dec 2026, for every view: "when i click on a story, keep the relationships visible".

## Intent

Go from "what is that?" to the Story itself without leaving the garden's sense of place.

## Acceptance

- Pointing at a pebble shows its title, status, capability and epic, how many Stories need it, and the unfinished Stories
  it needs. Lines run to each Story it needs and from each Story that needs it, in the look all
  views share ([a selected story in the forest](forest-select-a-story.md)): the attention color at full weight with a dot at the end for what it needs, thinner ink without a dot for what needs it.
  A line is dashed where the needed Story is unfinished.
- Clicking a pebble or empty place, near or far, chooses that Story and opens it in the map's story panel. The view does not move.
- While a Story is chosen its links stay drawn at full strength: when the garden is turned, moved or zoomed, close to an island,
  while pointing at something else, and when the other end is on another island.
- A link whose other end is out of sight still sets off towards it and names it at the edge of the view. Two or more links
  to one island share a sign that gives their number, and signs never cover each other.
- Pointing at an island, or its name in the list, marks both and lays stepping stones to each capability it needs: solid
  edges where those Stories are finished, dotted where some are not. The stones go round other islands.
- Clicking an island's sand, its number or its name in the list goes closer, and so does a double click on a pebble. A bracket
  beside the list marks what it needs. Escape closes the Story first, then goes back; **Whole garden** goes back at once.
- Shift and drag moves the garden; the wheel, a pinch, plus and minus zoom.
- Everything above can be done with the keyboard, and what is selected is announced to a screen reader.
- The page's address holds the selected island or Story, so a link opens on it.
- Names are never all shown on the garden at once.

## Named tests (planned)

- `web/tests/garden.spec.ts::pebble_text_names_unfinished_needs`
- `web/tests/garden.spec.ts::island_and_list_name_mark_each_other`
- `web/tests/garden-paths.test.ts::stepping_stones_avoid_other_islands`
- `web/tests/garden.spec.ts::click_goes_closer_and_escape_returns`
- `web/tests/garden.spec.ts::one_click_opens_the_story_and_does_not_move_the_view`
- `web/tests/garden.spec.ts::links_of_the_chosen_story_survive_turning_zooming_and_pointing_elsewhere`
- `web/tests/garden-links.test.ts::a_link_out_of_sight_names_its_other_end_inside_the_view`
- `web/tests/garden.spec.ts::keyboard_reaches_every_island_and_pebble`
- `web/tests/garden.spec.ts::address_restores_the_selection`
