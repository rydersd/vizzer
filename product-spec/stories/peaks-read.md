# Read any stone or peak

> Status: building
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

## Named tests

Turning, tilting, zooming and going into a peak:

- `web/tests/peaks.spec.ts::dragging_turns_and_tilts_the_range`
- `web/tests/peaks.spec.ts::the_wheel_zooms_at_the_pointer`
- `web/tests/peaks.spec.ts::keyboard_turns_tilts_and_zooms`
- `web/tests/peaks.spec.ts::one_finger_turns_and_two_fingers_zoom`
- `web/tests/peaks.spec.ts::list_and_disc_go_to_the_same_peak`
- `web/tests/peaks.spec.ts::whole_range_returns_to_the_start`
- `web/tests/peaks.spec.ts::reduced_motion_jumps`
- `web/tests/peaks.spec.ts::angle_zoom_and_peak_survive_theme_window_and_new_land`
- `web/tests/peaks.spec.ts::every_button_fits_beside_or_below_the_text`
- `web/tests/peaks.spec.ts::what_the_owner_does_last_wins_before_the_next_drawing`
- `web/tests/peaks.spec.ts::a_button_pressed_while_new_land_is_made_stays_in_the_peak`
- `web/tests/peaks.spec.ts::moving_the_land_while_new_land_is_made_wins_over_the_button_before_it`
- `web/tests/peaks-view.test.ts::a_peak_fills_the_map_and_lies_wholly_in_it`
- `web/tests/peaks-view.test.ts::the_drawn_stone_of_the_story_is_the_one_that_stays`
- `web/tests/peaks-view.test.ts::a_peak_never_hides_its_own_cairns_from_any_angle`
- `web/tests/peaks.spec.ts::turning_and_tilting_keep_the_selected_stone_in_place_and_size`
- `web/tests/peaks.spec.ts::without_a_selection_the_view_turns_about_its_own_centre`
- `web/tests/peaks.spec.ts::escape_closes_the_story_before_it_leaves_the_peak`

Pointing, opening and keeping links in view:

- `web/tests/peaks.spec.ts::pointing_at_a_stone_names_what_it_needs`
- `web/tests/peaks.spec.ts::pointing_draws_lines_and_moving_away_restores_the_range`
- `web/tests/peaks.spec.ts::in_a_peak_only_its_own_stones_answer`
- `web/tests/peaks.spec.ts::clicking_a_stone_opens_the_story_panel_and_does_not_move_the_view`
- `web/tests/peaks.spec.ts::a_tap_on_a_stone_opens_its_story`
- `web/tests/peaks.spec.ts::clicking_the_stone_again_or_bare_ground_lets_go`
- `web/tests/peaks.spec.ts::links_of_the_selected_story_stay_while_turning_and_zooming`
- `web/tests/peaks.spec.ts::a_link_that_leaves_the_view_names_its_other_end`
- `web/tests/peaks.spec.ts::another_peak_keeps_the_selected_story_and_its_links`
- `web/tests/peaks.spec.ts::pointing_elsewhere_keeps_the_links`
- `web/tests/peaks.spec.ts::selection_is_shared_with_the_other_drawings`
- `web/tests/peaks.spec.ts::links_to_what_has_no_stone_are_named_below_the_map`
- `web/tests/peaks-point.test.ts::the_stone_drawn_last_under_the_pointer_is_found`
- `web/tests/peaks-point.test.ts::its_own_peak_never_hides_a_stone_and_another_one_does`
- `web/tests/peaks-point.test.ts::the_found_outline_is_the_painted_one`

The list:

- `web/tests/peaks.spec.ts::a_capability_opens_to_epics_and_stories_unfinished_first`
- `web/tests/peaks.spec.ts::list_entries_and_stones_mark_each_other`
- `web/tests/peaks.spec.ts::every_story_opens_from_the_keyboard`
- `web/tests/peaks.spec.ts::escape_in_the_stories_goes_to_the_row_of_the_peak`
- `web/tests/peaks.spec.ts::the_chosen_peak_has_a_bracket_to_each_peak_it_needs`
- `web/tests/peaks-model.test.ts::an_epic_and_linked_stories_without_an_epic_are_told_apart`

Filters:

- `web/tests/peaks.spec.ts::filters_and_counters_fade_stones_and_keep_counts`
- `web/tests/peaks.spec.ts::search_fades_stones_and_without_a_match_all_are_faint`
- `web/tests/peaks.spec.ts::an_excluded_stone_cannot_be_pointed_at`
- `web/tests/peaks.spec.ts::a_filter_keeps_the_selected_story_and_its_links`
- `web/tests/peaks.spec.ts::excluded_stories_stay_in_the_list_and_say_so`
- `web/tests/peaks-point.test.ts::an_excluded_stone_does_not_hide_the_one_behind_it`
- `web/tests/peaks-point.test.ts::only_an_excluded_stone_is_faint_and_its_outline_too`

The rest, planned:

- `web/tests/peaks.spec.ts::key_opens_once_for_this_view`

## Owner check

On an iPad, go into a peak and open three small stones with a finger. The mockup's list does not open yet; the line-drawn
garden shows how it would work.

## State

2027-01-01: the first part is built: turn, tilt, zoom, go into a peak, and the three buttons. It uses the forest's controls,
which both views now share. A Story selected in another drawing is what the view turns about. Decided while building, not by
Ryder: inside a peak the other cairns are faint and only its own number stays on the land, as in the forest; the text below
says how much of the peak is finished; New land and New stones show the chosen peak whole again from the same angle.

2027-01-01: the second part is built: pointing at a stone, opening its Story, and its links. The card and the lines are the
forest's own, in files both views use. Decided while building, not by Ryder: the selected stone is drawn in the attention color
with a ring, as in the forest; a peak's number comes before a stone beneath it; the part of a stone that still shows behind other
ground can be pointed at.

2027-01-01: the third part is built: the list opens to epics and Stories, entries and stones mark each other, and the chosen peak
has its bracket. Decided while building, not by Ryder: the Stories of a peak are open at first, unlike in the forest, and can be
folded; Stories without an epic come last; a marked entry shows its stone and lines without the card; the card of a finished
Story says "It needs, still unfinished" and not "Needs first", in the forest too.

2027-01-01: the fourth part is built: filters, counters and search. Decided while building, not by Ryder, and as in the forest: an
excluded stone keeps about a sixth of its strength; a search without a match leaves every stone faint; only filters that leave
nothing hide the land. Measured once with 1,500 Stories while other checks ran: a search answers in 44 to 83 ms in WebKit, which
is for [large projects](peaks-large-projects.md). Not built yet: the key, which waits for [the forest's](forest-key.md).
