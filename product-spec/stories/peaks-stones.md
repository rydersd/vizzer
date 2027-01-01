# Eight sorts of stone, each as big as its Story

> Status: backlog
> Deps: [peaks-map](peaks-map.md), [story-sizes](story-sizes.md)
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
- The size of a stone shows its Story's size: [one value from 1 to 5](story-sizes.md), or none, which all views share. It is read, never
  worked out here. Bigger means bigger for every sort, so a slab of size 2 never looks larger than a cobble of size 4.
- As long as a project has no size at all, every stone is bare and takes the room of a 3, and the key says "sizes not recorded".
- From the project's first size on, an unfinished stone without one takes the room of a 3 and has snow on top. The key explains
  the snow, and pointing at the stone says "size not recorded". A finished stone without a size takes the same room, bare.
- A Story of size 5 stands out in the whole range, and pointing at it says that it may need splitting.
- A cairn still holds: what is needed lies lower, whatever its size, and every stone rests on the ones below.

## To settle first

- The snow needs one more drawing: it has the same pale color as [the mist](peaks-mist.md), and the two must be told apart.
- With about 1,300 Stories neither the snow nor a size 5 stands out until one goes closer. The shared filter for size 5 finds
  them. Whether they can also stand out without it is open.

## Settled

- 2026-12-31: a model estimates each unfinished Story, and a size a person wrote wins (`question:where-story-sizes-come-from`).
- 2026-12-31: a missing size is marked "Once a project has its first size" (`question:unknown-size-look`). The question
  proposed snow for the peaks and linked its drawing. Scree at one side tangled with the next stone's outline, and an open
  outline looked like a stone behind another. Snow hid much of a finished slate's outline, but finished stones get none.

## Named tests (planned)

- `web/tests/peaks-stones.test.ts::a_cairn_has_one_main_sort_and_a_few_others`
- `web/tests/peaks-stones.test.ts::every_stone_rests_on_the_ones_below`
- `web/tests/peaks-stones.test.ts::sort_never_changes_with_status`
- `web/tests/peaks-stones.test.ts::a_bigger_story_is_a_bigger_stone_for_every_sort`
- `web/tests/peaks-stones.test.ts::cairns_hold_with_any_mix_of_sizes`
- `web/tests/peaks.spec.ts::snow_lies_only_on_unfinished_stones_without_a_size_once_a_project_has_sizes`
- `web/tests/peaks.spec.ts::without_any_sizes_every_stone_is_bare_and_the_key_says_so`
- `web/tests/peaks.spec.ts::unfinished_stones_are_outline_only_for_every_sort`

## Owner check

Inside a peak, can you tell slate, lava and cobble apart, and finished from unfinished on each?
