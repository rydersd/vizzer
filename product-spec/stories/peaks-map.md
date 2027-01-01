# See a project as peaks and cairns

> Status: building
> Deps: [forest-map](forest-map.md), [constellation-submenu](constellation-submenu.md)
> Release: R3
> Tags: constellation, peaks

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Intent

Open Views → Constellation → Peaks and see how much of each capability is built and how much is left.

## Acceptance

- **Peaks** is an entry in [the submenu under Constellation](constellation-submenu.md), after the drawings that are there. It
  opens at `#peaks`, from the service and from a file. The hub's list of views does not change.
- Every delivery Story is one stone, once. References, documents and the map's added foundation nodes are not stones.
- Each cluster the project's map uses is one peak, with the same name, so `cluster_level` applies here too. On the same land,
  a peak with more Stories is higher than one with fewer.
- Inside a peak, a cairn is an epic, told apart by its id, because two epics can have the same title. Stories without an epic
  form a cairn when dependencies inside the peak join them. The rest lie as loose stones.
- In a cairn, a Story's stone lies higher than those of the Stories it needs there. In a wide course that can be a small
  step, as in the mockup. Among those that may come next, finished ones are laid first and
  then by id, so the unfinished end up on top. A finished Story that needs an unfinished one still lies above it. A missing
  dependency and one on itself do not count. In a circle, the first Story in that order is laid first, and the rest still hold.
- A Story whose status counts as done is a see-through stone with a thick outline. Any other is a see-through stone with a
  dotted outline. Nothing else on the land is dotted.
- Each stone rests on the ground or on stones below it, and none floats. Cairns and loose stones stand clear of each other.
  A peak never hides its own cairns.
- The land is drawn as ink contours with uneven weight, lighter than a finished stone's outline, and hides what is behind it.
- Each peak has a numbered disc. A list in its own column gives number, name and "finished of all", counted from all
  delivery Stories whatever the filters show, and equal to the forest's. Stories without a capability form the last peak. The
  map never runs under the list. Text below names the peak with the most Stories left, the first in the list when
  equal, or says that everything is finished.
- The same project gives the same land and cairns each time. A changed status can change the order in its own cairn and
  moves nothing else. **New land** changes only the land and where the peaks stand on it. **New stones** changes only the
  stones and how each cairn is stacked; every cairn stays where it is. Both choices are kept for that project in that browser. Without browser storage the view still opens.
- A project without capabilities is one peak. A project without Stories says so, in the words the map uses. When filters leave
  nothing, the message is the map's own for that.
- A Story that depends on itself, on a missing Story or in a circle is still drawn once, and the view opens.
- When the selected item is not a delivery Story, the text says that it is not on a peak. Its panel stays open.
- On the 1,500-story test project, opening Peaks shows the list, the counts and the text within 60 ms, and the drawing
  follows. Leaving before it is drawn stops the work, and a resize meanwhile ends in the new size.
  [The Story about large projects](peaks-large-projects.md) holds the rest.

## Not included

Turning the view, trails, the eight sorts of stone, sizes, mist, and reading a stone: the other Stories. Until then all stones
are plain blocks. Lower ones are wider so that the cairn holds, which means nothing.

## Named tests

- `web/tests/peaks-model.test.ts::every_delivery_story_is_one_stone`
- `web/tests/peaks-model.test.ts::peaks_match_the_map_clusters_and_counts`
- `web/tests/peaks-model.test.ts::cairns_are_epics_or_stories_joined_by_dependencies`
- `web/tests/peaks-model.test.ts::needed_stories_lie_lower_then_finished_ones`
- `web/tests/peaks-model.test.ts::circles_missing_and_self_dependencies_still_draw_once`
- `web/tests/peaks-model.test.ts::the_peak_with_the_most_left_is_named`
- `web/tests/peaks-land.test.ts::more_stories_make_a_higher_peak`
- `web/tests/peaks-land.test.ts::every_stone_rests_and_cairns_stand_clear`
- `web/tests/peaks-land.test.ts::a_story_lies_higher_than_every_story_it_needs`
- `web/tests/peaks-land.test.ts::a_status_change_moves_no_other_stone`
- `web/tests/peaks-land.test.ts::new_land_and_new_stones_change_only_their_own`
- `web/tests/peaks.spec.ts::peaks_opens_from_the_submenu_and_from_a_file`
- `web/tests/peaks.spec.ts::finished_and_unfinished_stones_differ_in_outline`
- `web/tests/peaks.spec.ts::list_and_map_do_not_overlap`
- `web/tests/peaks.spec.ts::new_land_and_new_stones_are_kept_for_the_project`
- `web/tests/peaks.spec.ts::projects_without_capabilities_or_stories_open`
- `web/tests/peaks.spec.ts::filters_that_leave_nothing_say_so`
- `web/tests/peaks.spec.ts::peaks_opens_without_browser_storage`
- `web/tests/peaks.spec.ts::leaving_or_resizing_while_it_is_drawn`
- `web/tests/peaks.spec.ts::a_story_that_is_no_stone_says_so`
- `web/tests/constellation-perf.spec.ts::peaks_opens_with_list_and_counts_within_60ms`

## Owner check

In Safari, on a project with epics and one without: can you tell from the whole range which peak has the most left?

## Approval

- 2026-12-31: Ryder approved building it after the forest's base (`question:peaks-view-first-build`).
- 2027-01-01: Ryder approved publishing and merging it, and the next parts as they are done
  (`question:publish-peaks-first-view`).
- 2026-12-31: assessed by Codex, which did not write it: buildable as one piece, no question for Ryder, and several lines too
  loose to test. The wording above was tightened accordingly. What is new in it was decided here: the text below the map, the
  order by id, and what **New stones** leaves alone.
