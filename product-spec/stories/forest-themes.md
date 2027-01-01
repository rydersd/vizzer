# The forest follows the theme

> Status: backlog
> Deps: [forest-map](forest-map.md), [local-themes-and-fonts](local-themes-and-fonts.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: "the forest adapts to the theme", and for the contours: "use a roughening effect similar to the line
weight difference" in the owner's reference books.

## Acceptance

- The forest uses the page's Theme menu and has none of its own. Every built-in theme and every private one works, and
  light and dark versions follow the theme's own setting.
- Paper, ink, grey text, rules and fonts are the theme's. What is selected uses the theme's attention color.
- Water takes the theme's bluest strong color. A theme without a blue uses its most saturated color. The attention color
  is never used for water. A theme with no other usable color gets water and leaves in ink.
- Each kind of tree has a natural leaf color, moved toward the nearest theme color. Color is never the only sign of a
  story's state: outline, fill and dots say it too.
- A theme can set how rough the lines are and how much of the leaf color it decides, beside the values it can already
  set for the map. Without them the built-in values apply. No generated page contains anything from a private theme.
- Text reaches a contrast of 4.5 to 1 in every built-in theme; ink, water and selected marks 3 to 1. Each is measured
  against what is behind it.
- Changing the theme keeps the angle, the grove and the open story.

## Not included

Changing the private themes themselves.

## Named tests (planned)

- `web/tests/forest-theme.test.ts::every_built_in_theme_has_readable_ink_water_and_selection`
- `web/tests/forest-theme.test.ts::water_is_blue_or_the_strongest_color`
- `web/tests/forest.spec.ts::theme_change_keeps_angle_grove_and_story`
- `tests/test_local_themes.py::test_private_forest_values_stay_out_of_every_page`
- `web/tests/forest-theme.test.ts::a_theme_without_usable_colors_falls_back_to_ink`
- `web/tests/forest-theme.test.ts::private_values_override_and_missing_ones_use_the_built_in`
- `web/tests/forest.spec.ts::states_can_be_told_apart_without_color`

## Test plan (RC, not automated)

With private themes installed, go through the whole Theme menu in light and dark, on one small and one large project.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
