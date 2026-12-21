# Named constellation themes

> Status: shipped
> Deps: [constellation-theme-and-cluster-focus](constellation-theme-and-cluster-focus.md), [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, constellation, appearance, accessibility

## Origin

IllTool 10dc5f012, 22ecdb12c, 8c0fcdfcc.

## Acceptance

- The title bar has one Theme selector: System, Light, Dark, Cyper, Rez and Orange.
  It replaces the sun, moon and computer buttons. The choice persists in the
  existing local `vizzer:color-mode` key; an unknown stored value means System.
- Cyper is green on black, Rez is cyan on dark blue, and Orange runs bright to
  dark orange on gray. All three dark themes define every palette token.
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

Read every state chip, the dossier and the Story reader in all named themes on
a light-appearance and a dark-appearance computer.

## Named tests

- `tests/test_constellation_appearance.py::test_named_themes_are_complete_and_keep_problems_outside_the_ramp`
- `tests/test_constellation_appearance.py::test_text_and_control_palette_contrast_across_gradient`
- `tests/test_constellation_appearance.py::test_theme_choice_persists_and_system_removes_override`

## Owner refinement — 2026-12-19

The green-on-black theme is now **Cyper**. The cyan-on-dark-blue film-interface
theme is **Rez**. The earlier Matrix preference migrates to Cyper. Cyper uses
chunkier monospaced type, a phosphor raster and intermittent glyph corruption
that resolves in place. Rez uses crisp cyan circuit-grid and reticle geometry.
Both use static CSS framing and cached canvas label geometry.

On a node hover or selection, the dependency readout shows shipped direct
prerequisites and unshipped direct dependents, an unshipped prerequisite by
name, unanswered owner questions and fresh active work. These are drawn from
hard edges and current work records. The readout survives theme switches and
is visible in both cinematic themes. Glitches pause outside Cyper, in hidden
tabs, with reduced motion or forced colours.

References: [Ash Thorp's Ender's Game concepts](https://www.altcinc.com/projects/endersgame.html)
and [Total Recall UI interview](https://motionographer.com/2012/08/06/total-recall-ui-in-depth-with-ash-thorp/).

Focused tests:
- `tests/test_constellation_appearance.py::test_fui_readout_uses_only_direct_hard_dependencies_and_escapes_labels`
- `tests/test_constellation_appearance.py::test_cyper_glitch_schedule_respects_theme_visibility_and_reduced_motion`

Owner check: select Cyper, hover a node with dependencies, open it and change
to Rez. Compare the readout with the dossier's underlying hard edges. Observe
one brief glitch in Cyper and enable reduced motion to suppress it.

Validation note: the existing physical keyboard-navigation smoke had a
timing-dependent boot timeout on main and four CI versions on the first theme
candidate. Its fixture had copied only the HTML although the renderer also
outputs the local editor assets. The corrected fixture writes the complete
rendered output and opens that page, retaining the same keyboard assertions.
The focused Chrome confirmation passed locally.

## Owner refinement — 2026-12-20: Slate

Ryder: "make a gray and bright yellow theme, with some bold use of yellow bars,
and inverted text. slate (blue gray)." The Theme selector gains **Slate**
after Orange: a blue-gray background, gray surfaces and bright yellow accents.
Title and section bars are solid yellow with dark (inverted) text at 7:1 or
better. Slate meets the same completeness and contrast tests as the other
named themes.

Focused test:
- `tests/test_constellation_appearance.py::test_slate_theme_uses_bold_yellow_bars_with_inverted_text`

## Owner refinement — 2026-12-21: Slate yellow is an accent

Ryder, on the solid yellow bars: "this was a lot of yellow in slate. the pink
doesn't fit. I was thinking more the yellow was used as an accent color." And
on the header question count: it "is illegible when not active".

This supersedes the 2026-12-20 solid bars. The title bar and section heads
keep Slate's gray surfaces; yellow appears as a rule under the title bar, an
edge on each section head, and the title text, never as a fill. Owner
questions in Slate use a warm orange that sits with the yellow while staying
outside the status ramp. The header question count stays readable when it has
nothing to show, in every theme: muted text, never faded by opacity.

Focused tests (replace the 2026-12-20 Slate test):
- `tests/test_constellation_appearance.py::test_slate_uses_yellow_as_an_accent_not_a_fill`
- `tests/test_constellation_appearance.py::test_slate_owner_questions_are_warm_orange_not_pink`
- `tests/test_constellation_appearance.py::test_inactive_question_count_stays_legible`
