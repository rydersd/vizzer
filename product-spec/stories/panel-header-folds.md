# The story panel's header folds as you scroll

> Status: shipped
> Deps: []
> Release: R1
> Tags: constellation, dossier

## Origin

Ryder, 2026-12-23, on the Tolleson Litho theme's tall blue header: "this would be
better if when i scrolled up the title was responsive and became a small sliver so i
could see the rest of the details more at a time."

## Acceptance

- As the panel scrolls, its header slides up with the text until a 40-pixel strip is
  left. Scrolling back brings the whole header down.
- The strip shows the title on one line and the close button, and the question
  stepper when there is one to step through. The full title is in its tooltip.
- The panel's text is never moved or laid out again by the fold, so nothing jumps.
- Jumping to a question leaves it below the strip, not under it.
- Tabbing into the folded header unfolds it.
- It works in every theme, whatever header height the theme sets. A panel too short to
  scroll keeps its whole header.

## Named tests

- `tests/test_dossier_header.py::test_header_slides_up_to_a_strip_and_back`
- `tests/test_dossier_header.py::test_strip_carries_the_title_and_question_stepper`

## Note 2026-12-27: browser test on the React page

The map page is moving to React. Ryder approved naming the browser test that takes over on 2026-12-27 (`question:panel-header-folds-test`, "agree, yes"). What this Story promises does not change, and the tests above keep their names. The browser test ran on the page from before the move and on the new one:

- `web/tests/map-top.spec.ts::the_panel_header_folds_to_a_strip_that_still_steps`
