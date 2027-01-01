# Read any stone or peak

> Status: backlog
> Deps: [peaks-map](peaks-map.md), [forest-turn-and-zoom](forest-turn-and-zoom.md), [forest-read-a-story](forest-read-a-story.md), [forest-key](forest-key.md)
> Release: R3
> Tags: constellation, peaks, navigation, accessibility

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Owner intent

Ryder, 31 Dec 2026, about the list in the line-drawn garden: "all the items in the list (capabilities would be expandable
yes?" Taken here to hold for this list too.

For all new views: "all the new views need to orbit around selected when user clicks a story", and "when i click on a story,
keep the relationships visible ... (also for all views)".

## Acceptance

- The view turns, tilts, zooms and goes into a peak as the forest does with a grove, by pointer, touch and keyboard, and with
  the same three buttons: whole range, from above, from the side.
- Pointing at a stone names the Story, its status, and each unfinished Story it needs, with that Story's peak when it is
  another one. The rest fades, and lines join the stone to the Stories it needs.
- Clicking a stone selects its Story and opens the story panel the map uses. The click does not move the view. A Story
  selected in another drawing is selected here, and the other way round.
- While a Story is selected, turning and tilting go about its stone, which keeps its exact place and size on screen, as on
  [the map](orbit-about-selection.md). The first turn does not make it jump. This holds inside a peak, zoomed in, and for
  **From above** and **From the side**.
- With nothing selected, the view turns about its own centre: inside a peak, about that peak. Letting go of a Story does
  not move the view.
- The selected Story's links stay drawn at full strength while the view turns and zooms, and are drawn as in
  [the forest](forest-select-a-story.md): to what it needs, in the attention color and ending in a dot; to what needs it, in
  a thinner line in ink. A line is dashed while the needed Story is not finished. Where an end is out of sight, the line leaves
  toward it and ends in a small arrowhead with its name, where it leaves the map. Two or more such ends in one peak share a
  name, such as "3 in Lending". No line runs through a name.
- Going into another peak keeps the Story selected, and the view still turns about its stone.
- Clicking the stone again, clicking bare ground, or Escape lets go of the Story. Escape again goes out of the peak.
- A capability in the list opens to its epics and Stories, unfinished ones first, one capability at a time. Without epics it
  opens straight to its Stories. Pointing at an entry marks its stone, and pointing at a stone marks its entry when it is open.
- Selecting a peak draws the forest's bracket beside the list, to each capability it needs.
- Filters, counters and search fade stones and never remove them. The list keeps its counts.
- The folding key shows finished and unfinished stones, a cairn and a loose stone, and says what means nothing. It opens
  once for this view, whether or not the forest's key has been seen.
- Each entry's spoken name has the title and whether the Story is finished, open or waiting.

## Named tests (planned)

- `web/tests/peaks.spec.ts::pointing_at_a_stone_names_what_it_needs`
- `web/tests/peaks.spec.ts::clicking_a_stone_opens_the_story_panel_and_does_not_move_the_view`
- `web/tests/peaks.spec.ts::turning_and_tilting_keep_the_selected_stone_in_place_and_size`
- `web/tests/peaks.spec.ts::without_a_selection_the_view_turns_about_its_own_centre`
- `web/tests/peaks.spec.ts::links_of_the_selected_story_stay_while_turning_and_zooming`
- `web/tests/peaks.spec.ts::a_link_that_leaves_the_view_names_its_other_end`
- `web/tests/peaks.spec.ts::another_peak_keeps_the_selected_story_and_its_links`
- `web/tests/peaks.spec.ts::escape_lets_go_of_the_story_before_leaving_the_peak`
- `web/tests/peaks.spec.ts::a_capability_opens_to_epics_and_stories_unfinished_first`
- `web/tests/peaks.spec.ts::list_entries_and_stones_mark_each_other`
- `web/tests/peaks.spec.ts::selection_is_shared_with_the_other_drawings`
- `web/tests/peaks.spec.ts::filters_fade_stones_and_keep_counts`
- `web/tests/peaks.spec.ts::key_opens_once_for_this_view`
- `web/tests/peaks.spec.ts::every_story_opens_from_the_keyboard`

## Owner check

On an iPad, go into a peak and open three small stones with a finger. The mockup's list does not open yet; the line-drawn
garden shows how it would work.
