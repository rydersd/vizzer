# Choose how the constellation is drawn

> Status: shipped
> Deps: []
> Release: R2
> Tags: constellation, views, navigation

## Origin

Ryder, 31 Dec 2026: "the constellation will need different visualization options to allow me to get to the forest, peaks
or zen garden view." Then: "constellation gets a submenu i htink". And: "each
project should remember the users last view."

## Outcome

One place in the Views menu lists every way to draw a project's stories, so a new drawing never adds another entry to the
main list of pages.

## Acceptance

- In the Views menu, Constellation has a submenu, always open under it. It starts with Map and Forest. Peaks, Garden:
  sand, and Garden: line drawing join when they are built. Each has one short line that says what it is good for. The
  other pages stay below, as today.
- Only drawings that exist are listed. While Map is the only one, Constellation is a plain entry, as today.
- Ryder keeps both gardens (`question:which-garden-mockup`), so they are two entries.
- The Views button names the drawing in use, and the submenu marks it.
- Each drawing has its own address (`#constellation`, `#forest`, `#peaks`, `#garden`, `#garden-line`). It works from the
  service and from a file, and with the browser's back button.
- Changing the drawing keeps the search, the filters, the theme, the selected story and its open panel. A drawing that
  cannot show the selected story says so and does not clear the selection.
- Opening a project without an address shows the view last used for that project in that browser: any view that opens
  inside this page, Dashboard and Roadmap included, not only the drawings. The first time, or if that view no longer
  exists, it is Map. Pages with a file of their own, such as About Vizzer, are not remembered. Two projects with the
  same name do not share what is remembered.
- A link to a story or a question that names no view opens Map, where questions are answered. A link that names a view
  keeps it, with everything else in the address, such as a journey's step. Neither changes what is remembered.
- The hub keeps its one link to the constellation for each project, called Map as today, and offers no link for each
  drawing.
- A press answers within 60 ms. A drawing that needs longer shows that it is loading.
- The submenu works by keyboard, by touch and at 390 px wide.

## Replaces

The forest and garden drafts each planned their own entry in the main list. Their entries move into this submenu.

## Built with

[The first forest Story](forest-map.md), in one pull request: until a second drawing exists there is no submenu to show.
Peaks and the gardens add their entries when they are built. Until then their part of the list is tested with the forest.

## Not included

The drawings themselves, and showing two at once.

## Named tests

- `web/tests/constellation-submenu.spec.ts::every_view_opens_at_start_up`
- `web/tests/constellation-submenu.spec.ts::lists_only_the_drawings_that_exist`
- `web/tests/constellation-submenu.spec.ts::one_drawing_leaves_a_plain_entry`
- `web/tests/constellation-submenu.spec.ts::changing_the_drawing_keeps_selection_search_filters_and_theme`
- `web/tests/constellation-submenu.spec.ts::address_and_back_button_choose_the_drawing`
- `web/tests/constellation-submenu.spec.ts::last_view_is_remembered_for_the_project`
- `web/tests/constellation-submenu.spec.ts::a_story_link_opens_the_map_and_is_not_remembered`
- `web/tests/constellation-submenu.spec.ts::keyboard_and_narrow_screen`
- `web/tests/constellation-submenu.spec.ts::button_and_submenu_name_the_drawing_in_use`
- `web/tests/constellation-submenu.spec.ts::a_drawing_without_the_selected_story_says_so_and_keeps_the_panel`
- `web/tests/constellation-submenu.spec.ts::works_by_touch_at_390_px`
- `web/tests/constellation-submenu.spec.ts::a_view_that_is_gone_falls_back_to_the_map`
- `web/tests/constellation-submenu.spec.ts::a_journey_link_keeps_its_step`
- `web/tests/constellation-submenu.spec.ts::projects_with_the_same_name_do_not_share_the_last_view`
- `web/tests/constellation-perf.spec.ts::changing_the_drawing_answers_within_60ms`
- `web/tests/constellation-submenu.spec.ts::the_header_stays_one_row_with_the_longest_name`
- `web/tests/constellation-submenu.spec.ts::the_page_opens_on_the_map_without_browser_storage`

## Decided here, not by Ryder

The names of the entries, the short button ("Forest" without "Views:") below 900 px, the submenu being always open instead of flying out, links to stories opening the map, and
not remembering pages with a file of their own.

## Approval

- 2026-12-31: Ryder asked for the submenu (see Origin). Ryder has not confirmed the wording above or the points decided
  here.
- 2026-12-31, afterwards: Ryder asked for the last view to be remembered for each project.
- 2026-12-31: assessed by Codex, which did not write it, and corrected. Ryder kept it whole and let building start
  (`question:forest-story-splits`: "Split only the two later ones … Building starts now with the submenu and the first
  forest view"). That approves building it. The points under "Decided here" are still open to change.
