# A status line without a quote mark is read

> Status: shipped
> Deps: [project-hub](project-hub.md)
> Release: R1
> Tags: sources, status

## Origin

Ryder, 2026-12-30, on setting up all five remaining projects in the hub: "2 all". Many of
their stories write `Status: specced` without a leading `>`, and showed no status.

## Acceptance

- A story whose opening lines hold `Status: specced` shows that status, with or without
  the leading `>`.
- A quoted `> Status:` line still wins when a story has both.
- A line that starts with `Status:` further down, under a heading, is not taken for the
  story's status.

## Not included

- Dates of status changes in the progress history for unquoted lines.

## Named tests

- `tests/test_spec_tree.py::test_a_plain_status_line_in_the_header_is_read`
- `tests/test_spec_tree.py::test_a_plain_status_line_never_overrides_or_comes_from_the_text`
