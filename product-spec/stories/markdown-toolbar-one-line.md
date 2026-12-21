# Fit the Markdown toolbar on one line

> Status: proposed
> Deps: [owner-answer-corrections](owner-answer-corrections.md)
> Release: R2
> Tags: constellation, detail-panel, markdown, chrome

## Owner intent

Ryder, 21 Dec 2026, with a screenshot of the Markdown panel's toolbar wrapping
onto three rows: "this toolbar needs to be optimized to fit on one line.
prioritized the most often used, and then ellips menu the rest unless view is
big enough to show all. remember how users uses markdown. Headers probably
don't ever need to be shown unless writing pane is fully expanded."

## How people write here

Answers and suggestions are short notes: a sentence or two, sometimes a list,
a link, a word in bold or in code. Headings, tables and dividers are rare in a
reply. The toolbar order follows that, most used first:

1. Bold
2. Italic
3. Link
4. Bulleted list
5. Numbered list
6. Inline code
7. Checklist
8. Quote
9. Code block
10. Strikethrough
11. Table
12. Divider
13. Heading style (today's "Paragraph" menu, the widest control)

## Acceptance

- The toolbar is always exactly one row, at every panel width the panel's
  handle allows, in every theme.
- Buttons appear in the order above, from the left. Whatever does not fit goes
  into a "…" (More formatting) menu at the right end of the row, in the same
  order. The "…" button appears only when something is hidden.
- When the panel is wide enough for every control, all of them show and there
  is no "…" button. Heading style is the last to come out of the menu, so it
  shows on the row only when the pane is wide enough for everything.
- Resizing the panel moves controls between the row and the menu as it goes,
  within the 60 ms interaction budget.
- Every control in the menu does exactly what its toolbar button does, works
  from the keyboard (arrow keys inside the menu, Escape closes it and returns
  focus to "…"), and has an accessible name.
- Nothing else about the editor changes: Markdown source toggle, draft saving,
  submit, and the Markdown it writes.

## Named tests (planned)

- `tests/test_markdown_toolbar.py::test_toolbar_stays_one_row_at_every_panel_width`
- `tests/test_markdown_toolbar.py::test_controls_follow_usage_order_and_overflow_from_the_right`
- `tests/test_markdown_toolbar.py::test_no_overflow_button_when_everything_fits`
- `tests/test_markdown_toolbar.py::test_heading_style_only_on_row_when_all_controls_fit`
- `tests/test_markdown_toolbar.py::test_overflow_menu_items_apply_same_formatting_and_keyboard_works`

## Approval

- Drafted 2026-12-21 from the owner's message; awaiting confirmation of the
  order and of "fully expanded" meaning "wide enough for every control".
