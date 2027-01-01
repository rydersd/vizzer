# See a project as a garden of islands and pebbles

> Status: idea
> Deps: [react-view-platform](react-view-platform.md), [story-sizes](story-sizes.md)
> Release: R3
> Tags: garden, views

Part of [the garden view](garden-view.md).

## Intent

Open Views → Constellation → Garden: sand and see the whole project from above, with nothing left out.

## Acceptance

- Every delivery Story appears exactly once: a finished one as a pebble, an unfinished one as an empty place with a dotted
  edge. An unfinished Story that waits on an unfinished one is fainter. Reference pages are not drawn.
- Each cluster the project's map uses is one island, with a number that matches a list of names and finished counts. Those
  counts equal the map's.
- An epic is one formation. Without epics, Stories joined by dependencies form one. The rest share one formation of loose pebbles.
- In a formation, what other Stories need is set first, then finished Stories, so unfinished work is at the open end.
- A pebble or empty place is as large as its Story is big, in the five steps [every view shares](story-sizes.md). Equal
  sizes cover equal areas, however long or round the pebble. The garden reads the shared size and never works one out for itself.
- While a project has no size at all, every pebble and empty place is whole and equally large, and the key says "sizes not recorded".
- From the project's first size on, a Story without one takes the room of a 3 and its text says "size not recorded". An unfinished
  one is also partly covered: sand has drifted over about a third of it, with raked ripples across the gap, so nobody can see
  how big it is or mistake it for a 3 beside it. A finished one stays whole, because finished Stories are not estimated.
- Finished and unfinished stay as easy to tell apart when nearly every size is missing.
- A Story of size 5 stands out in the whole garden, and its text says that it may need splitting.
- Which Story lies on which island, and where the islands lie, is worked out apart from the sand drawing. The
  line-drawn garden uses the same result, so both show one layout.
- Pebbles do not overlap, islands do not touch, and nothing lies outside the bed, from 1 Story to 1,327.
- A project with no groups is one island. A project with no Stories says so in words and draws no island.
- The garden opens from the submenu under Constellation and at `#garden`, from disk and from `vizzer serve`. Its title follows
  the other views. The submenu itself belongs to the Story `constellation-submenu`.

## Named tests (planned)

- `web/tests/garden-model.test.ts::every_delivery_story_appears_once_and_references_do_not`
- `web/tests/garden.spec.ts::island_counts_equal_the_map_clusters`
- `web/tests/garden.spec.ts::project_without_groups_is_one_island_and_empty_project_says_so`
- `web/tests/garden-layout.test.ts::formation_order_puts_needed_then_finished_first`
- `web/tests/garden-layout.test.ts::pebble_size_follows_the_shared_story_size`
- `web/tests/garden-stones.test.ts::unknown_size_is_covered_and_takes_the_room_of_a_three`
- `web/tests/garden-stones.test.ts::a_finished_story_without_a_size_stays_whole`
- `web/tests/garden-layout.test.ts::without_any_size_all_pebbles_are_whole_and_equal`
- `web/tests/garden-layout.test.ts::layout_needs_no_drawing_code`
- `web/tests/garden-layout.test.ts::nothing_overlaps_or_leaves_the_bed_across_many_seeds`
- `web/tests/garden.spec.ts::garden_opens_from_the_constellation_submenu_and_from_disk`
