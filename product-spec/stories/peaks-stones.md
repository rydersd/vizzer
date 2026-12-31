# Eight sorts of stone, each as big as its Story

> Status: backlog
> Deps: [peaks-map](peaks-map.md)
> Release: R3
> Tags: constellation, peaks, appearance

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Owner intent

Ryder, 31 Dec 2026: "carns should have varaiety to the stones, some flatter, some rockier...", then: "good, but more
diversity, some need to be more flat like slate, maybe some more porus like volcanic."

For all views: "scale objects by the complexity / risk / effort, things that are ginormous probably need to be broken down
further. (also for all views)"

## Acceptance

- The sorts are slab, block, tilted wedge, boulder, notched crag, thin wide slate, lumpy lava with open pores, and smooth cobble.
- Each cairn has one main sort and a few others, so neighbouring cairns look different.
- Stones settle on the ones below, so courses come out uneven and nothing floats.
- The outline says finished or not for every sort. An unfinished stone has no pores or creases, only its dotted outline.
- The sort of a stone follows from the project and the choice of stones, never from its Story. A changed status keeps it.
- The size of a stone shows its Story's size: one value from 1 to 5, or unknown, which all views share. It is read, never
  worked out here. Bigger means bigger for every sort, so a slab of size 2 never looks larger than a cobble of size 4.
- A stone of unknown size looks unknown, not small and not middling, and pointing at it says "size not recorded".
- A Story of size 5 stands out in the whole range, and pointing at it says that it may need splitting.
- A cairn still holds: what is needed lies lower, whatever its size, and every stone rests on the ones below.

## To settle first

- Where sizes come from: `question:where-story-sizes-come-from`. Until there are any, every stone has the unknown look.
- The unknown look needs a mockup. In the mockup, stone sizes are chance, and dots already mean "not finished".

## Named tests (planned)

- `web/tests/peaks-stones.test.ts::a_cairn_has_one_main_sort_and_a_few_others`
- `web/tests/peaks-stones.test.ts::every_stone_rests_on_the_ones_below`
- `web/tests/peaks-stones.test.ts::sort_never_changes_with_status`
- `web/tests/peaks-stones.test.ts::a_bigger_story_is_a_bigger_stone_for_every_sort`
- `web/tests/peaks-stones.test.ts::cairns_hold_with_any_mix_of_sizes`
- `web/tests/peaks.spec.ts::unknown_size_looks_and_reads_as_unknown`
- `web/tests/peaks.spec.ts::unfinished_stones_are_outline_only_for_every_sort`

## Owner check

Inside a peak, can you tell slate, lava and cobble apart, and finished from unfinished on each?
