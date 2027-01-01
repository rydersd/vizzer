# The garden view

**Brief:** A raked sand garden seen from straight above: each capability is an island, each epic a formation and each story a pebble. Mockup only, not a Vizzer view; Ryder approved the [epic and its first seven Stories](../../product-spec/stories/garden-view.md) on 2026-12-31.
**Tags:** map, dependencies, zen garden, chance, prototype
**Created:** 2026-12-31 · **Updated:** 2026-12-31

[Open the demo](garden-demo.html). It uses two invented projects and standard fonts.

## Motivation

A third look, after the forest and the cairns. Ryder, 2026-12-31: "an overhead zen garden
type view, do some research and think about how we could randomize this and have organized pebble formations within the zen
garden depicting the project", then "get creative, be awesome".

## The idea

**The pebbles show the work. The sand shows how the work hangs together. Chance decides only what means nothing.**

| Mark | Meaning |
|---|---|
| Island, numbered disc | a capability; the number matches the list |
| Formation | an epic, or stories joined by dependencies. Stories with neither share one formation |
| Pebble | a finished story |
| Empty place with a dotted edge | an unfinished story; fainter when it waits on another |
| Larger pebble or place | more stories need it, in the mockup. A real view shows how big the story is instead |
| Order within a formation | what others need is set first, then finished stories. Work still to do is at the open end |
| How far the rings are raked, clockwise from the number | the share of the capability that is finished. The rest is dots |
| Number of rings | two, and one more for each capability that needs this one, up to seven |
| Straight, still sand | nothing near waits on another story |
| Rough sand | a larger share of the nearest capability waits on other stories |
| Moss | every story in the capability is finished |
| Red stepping stones, when you point at an island | the walk to a capability it needs. Solid edge: those stories are finished. Dotted edge: some are not |
| Lines, when you choose a pebble | red to what it needs, black to what needs it; dashed while the needed one is unfinished |
| Shape of a formation; colour of a pebble; place of an island | nothing |

## What the research gave

| Found | Used for |
|---|---|
| The empty space at Ryōan-ji is structured: a 2002 study in Nature found that it lines up with the temple hall, and that random rearrangements of the rocks lose this | arrangements are not merely random; they are scored on their empty space |
| Raked patterns have names and moods: straight lines and ripples for still water, others for swell and rough sea. Sources disagree on some names | still sand against rough sand |
| The Sakuteiki, an 11th-century garden book, says to lay the stones out, compare them, then set them one by one, and to "follow the request of the stone" | what the others need is set first, and is larger |
| Work on computer-made pebble mosaics turns pebbles along the line of the drawing | pebbles face along their formation |

Sources: Van Tonder, Lyons and Ejima, "Visual structure of a Japanese Zen garden", Nature 419 (2002), nature.com/articles/419359a;
karesansui.net/324 and wacrafts.com on sand patterns; Sakuteiki, translated by Takei and Keane (2001), quoted on Robert Ketchell's blog;
Doyle and others, "Automated pebble mosaic stylization of images" (2019), arxiv.org/abs/1902.02806. Search summaries were read, not the full papers.

## How chance works

1. **Formations.** Eleven shapes: spiral, open circle, rings, sunflower, crescent, shell, stream, lattice, whirl, turtle and
   small group. The number of stories decides which ones fit; chance picks one. An island does not repeat a shape while others fit.
2. **Pebbles.** Nine sorts of stone since the third round. Each formation has a main sort, a second one and a few strays.
3. **Places.** 26 to 60 arrangements are drawn up at random and the best is kept: the largest quiet space, islands near what they
   need, nothing in a row, no large island in the dead centre.
4. **Two numbers make a garden.** They are in the page's address, so the same numbers give the same garden in any window, and
   the browser's Back button returns to the last one. **New garden** changes both; **New formations** changes the pebbles, and
   islands may move because their outlines change.

## Decisions not in the request

- **Two finishes.** Sand, with light and shadow, is shown first; ink matches the forest and the cairns.
- **Finished pebbles are solid**, not see-through as in the cairns: nothing overlaps from above, and solid against empty reads from further off.
- **The view stays overhead.** Since the fourth round it turns, but does not tilt.
- **The garden is raked as it opens**, in about two seconds. It can be used meanwhile, and appears at once when the system asks for reduced motion.

## Second round, same day

Ryder: "good, more sand particles."

- **About three times as many grains**, from fine dust to coarse grains with their own light and shadow.
- **Grains lie over the furrows**, not only under them, so the raking looks made of sand.
- **Finer grain in crowded gardens**, so it does not compete with small pebbles.
- **The dots for "not raked yet" lie on top of the grain**, because they carry meaning. The ink finish has no grain.

## Third round, same day

Ryder: "the stones are too perfect, add a little bit of noise to them and variety, otherwise it's good."

- **Uneven outlines:** long, chunky, heavier at one end, dented, and about half with sides worn flat.
- **Nine sorts of stone**, three of them new: ochre, green schist and pale flecked. Each stone's colour is a little off its sort's.
- **Weathering:** blotches, pits and scuffs in sand, small nicks in ink. Stones only a few pixels wide go without.
- Places and formations did not change.

## Fourth round, same day

Ryder's rules for every view, passed on by another session: "all the new views need to orbit around selected when user clicks a story"
and "when i click on a story, keep the relationships visible".

- **Clicking a pebble chooses it, from any distance, and does not move the view.** It used to go closer. A group's sand, number or name
  goes closer now, or a double click on a pebble.
- **Dragging turns the garden about the chosen pebble**, or about its middle. Shift and drag moves it, as in the forest.
- **The lamp stays still and the garden turns under it.** Turning a finished picture would turn its shadows too, and from the far side
  pebbles would look like dents. The furrows' dark and pale sides are separate layers, shifted for the light at each step, and every
  stone is lit afresh.
- **Links of the chosen pebble stay drawn** in both directions. One that leaves the view names its other end at the edge.
- **Size by effort is drawn, but only for invented stories.** Ryder also wants objects scaled by "complexity / risk / effort". Almost no
  story recorded it, so real projects still sized pebbles by how many stories need them. A private sheet shows sizes 1 to 5 and the look
  proposed for an unrecorded one: sand has drifted over about a third of the pebble. A first try hid nearly half, and the pebbles looked like
  broken shells. With 1,300 stories the drift cannot be seen until you go closer.
- **Settled afterwards:** [every view knows how big a story is](../../product-spec/stories/story-sizes.md). Sizes are written by people or
  estimated by a model, and a missing one is marked only once a project has its first size. The private mockup
  now reads them.

## Measured

One Mac, headless Chrome, window 1680 × 1000. Safari was not measured.

| | 140 stories | 1,327 stories |
|---|---|---|
| Building the garden (several runs) | 49 to 98 ms, over the 60 ms rule | 236 to 460 ms, over the 60 ms rule |
| Painting it in sand at double resolution, with grain and weathering (one run, the last three of five paintings) | 180 to 200 ms, over the 60 ms rule | 266 to 326 ms, over the 60 ms rule |
| Making the grain, once when the page opens (one run, four times) | 173 to 195 ms | 173 to 189 ms |
| Moving it, each frame at double resolution (two runs) | 2 to 3 ms | 2 to 3 ms |
| Turning about the story with most links, double resolution (one run of 90 steps, whole garden and close up): time between frames | median 17 ms, longest 23 ms | median 17 ms, longest 26 ms |
| Pointing at a pebble, clicking an island (one run) | under 5 ms | under 5 ms |

72 gardens from all 14 projects, real and invented: no story lost, no pebbles overlapping, no islands touching, nothing outside the bed.

## Open

- **Places are not remembered.** Finishing one story moved islands by up to 9 pixels in one project. A larger change could pick
  another arrangement. A real view would have to store the places.
- Building and painting could move off the main thread.
- In the largest project pebbles are 7 to 8 pixels wide until you go closer.
- A project without capabilities is one island in a large bed.
- Making it a real view needs the epic's Stories assessed, and a design first.

## Rebuilding the demo

`python3 build_garden_demo.py path/to/template.html` in this folder. The template and the page with real data stay private.

## See also

- [The epic](../../product-spec/stories/garden-view.md) · the forest view, in `forest-view.md` in this folder once its branch is merged
