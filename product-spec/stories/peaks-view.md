# Epic: see a project as cairns on mountain peaks

> Status: backlog
> Deps: [peaks-map](peaks-map.md), [peaks-read](peaks-read.md), [peaks-trails](peaks-trails.md), [peaks-stones](peaks-stones.md), [peaks-mist](peaks-mist.md), [peaks-themes](peaks-themes.md), [peaks-large-projects](peaks-large-projects.md)
> Release: R3
> Tags: epic, constellation, peaks

This is the parent of the seven Stories below. It is finished when they are, and Ryder has passed it on a real project.

## Owner intent

Ryder, 31 Dec 2026: "another visualization similar topo map theme, but this time rock carn's on a mountain top, simple line
drawings for the rocks, the peaks are the capabilities, and the carn the epic, the stones, the stories. transparent dotted
lines undone, transparent thicker outline done." Later the same day: "the carn's are good, like the unfinished being on top
of pile", and: "the constellation will need different visualization options to allow me to get to the forest, peaks or zen
garden view."

For every new view, the same day: "all the new views need to orbit around selected when user clicks a story"; "when i click on
a story, keep the relationships visible ... (also for all views)"; and "scale objects by the complexity / risk / effort, things
that are ginormous probably need to be broken down further. (also for all views)"

## Outcome

Someone opens a project as a mountain range and sees which capabilities are large, how much of each is built, and what is
still open on top of what is finished.

The reference is the mockup's [demo](../../wiki/themes/cairn-demo.html) and its [write-up](../../wiki/themes/cairn-view.md),
which holds the meaning of every mark and the measurements. The mockup is not product code.

## Rules for every Story here

- Peaks is an entry in the submenu under Constellation, at `#peaks` ([constellation-submenu](constellation-submenu.md)).
  The present map stays the first view.
- **It shares the forest's groundwork:** contour land, turning and zooming, the list beside the map, brackets, the folding
  key and the way large drawings are made. Those are built once, in the forest's Stories. A Story here holds only what differs.
- Thick outline means finished, dotted outline means not finished. No other mark on the land is dotted.
- The size of a stone shows how big its Story is. Once a project has its first size, an unfinished one without is marked.
- Ridges, the sort of a stone, the place of a peak, and the mist mean nothing, and the key says so.
- While a Story is selected, the view turns about it and its links stay drawn.
- Red, or the theme's attention color, is only for what is selected or pointed at.
- The view changes no Story, status or order. Every interaction answers within 60 ms.

## Stories

| Story | What a person gets | Needs |
|---|---|---|
| [Peaks and cairns](peaks-map.md) | the project as peaks, every Story a stone, finished or not | the forest's map, the submenu |
| [Reading a peak](peaks-read.md) | any stone or peak explained, a list that opens, and the way to the Story | peaks and cairns |
| [Trails](peaks-trails.md) | paths cut into the land, and the way to what a capability needs | peaks and cairns, reading |
| [Eight sorts of stone](peaks-stones.md) | slate, lava, cobble and five more, each as big as its Story | peaks and cairns |
| [Mist](peaks-mist.md) | clouds drifting between the peaks | peaks and cairns |
| [Themes](peaks-themes.md) | the peaks in any theme, light and dark | peaks and cairns, stones, trails, mist |
| [Large projects](peaks-large-projects.md) | no waiting, even with 1,500 Stories | everything above |

The first two make a useful view by themselves.

## Not included

Height or weather showing age, priority or effort; playing back how a cairn grew; changing a Story from this view.

## Value and risk

- **Who and when:** Ryder, looking at how much of a project is built. How often is not known.
- **Neighbour:** the forest. It uses the same land and Stories and shows what is held up. Peaks shows size and progress.
- **Simpler way to the same end:** a table of capabilities with finished and total counts.
- **Risk in one line:** the forest answers the same question, and one of the two is never opened.
- **Verdict:** build, on Ryder's ruling below.

## Approval

- 2026-12-31: Ryder approved the drawing step by step ("good, but more diversity…", "the carn's are good"). The mist came
  last and has had no reply.
- 2026-12-31: Ryder approved all seven Stories, to start when the forest's base is built
  (`question:peaks-view-first-build`, "All seven, after the forest's base"). That also settles that "peaks" means this view.
- The rules on turning, links and size came at about the same time. Their wording here is ours. All eight stay `backlog` until an
  independent assessment.

<!-- vizzer:evolution-answer:2ad0deaff2f7c63c59119b893759be5d1364cd1ac569dc0a9167bc1d51964686:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:peaks-view-first-build`
- **Answer ledger revision:** `40`
- **Question fingerprint:** `2ad0deaff2f7c63c59119b893759be5d1364cd1ac569dc0a9167bc1d51964686`
- **Accepted by:** owner at `2026-12-31T18:55:44Z`
- **Application state:** accepted; normative story/test integration pending

### Question

You asked to reach the forest, peaks and zen garden from the constellation. We read "peaks" as the mountain map with cairns, where each stone is a story. It now has an epic and seven draft stories. How much of it should be approved for building?

### Options considered

- **All seven, after the forest's base** (`all-after-forest`) — The full mockup: cairns, reading, trails, the eight sorts of stone, mist, themes and speed. It reuses the forest's land, turning and list, so it starts when those are built. The most work, decided before you have used the forest.
- **The first two, then decide** (`first-two`) — Peaks and cairns, and reading them, also after the forest's base. A usable view sooner, but with plain stones and no trails or mist until you say so.
- **Keep it as a mockup** (`keep-mockup`) — Nothing is built and Peaks stays out of the menu. The mockup still opens, with your projects as they were when it was last made.

### Recommendation at decision time

**all-after-forest** — Trails, varied stones and mist are what you asked for after seeing the first version, so a version without them would not be the view you liked. Building after the forest avoids making the same land twice.

### Owner answer

**All seven, after the forest's base (`all-after-forest`)** — The full mockup: cairns, reading, trails, the eight sorts of stone, mist, themes and speed. It reuses the forest's land, turning and list, so it starts when those are built. The most work, decided before you have used the forest.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

Once you use the forest it already tells you how much of each capability is built, or by "peaks" you meant something else.

### Evidence available when asked

- `product-spec/stories/peaks-view.md`
- `wiki/themes/cairn-view.md`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:2ad0deaff2f7c63c59119b893759be5d1364cd1ac569dc0a9167bc1d51964686:end -->

<!-- vizzer:evolution-answer:39646a81425eae63d2be64aa2248f24a0f603fc700948c646e8d2c7df0b4d45e:begin -->
## Evolution event — owner decision 2026-12-31

- **Question ID:** `question:push-peaks-drafts`
- **Answer ledger revision:** `41`
- **Question fingerprint:** `39646a81425eae63d2be64aa2248f24a0f603fc700948c646e8d2c7df0b4d45e`
- **Accepted by:** owner at `2026-12-31T18:55:44Z`
- **Application state:** accepted; normative story/test integration pending

### Question

The Peaks epic, its seven draft stories and the cairn map's write-up and demo exist only as files on this Mac, in the folder the live Vizzer runs from. May they go to GitHub on a branch of their own? The Vizzer repository is public.

### Options considered

- **Yes, push a branch and open a pull request** (`push-with-pr`) — Safe from being lost, and ready to merge once you approve Peaks. Your quoted words in the stories, and the demo with invented stories, become public.
- **No, keep them on this Mac** (`stay-local`) — Nothing becomes public. The files stay uncommitted in the live folder, where an update can stop on them; a copy of the stories is kept with the private mockup.

### Recommendation at decision time

**push-with-pr** — The forest's stories went the same way. A comparison with every real project, capability, epic and story title in the private mockup found none in these files, and they hold no licensed fonts.

### Owner answer

**Yes, push a branch and open a pull request (`push-with-pr`)** — Safe from being lost, and ready to merge once you approve Peaks. Your quoted words in the stories, and the demo with invented stories, become public.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

You do not want the wording of these drafts, or your quotes in them, to be public.

### Evidence available when asked

- `product-spec/stories/peaks-view.md`
- `wiki/themes/cairn-demo.html`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:39646a81425eae63d2be64aa2248f24a0f603fc700948c646e8d2c7df0b4d45e:end -->
