# See a project as peaks and cairns

> Status: backlog
> Deps: [forest-map](forest-map.md), [constellation-submenu](constellation-submenu.md)
> Release: R3
> Tags: constellation, peaks

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Intent

Open Views → Constellation → Peaks and see how much of each capability is built and how much is left.

## Acceptance

- Every delivery Story is one stone, once. References, documents and the map's added foundation nodes are not stones.
- Each cluster the project's map uses is one peak, so `cluster_level` applies here too. The more Stories, the higher it is.
- A cairn is an epic. Stories without an epic form a cairn when dependencies join them. The rest lie as loose stones.
- In a cairn, a Story lies above the ones it needs. Where that leaves a choice, finished ones lie lower, so
  the unfinished end up on top.
- A finished Story is a see-through stone with a thick outline, an unfinished one a see-through stone with a dotted outline.
- Stones rest on the ones below them and do not overlap on the land. A peak never hides its own cairns.
- Each peak has a numbered disc. A list in its own column gives number, name and "finished of all", equal to the map's counts.
- The same project gives the same land and cairns each time. A changed status can change the order in its own cairn and
  moves nothing else. **New land** and **New stones** make others, and the choice is kept for that project in that browser.
- A project without capabilities is one peak. A project without Stories says so, in the words the map uses.
- A Story that depends on itself, on a missing Story or in a circle is still drawn once, and the view opens.

## Not included

Trails, the eight sorts of stone, mist, and reading a stone: the other Stories. Until then all stones are plain blocks of one size.

## Named tests (planned)

- `web/tests/peaks-model.test.ts::every_delivery_story_is_one_stone`
- `web/tests/peaks-model.test.ts::peaks_match_the_map_clusters_and_counts`
- `web/tests/peaks-model.test.ts::cairns_are_epics_or_stories_joined_by_dependencies`
- `web/tests/peaks-model.test.ts::needed_stories_lie_lower_then_finished_ones`
- `web/tests/peaks-model.test.ts::circles_missing_and_self_dependencies_still_draw_once`
- `web/tests/peaks-land.test.ts::more_stories_make_a_higher_peak`
- `web/tests/peaks-land.test.ts::a_status_change_moves_no_other_cairn`
- `web/tests/peaks.spec.ts::peaks_opens_from_the_submenu_and_from_a_file`
- `web/tests/peaks.spec.ts::finished_and_unfinished_stones_differ_in_outline`
- `web/tests/peaks.spec.ts::new_land_and_new_stones_are_kept_for_the_project`
- `web/tests/peaks.spec.ts::projects_without_capabilities_or_stories_open`

## Owner check

In Safari, on a project with epics and one without: can you tell from the whole range which peak has the most left?
