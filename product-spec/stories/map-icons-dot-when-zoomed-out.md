# Map indicator icons become dots when zoomed out

> Status: specced
> Deps: [constellation-theme-and-cluster-focus](constellation-theme-and-cluster-focus.md)
> Release: R2
> Tags: constellation, canvas, zoom

## Owner intent

Ryder, 21 Dec 2026: "i don't know if the icons make sense when zoomed out.
make sense as and indicator when zoomed in."

Ruling, 21 Dec 2026 15:48, in vizzer (question:map-icons-zoom): "Shrink each
to a small coloured dot" — "You still spot problem nodes from far out, with
less clutter than icons."

## Acceptance

- Every per-node indicator glyph on the map (test outcome badges such as ✓ R !
  ⚠ ½ ? ×, the reduced-motion state label, owner-question markers and their
  counts) draws as its glyph while the glyph fits at its natural size, that is
  while the canvas would not have to clamp its font to the minimum size.
- Below that zoom, each glyph draws instead as a small filled dot in the
  glyph's own colour, at the glyph's position, so problem nodes stay findable
  from far out. Two indicators on one node stay two dots, never merged.
- Zooming back in restores the glyphs. Node shapes, rings, labels and
  selection are unchanged at every zoom.
- The switch adds no measurable cost to a frame and keeps zoom inside the
  60 ms interaction budget.

## Named tests (planned)

- `tests/test_render_constellation.py::test_indicator_glyphs_draw_when_zoomed_in`
- `tests/test_render_constellation.py::test_indicator_glyphs_become_coloured_dots_when_zoomed_out`
- `tests/test_render_constellation.py::test_two_indicators_stay_two_dots_when_zoomed_out`

## Approval

- 2026-12-21 15:48: ruled by Ryder in vizzer (question:map-icons-zoom,
  "Shrink each to a small coloured dot").
