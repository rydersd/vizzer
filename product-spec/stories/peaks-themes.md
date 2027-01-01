# The peaks follow the theme

> Status: backlog
> Deps: [peaks-map](peaks-map.md), [peaks-stones](peaks-stones.md), [peaks-trails](peaks-trails.md), [peaks-mist](peaks-mist.md), [forest-themes](forest-themes.md)
> Release: R3
> Tags: constellation, peaks, appearance

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Intent

Use the peaks in the theme the rest of the page has, in light and dark.

## Acceptance

- The peaks use the page's Theme menu and the values the forest reads: paper, ink, grey text, attention color, fonts and
  line roughness. They add no values of their own.
- Mist is a little lighter than the land around it in light and in dark, and never brighter than the text.
- Thick and dotted outlines stay easy to tell apart in every built-in theme, without color.
- Text reaches a contrast of 4.5 to 1 in every built-in theme; ink and selected marks 3 to 1, also through mist.
- Changing the theme keeps the angle, the peak and the open Story.
- No generated page contains anything from a private theme.

## Named tests (planned)

- `web/tests/peaks-theme.test.ts::every_built_in_theme_has_readable_ink_mist_and_selection`
- `web/tests/peaks.spec.ts::theme_change_keeps_angle_peak_and_story`
- `web/tests/peaks.spec.ts::both_outlines_match_their_approved_pictures_in_light_and_dark`

## Owner check

The dark form has not been drawn yet and needs a mockup first.
