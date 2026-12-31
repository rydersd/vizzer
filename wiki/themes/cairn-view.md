# The cairn view

**Brief:** A map where each capability is a mountain peak, each epic a cairn on it and each story a stone. Mockup only, not a Vizzer view.
**Tags:** map, dependencies, line art, prototype
**Created:** 2026-12-31 · **Updated:** 2026-12-31

[Open the demo](cairn-demo.html). It uses invented stories and standard fonts.

## Motivation

A second look on the same map as [the forest view](forest-view.md). Ryder, 2026-12-31: "similar topo map theme, but this
time rock carn's on a mountain top, simple line drawings for the rocks, the peaks are the capabilities, and the carn the
epic, the stones, the stories. transparent dotted lines undone, transparent thicker outline done."

## What each mark means

| Mark | Meaning |
|---|---|
| Peak, numbered disc | a capability; the number matches the list |
| Height of the peak | the number of stories in it |
| Cairn | an epic, or a set of stories joined by dependencies where there are no epics |
| Loose stone | a story with no epic and no dependency inside its capability |
| See-through stone, thick outline | a finished story |
| See-through stone, dotted outline | an unfinished story |
| Lower in the cairn | what the stones above need; after that, finished stones come first |
| Thick stone above dotted ones | a finished story that needs an unfinished one |
| Trail between peaks or cairns | they are neighbours; every peak and every cairn of two or more stones can be reached |
| Red stone | the selected story; the map turns about it, and it keeps its place |
| Red line from it, ending in a dot | a story it needs |
| Thinner black line | a story that needs it |
| Dashed line, red or black | the needed story is not finished |
| Name at the edge of the picture | where a line goes that leaves it; the number is the peak |
| Red trail, when you point at a peak | the way to a capability it needs. Solid: those stories are finished. Dashed: some are not |
| Bracket beside the list | the capabilities the selected one needs, as in the forest |
| Ridges, sort and size of a stone, place of a peak | nothing |

## Second round, same day

Ryder: "carns should have varaiety to the stones, some flatter, some rockier... and there should be hiking trails between
them. paths' cutting into the topology."

- **Five sorts of stone** (eight since the third round): flat slab, block, tilted wedge, round boulder, notched crag. Each cairn has its own mix, and
  stones settle on the ones below, so courses come out uneven.
- **Trails are dug into the land:** each has a level bed below the old ground with short steep banks, so the contours bend
  and stop at it. Close up, ticks mark the bank, as on a printed map.
- **Trails wind** because steep steps cost more than long ones. They join older trails where they can.
- **A dependency walks the existing trails**, and gets a new one only where that would be a long way round.

## Third round, same day

Ryder: "good, but more diversity, some need to be more flat like slate, maybe some more porus like volcanic."

- **Eight sorts of stone.** Added: thin, wide slate; lumpy lava with open pores; smooth cobble.
- **Each cairn has one main sort** and a few others, so neighbouring cairns look different from each other.
- **Unfinished lava keeps its lumpy outline** but shows no pores, because unfinished stones are outline only.

## Fourth round, same day

Ryder: "one more thing for the carns, have misty clouds floating through the peaks."

- **Banks of pale mist drift slowly at mid-slope.** Nearer peaks stand in front of them, farther ones fade behind.
- **Mist means nothing.** It is there because it was asked for.
- **It thins out over a cairn behind it**, to about a quarter of its strength, so done and not done can still be told apart.
- **None in front of the peak you are in, and none from straight above.** The **Mist** button turns it off. It stands still when
  the system asks for reduced motion.
- **How it is drawn:** the map is painted in six layers from far to near, and the mist moves between them. Only the mist is moved, so the
  map is not redrawn while you look at it.

## Fifth round, same day

Ryder, for all new views: "all the new views need to orbit around selected when user clicks a story", and "when i click on a story,
keep the relationships visible".

- **Clicking a stone selects it and does not move the map.** Before, a click on a stone went into its peak; now the peak's
  ground, its number or the list does that.
- **Dragging, the arrow keys, From above and From the side turn about the selected stone.** It keeps its place and size.
- **With nothing selected the map turns about its own centre.** Inside a peak that is the peak; before, it swung away.
- **Links in both directions stay drawn** while the map turns and zooms, and a line that leaves the picture names its other end.
  They look as in the forest, and going into another peak keeps the story and its links.
- **Escape lets go of the story first,** and leaves the peak the second time.

Stone sizes are still chance here. In the real view they will show how big a story is
([the Story](../../product-spec/stories/peaks-stones.md)), and unknown sizes need a look of their own.

## Decisions not in the request

- **Dots mean "not done" and nothing else on the map.** The forest's dotted low contours, dashed edges and streams were left out.
- **Waiting stories are dotted like other unfinished ones.** The line of text says when a story waits on another.
- **Contours are lighter than in the forest**, so the thick outlines stay the heaviest marks on the land.
- **A peak never hides its own cairns.** A nearer peak can; turn the map.
- **No tint.** Red marks the selected stone or peak.

## Tried and set aside

- **Rounded hills.** They read as beehives. Peaks now have concave sides and ridges.
- **Ridges running off the sheet.** They made spikes along its edge; the land now settles before it.
- **A trail for every dependency.** They ran side by side and hid the land.

## Measured

One Mac under heavy load from other work, headless Chrome at double resolution, window 1680 × 1000. Two runs with
trails; the later is shown first. Safari was not measured.

| | 140 stories | 1,327 stories |
|---|---|---|
| Turning, middle frame | 16.7 ms (16.7) | 33.2 ms (16.7) |
| Building the map | 84 ms (95), over the 60 ms rule | 408 ms (437), over the 60 ms rule |

After the third round, one run on a busier Mac: turning 16.7 ms and 33.4 ms, building 129 ms and 567 ms. How much of the
extra building time comes from the new stones was not separated from the load.

With mist, one run: frames stay at 16.7 ms at rest in both projects, and turning is the same with mist on and off (16.7 ms and 33.3 ms).

Before trails, building took 15 ms and 54 ms. Finding the trails is nearly all of the difference.

## Open

- Building runs when a project is chosen or new land or stones are asked for. It could move off the main thread.
- Where loose stones are crowded, some trails still pass under one.
- A project with few epics shows mostly loose stones.
- In the largest project stones are a few pixels wide until you go into a peak.
- Making it a real view: [the epic](../../product-spec/stories/peaks-view.md) and its seven Stories are approved, to start after the
  forest's base. In the menu the view is called Peaks.

## Rebuilding the demo

`python3 build_cairn_demo.py path/to/template.html` in this folder. The template and the page with real data stay private.

## See also

- [The forest view](forest-view.md)
