# See a project as islands of stones, in ink

> Status: backlog
> Deps: [constellation-submenu](constellation-submenu.md), [garden-islands-and-pebbles](garden-islands-and-pebbles.md), [forest-themes](forest-themes.md), [story-sizes](story-sizes.md)
> Release: R3
> Tags: garden, views, appearance

Part of [the line-drawn garden](garden-line-view.md), which holds the rules that apply here.

## Intent

See the whole project from above, and which capabilities are far along.

## Acceptance

- Every delivery Story is one stone, once: thick outline when finished, dotted when not. Each cluster the map uses is one
  island, with a number that matches the list and counts equal to the map's.
- Rings around an island are raked clockwise from its number for the share that is finished. The rest is loose dots.
- An epic, or a set of Stories joined by dependencies, lies on one patch of moss. Other Stories are single stones.
- The rake lies at the capability with the most left, and the text names it. When every Story is finished the text says so.
- A stone's size shows its Story's size, by the rules [every view shares](story-sizes.md). The mark for an unfinished
  Story without a size, once the project has its first size, is two raked lines across the stone instead of snow. In the mockup, larger means "needed by
  more Stories". That gives way: the number that need a Story is read as text.
- Stones do not overlap, islands do not touch, and nothing lies outside the garden.
- It follows the page's theme with the values the forest reads. Text keeps 4.5:1 contrast, and finished and unfinished
  differ without color, in light and dark.
- A project without capabilities is one island. A project without Stories says so, in the words the map uses.

## Named tests (planned)

- `web/tests/garden-line.test.ts::every_delivery_story_is_one_stone_and_counts_equal_the_map`
- `web/tests/garden-line.test.ts::rings_are_raked_for_the_finished_share_at_0_half_and_1`
- `web/tests/garden-line.test.ts::moss_holds_an_epic_or_linked_stories`
- `web/tests/garden-line.test.ts::rake_lies_where_most_is_left`
- `web/tests/garden-line.test.ts::nothing_overlaps_or_leaves_the_garden`
- `web/tests/garden-line.spec.ts::opens_from_the_submenu_and_from_a_file`
- `web/tests/garden-line.spec.ts::outlines_and_text_are_readable_in_every_built_in_theme`

## Owner check

Beside the sand garden, on the same project: is it clear at once which garden this is, and what the moss and rings say? The dark
form has not been drawn yet and needs a mockup first.
