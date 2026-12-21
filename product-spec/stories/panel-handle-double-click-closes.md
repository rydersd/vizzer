# Double-click a grab handle to collapse its panel

> Status: specced
> Deps: [map-node-menu](map-node-menu.md)
> Release: R2
> Tags: constellation, detail-panel, chrome

## Owner intent

Ryder, 21 Dec 2026: "if i double tap on the grab handle, it should collapse the
view, just like the x in the upper right".

## Acceptance

- Double-clicking (or double-tapping) the detail panel's grab handle closes the
  panel exactly as the close button in its upper right does: selection cleared,
  map camera restored, focus back on the map.
- When the close button would not close the panel (an unsaved answer is open),
  the double-click does not close it either.
- Dragging the handle still resizes; a single click does nothing. The Home key
  on the handle still resets the panel to its default width (double-click used
  to do this).
- **Left list (owner 2026-12-21: "Both handles").** Double-clicking the left
  list's grab handle collapses the list; the map takes the freed width. A
  collapsed list leaves a slim strip at the left edge with a "Show list" button
  (keyboard reachable, labelled for screen readers); choosing it, or
  double-clicking the handle again, restores the list at its previous width.
  The collapsed state survives a reload in the same browser session, like the
  list's width. Home on the list's handle resets its width, as before.
- Collapsing and reopening stay inside the 60 ms interaction budget.

## Named tests (planned)

- `tests/test_render_constellation.py::test_double_click_on_panel_handle_closes_like_close_button`
- `tests/test_render_constellation.py::test_double_click_on_handle_keeps_panel_with_unsaved_answer`
- `tests/test_render_constellation.py::test_double_click_on_list_handle_collapses_and_show_list_restores_width`
- `tests/test_render_constellation.py::test_collapsed_list_survives_reload_in_session`

## Approval

- 2026-12-21: confirmed by Ryder in chat ("Both handles" when asked to approve
  the drafted Story and its scope).
