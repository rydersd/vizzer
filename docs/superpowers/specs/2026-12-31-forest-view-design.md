# The forest view: design

**Status:** approved by Ryder 2026-12-31 (`question:forest-stories-approval`) · **Date:** 2026-12-31
**Work:** [epic and Stories](../../../product-spec/stories/forest-view.md) · **Look:** [approved mockup](../../../wiki/themes/forest-view.md)

## Why

The map groups stories, but where a group sits says nothing, and it does not show where work is held up. The forest puts
the capability at the ground, its stories above it as leaves, and shows waiting stories as bare twigs.

## Goals

- Any project can be opened as a forest, without settings.
- The look Ryder approved, in every theme.
- Within the 60 ms rule on 1,500 stories.

**Not goals:** replacing the map, editing in the forest, playback over time.
**It fails if** it looks good but does not show which capability is held up, or if it makes the constellation page slower.

## Approaches

1. **One more view in the constellation page (recommended).** It shares the page's stories, filters, themes and story
   panel. The cost is a larger page, so the forest is built as its own part and does no work until it is opened.
2. **A page of its own, like the change radar.** Small and separate, but it would need its own Theme menu, filters and
   story panel, and clicking a leaf would leave the forest.
3. **Another way to draw the present map.** It would share the most, but the map's layout and pointer code assume a ball
of clusters. Changing both at once puts the map at risk.

## Design

- **Where:** `web/src/views/constellation/forest/`. The forest is an entry in
  [the submenu under Constellation](../../../product-spec/stories/constellation-submenu.md), which Ryder asked for on
  2026-12-31. `#forest` is its address. The hub's list does not change: it keeps one Constellation link for each
  project.
- **Parts**, each testable without the others:
  - *model*: stories to groves, trees and leaves, with their state. Plain data in and out.
  - *land*: heights, rivers and contours from the model and a seed.
  - *trees*: limbs and leaves by kind, from the model and a seed.
  - *drawing*: canvas, camera and what hides what. As in the map, drawing stays outside React.
  - *theme*: reads the page's color and font values once per change.
  - *view*: list, brackets, key and buttons, in React.
- **Kept apart from the trees:** land and contours, camera, numbered list, key, and the background worker know nothing
  about trees or leaves, so another drawing could use them. Drafts for Peaks plan to. Nothing is built for Peaks here.
- **Turning** is the camera's own part. It takes a point to turn about, and shifts the view by what the turn would have
  moved that point, so the point stays where it is. The forest gives it the selected leaf. Another drawing gives it its
  own.
- **Size of a story:** the model carries one value for each story, from 1 to 5 or unknown, and the trees read it. It is
  unknown for all until the shared story that brings the estimates ships. While a project has none, nothing marks them
  as missing (`question:where-story-sizes-come-from`, `question:unknown-size-look`).
- **Speed:** land and trees are made in a background worker that starts from the page's own text, because a page opened
  from a file cannot load a worker file. If the browser refuses the worker, the same work runs in short pieces.
- **Seeds:** the project's id, unless the owner chose New land or New trees. The place of a grove depends on the
  groves and their sizes, never on a status.
- **Themes:** two new optional values, `--map-line-roughness` and `--map-leaf-share`, beside the `--map-*` values that
  private themes already have (listed in the README).
- **From the mockup:** drawing and growth rules are carried over with tests. It is one long script and is not copied as
  it is.

## Order

1. forest-map · 2. turn · 3. zoom · 4. enter a grove · 5. point at a leaf · 6. select a story · 7. what a grove needs ·
8. filters · 9. list of stories · 10. large projects · 11. themes · 12. water and wind · 13. key.
One pull request each. The first also builds the submenu. Water stands still until step 12, and the theme colors
of step 1 are paper, ink and attention only. Steps 2 to 4 were one Story and 5 to 9 another, until Ryder had them split
(`question:forest-story-splits`).

## Testing

- The new browser tests join `test:parity` in `web/package.json`, which local CI runs. A new file there is not found by itself.
- Speed tests are not part of local CI, because other work on the machine changes the result. Each pull request runs its
  own alone and shows the numbers, the first opening included.
- The model is built from all stories of the page, not from the filtered list the other views get. Filters only fade.

## Decided here, not by Ryder

- Groves are the map's clusters, so the two views agree. The mockup had its own rule.
- Filters fade leaves instead of removing them, unlike on the map, because a leaf that disappears looks like a story
  that does not exist.
- The seven kinds of tree, the land, the rivers and the wind have no meaning, and the key says so.
- New land and New trees stay, and are remembered.

## Risks

- **It drifts from the approved look while being rebuilt.** Each pull request shows the same project in the mockup and
  in the view, side by side.
- **Adding a story moves the groves.** Sizes change the layout. If it bothers in use, places can be remembered; it is
  not planned.
- **A worker started from page text is refused by a stricter browser setting.** The short pieces are tested as well.
