# Named constellation themes

> Status: in review
> Deps: [constellation-theme-and-cluster-focus](constellation-theme-and-cluster-focus.md), [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, constellation, appearance, accessibility

## Origin

IllTool 10dc5f012, 22ecdb12c, 8c0fcdfcc.

## Acceptance

- The title bar has one Theme selector: System, Light, Dark, Matrix and Orange.
  It replaces the sun, moon and computer buttons. The choice persists in the
  existing local `vizzer:color-mode` key; an unknown stored value means System.
- Matrix is green on black. Orange runs bright to dark orange on gray. Both are
  dark themes and define every palette token.
- Text and state colors keep 4.5:1 contrast on every surface and across the sky
  gradient; control borders keep 3:1. IllTool's dimmest values were lifted to
  meet this existing Vizzer bar.
- Ordinary states stay distinguishable from each other. Bug gaps, conflicts and
  owner overrides keep a hue outside the theme's ramp.

## Not included

Model identity colors in session history stay fixed, because their hue carries
meaning. IllTool's review-sheet styling waits for
[review-sheet intake](intake-review-sheets.md).

## Test plan (RC)

Read every state chip, the dossier and the Story reader in both named themes on
a light-appearance and a dark-appearance computer.

## Named tests

- `tests/test_constellation_appearance.py::test_named_themes_are_complete_and_keep_problems_outside_the_ramp`
- `tests/test_constellation_appearance.py::test_text_and_control_palette_contrast_across_gradient`
- `tests/test_constellation_appearance.py::test_theme_choice_persists_and_system_removes_override`
