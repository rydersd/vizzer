# Epic: see a project as a forest

> Status: building
> Deps: [forest-map](forest-map.md), [forest-turn-and-zoom](forest-turn-and-zoom.md), [forest-read-a-story](forest-read-a-story.md), [forest-key](forest-key.md), [forest-themes](forest-themes.md), [forest-water-and-wind](forest-water-and-wind.md), [forest-large-projects](forest-large-projects.md), [story-sizes](story-sizes.md)
> Release: R2
> Tags: constellation, forest, dependencies

## Owner intent

Ryder, 31 Dec 2026: "what would be interesting would be to see the cluster elements in flow diagrams / trees showing
dependencies to the capability, rather than a kind of random grouping show it as the capability on the bottom, and then
the dependencies that build it as a tree (as a kind of forest sim)". And: "forrest should see which trees leaves are
sparse (dependencies not met)", "the leaves are the stories", "this view type should avail to all projects".

## Who uses it

The owner, when choosing what to work on or checking how a project stands. On the present map the place of a cluster
means nothing, and waiting stories have to be looked up one by one. In the forest a bare grove shows at a glance where
work is held up. Expected use: weekly, and daily in a project with many dependencies.

## What it is

One more view in the constellation page, beside the map. Each cluster of the map, mostly a capability, is a grove, each
epic a tree and each story a leaf, on land that can be turned and tilted. [The approved mockup and its
decisions](../../wiki/themes/forest-view.md) are the reference for how it looks.

## Children

| Story | What the owner can do when it ships |
| --- | --- |
| [forest-map](forest-map.md) | open the forest for any project and see what is finished, open and waiting |
| [forest-turn-and-zoom](forest-turn-and-zoom.md) | turn, tilt and zoom the land, and go into a grove (three Stories) |
| [forest-read-a-story](forest-read-a-story.md) | point at a leaf, see what it needs, and open the story (five Stories) |
| [forest-key](forest-key.md) | look up what the marks mean, then put the key away |
| [forest-themes](forest-themes.md) | see the forest in any theme |
| [forest-water-and-wind](forest-water-and-wind.md) | see rivers flow and leaves stir |
| [forest-large-projects](forest-large-projects.md) | use it on 1,500 stories without waiting |

The first is built first, together with [the submenu under Constellation](constellation-submenu.md). Key, themes, and
water and wind can follow in any order. The epic ships when every child has, and Ryder has passed it on a real project.

## Rulings that apply to every child

- "all using line art". Labels never sit on the contours: numbered discs on the land, names in the list.
- Red, or the theme's attention color, is only for what is selected, with the lines to what it needs.
- Kind of tree, shape of the land, rivers and wind carry no meaning. Ryder approved them as drawn. The key says so.
- "scale objects by the complexity / risk / effort, things that are ginormous probably need to be broken down further.
  (also for all views)": a leaf's size will show how big its story is. All views share one value for each story, from 1
  to 5 or unknown, and unknown looks unknown, not small. Ryder decided that a model estimates it for each
  unfinished story, that a size written by a person wins, and that estimates are marked as such
  (`question:where-story-sizes-come-from`). While a project has no size at all, every leaf has its kind's own size and
  the key says "sizes not recorded". From its first size on, a missing one is shown (`question:unknown-size-look`). [One
  shared Story for all views](story-sizes.md) brings the values. How the forest draws them needs a Story of its own.
- The present map stays. It is what opens the first time, and when nothing else is remembered. The forest is an
  addition.

## Not included

- Trees that grow as time is played back.
- Height of the land, or kind of tree, showing priority, age or effort. Effort shows in the size of a leaf, as ruled
  above.
- Changing a story from the forest. The story panel does that.
- The forest on the hub's own page, and the other two map mockups.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).

## Design

[The forest view](../../docs/superpowers/specs/2026-12-31-forest-view-design.md)
