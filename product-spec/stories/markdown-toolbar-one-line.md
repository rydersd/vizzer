# Fit the Markdown toolbar on one line

> Status: shipped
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
- 2026-12-21 16:41: approved by Ryder in vizzer (question:markdown-toolbar-story, "Approve as drafted"); a Codex lane builds it test-first, one PR.

<!-- vizzer:evolution-not-recorded:14dea9f90fde24f0527a5b6880ab6e4e0a9b9d569e1477bd9937beec5179b3e5:begin -->
## Not recorded — interrupted owner answer

- **Question ID:** `question:markdown-toolbar-story`
- **Attempted at:** `2026-12-21T16:41:20Z`
- **Attempted answer:** **Approve as drafted (`approve`)** — A Codex lane builds it test-first now; one PR.

This answer was written to the story but never reached the answer ledger (the serve stopped between the two writes), so it is not a decision. The recorded answer is the evolution event that follows.
<!-- vizzer:evolution-not-recorded:14dea9f90fde24f0527a5b6880ab6e4e0a9b9d569e1477bd9937beec5179b3e5:end -->

<!-- vizzer:evolution-answer:14dea9f90fde24f0527a5b6880ab6e4e0a9b9d569e1477bd9937beec5179b3e5:begin -->
## Evolution event — owner decision 2026-12-24

- **Question ID:** `question:markdown-toolbar-story`
- **Answer ledger revision:** `10`
- **Question fingerprint:** `14dea9f90fde24f0527a5b6880ab6e4e0a9b9d569e1477bd9937beec5179b3e5`
- **Accepted by:** owner at `2026-12-24T06:07:02Z`
- **Application state:** accepted; normative story/test integration pending

### Question

Approve the one-line Markdown toolbar Story? Order: bold, italic, link, bulleted list, numbered list, inline code, checklist, quote, code block, strikethrough, table, divider, heading style. What doesn't fit goes into a '…' menu; heading style is the last to come out, so it shows only when the pane is wide enough for everything.

### Options considered

- **Approve as drafted** (`approve`) — A Codex lane builds it test-first now; one PR.
- **Approve, but headings never on the row (menu only, at any width)** (`headings-panel-only`) — The row never shows the widest control; headings are always one click further away.
- **Change the order or rules (tell me)** (`revise`) — Nothing is built until you rule.

### Recommendation at decision time

**approve** — Matches your note: most used first, overflow into '…', headings only when the pane is fully expanded. Default if no answer: nothing is built.

### Owner answer

**Approve as drafted (`approve`)** — A Codex lane builds it test-first now; one PR.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If you use headings in answers often, heading style belongs nearer the front.

### Evidence available when asked

- `product-spec/stories/markdown-toolbar-one-line.md`
- `tools/markdown-editor/index.js`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:14dea9f90fde24f0527a5b6880ab6e4e0a9b9d569e1477bd9937beec5179b3e5:end -->
