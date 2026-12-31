# The forest view

**Brief:** A map where each capability is a grove, each epic a tree and each story a leaf. Mockup, approved 2026-12-31. The real view is planned in its Story.
**Tags:** map, dependencies, line art, prototype
**Created:** 2026-12-31 · **Updated:** 2026-12-31

[Open the demo](forest-demo.html). It uses invented stories and standard fonts.

## Motivation

On the present map, where a cluster sits means nothing. Ryder asked for "the capability on the bottom, and then the
dependencies that build it as a tree (as a kind of forest sim)", and to "see which trees leaves are sparse
(dependencies not met)".

## What each mark means

| Mark | Meaning |
|---|---|
| Grove, dashed edge, numbered disc | a capability; the number matches the list |
| Tree | an epic, or a set of stories joined by dependencies where there are no epics |
| Leaf with outline, veins and a transparent tint | a finished story |
| Leaf in outline only | an unfinished story with nothing in its way |
| Dotted bud on a dotted twig | a story waiting on an unfinished one, so the tree looks bare |
| Leaf further out on another leaf's twig | a story the inner one needs |
| Bracket beside the list | the capabilities the selected one needs. Solid arm: those stories are finished. Dashed arm: some are not |
| Hollow disc on the map | one of those capabilities |
| Kind of tree; height of the land; rivers; wind | **nothing.** Kinds are for variety, one per grove. The land is random, and rivers run down it past most of the willows |

## Decisions

| Asked for (Ryder, 2026-12-31) | What was drawn |
|---|---|
| "ginko, birch, oak", then "a couple of valley oaks, and a sycamore", "and an ash variant" | six kinds at first; willow made seven. Each round of eight groves has two of valley oak |
| "outlines for unfinished transparent fills for finished" | as in the table above |
| "groves could be laid out on a randomly generated topographic map, which can have the view orbited", "all using line art" | contours in ink that hide what is behind them; drag turns and tilts |
| "this view type should avail to all projects" | built from any project's graph. Projects without groups get one grove |
| labels should not "compete with the topology lines" | numbered discs on the map, names in a list |
| "the capabilities list shouldn't conflict with the background" | the list has its own column; the map stops at a rule |
| "simple bracket shapes showing where other dependencies are, displaying to the right of the list" | a ring, a spine and an arm to each needed capability |
| "legend avail on demand" and it should "visibly collapse into its trigger" | shown on the first visit for 9 seconds, then its leaves fly into the button and become its icon |
| topology lines with "a roughening effect similar to the line weight difference" in the references | each contour swells, thins, frays and sometimes gives out; every fifth is much heavier |
| "branching more accurate to the tree type" | see below |
| "add willows and slowly animating wireframe streams" | willow groves, and streams that always run downhill and pass the willows. The wire mesh was replaced the same day |
| "just draw the streams with dotted lines, sparse dots, create clean intersections (join at connections)" | one line of blue dots for each stream; a side stream bends into the main one and ends exactly on it. The single line was replaced the same day |
| "the rivers should have a few separate dot paths, and should have borders that define the mask for the topographic lines" | each river is a channel with a bank line on both sides. Contours and grove edges are cut exactly at the bank. Three paths of dots in the main river and two in side rivers, each at its own pace; they close up to one where the river is narrow on screen. Side rivers join at the first water they meet |
| "water dots shouldn't be aligned and they should have currents / eddies" | the dot paths were replaced by a current that carries each dot. It is fastest in mid-river and in the narrows, wanders from bank to bank, and turns back in small eddies inside bends and below each join. Dots keep a little apart and never form rows |
| "it should look more even" (the water), without being "super taxing" on the processor | dots are now placed by their distance on screen, one distance for all rivers, and a new one appears where the water is emptiest. At most about 1,500 dots |
| "orbit around selected when user clicks a story" | a click on a leaf selects it, and the land turns about it. Escape or a click on the ground lets go. A grove is entered by its number, or by its ground while nothing is selected |
| "when i click on a story, keep the relationships visible" | red lines to what the story needs, and thin ones in ink to what needs it, stay while turning, zooming and in another grove. A line that leaves the map says where it goes |
| "the forest adapts to the theme" | a theme menu and a light/dark button. Everything on the page takes the theme's colours and fonts; see below |
| "there is a slight wind shuffling the leaves" | leaves sway and flutter in gusts that cross the land, so one grove stirs after another. Willow and birch move most, valley oak least. Leaves hold still while one is being read, and when the system asks for reduced motion |

### What a theme sets

- **Paper, ink, grey text, rules, fonts:** the theme's own.
- **Red marks (what is selected):** the theme's red, or its attention colour where it has no red.
- **Water:** the theme's bluest strong colour. A theme with no blue uses its strongest colour, so Orange has orange rivers.
- **Leaves:** each kind keeps its natural colour, moved part or all of the way to the nearest theme colour.
- **Roughness of the lines:** set for each theme, from even lines (Cyber, Rez) to worn ones.

### How each kind branches

- **Oak:** the trunk divides at about half its height into wide, crooked limbs.
- **Valley oak:** divides lower, spreads wide, and the outer twigs hang.
- **Sycamore:** a second stem forks off low down; limbs bend slowly; bark in patches.
- **Ash:** limbs and leaves leave in opposite pairs, and tips turn up.
- **Ginkgo:** one straight stem, limbs in tiers, leaves on short spurs.
- **Birch:** a thin straight stem and fine branches that hang.
- **Willow:** a short trunk, a few arching limbs, and long fine withies that fall almost to the ground.

## Tried and set aside

- **Side view with a height scale.** It read well for a few capabilities, but had no depth and no room for many.
- **Capability names set on the map.** They fought with the contours.
- **The list laid over the map.** Unreadable as soon as the drawing passed under it.
- **Limbs drawn as jointed tubes.** They looked like pipes, and turned to dark blobs when faded. Each limb is now one shape.
- **Streams as a moving wire mesh with drawn banks.** Too much line beside the contours. Dots do the same job with less.
- **Streams as one line of dots without banks.** The contours either side still read through them, so the water had no shape.
- **Dots counted in lanes, three at most.** Wide rivers looked empty, and turning the view removed dots at one end only.
- **See-through contour ink.** It made a dark dot at every joint. Greys are now solid colours.

## Measured

Two runs on one Mac; the second, on a quieter machine, is shown first. At double resolution in headless Chrome, window 1680 × 1000. Safari was not measured.

| | 140 stories | 1,327 stories |
|---|---|---|
| Turning, middle frame | 16.7 ms | 16.7 ms |
| Turning, slowest 5% of frames | 16.7 ms (16.8) | 16.8 ms (33.3) |
| Building the forest, before streams | 29 ms (47) | 190 ms (194), over the 60 ms rule |
| Building the forest, with rivers and banks (one run, middle of five builds) | 62 ms, over the 60 ms rule | 290 ms, over the 60 ms rule |

With rivers and banks, turning 140 stories is unchanged. With 1,327 stories the middle frame is still 16.7 ms, but the slowest 5% take
33.4 ms (two runs), so some frames are missed. Moving the water took 0.1 to 0.2 ms a frame before dots followed a
current; with the current it takes 0.1 to 0.8 ms on a busy machine (one run). It
stands still when the system asks for reduced motion.

With the wind blowing and the map at rest, 140 and 1,327 stories both run at 16.7 ms a frame, slowest 5% included (one run). The leaves
are redrawn 30 times a second, at 0.2 and 1.8 ms each time. Changing theme takes about 17 ms, or up to 214 ms (140 stories) and
300 ms (1,327) when the new theme has another line roughness, because the ground is drawn again. That is over the 60 ms rule.

Water after 50 simulated seconds, in five projects, whole and inside a grove (one run): at most 0.8% of it was further than 1.5
dot distances from a dot. Moving it takes 0.1 to 0.5 ms a frame for a whole forest and up to 3 ms inside a grove (slowest 5%: 5 ms), more than
before because more dots are drawn. Frames were not timed again.

A selected leaf stays in place within 0.01 px in all 12 projects while dragging, with arrow keys, and from above and the side. Selecting
takes under 1 ms, and drawing one step of a turn 18 ms with 1,327 stories, the same as without a selection (busy machine).

Reading a leaf took under 1 ms. The slowest click on a capability took 23 to 45 ms, before its half-second flight.

## Open

- Height of the land, kind of tree, streams and wind carry no meaning yet, which sits badly with the rule against meaningless decoration.
  Height could show priority, age or effort.
- With 25 capabilities the list scrolls in windows lower than about 980 px, and arms to rows out of sight are not drawn.
- The [epic](../../product-spec/stories/forest-view.md) lists the Stories that make it a real view.

## Rebuilding the demo

`python3 build_forest_demo.py path/to/template.html` in this folder. It has Vizzer's built-in themes only. The template with real data stays private.

## See also

- [Vizzer wiki](../index.md)
