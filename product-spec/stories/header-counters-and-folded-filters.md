# One slim header row, with counters for waiting work and the filters folded

> Status: shipped
> Deps: [owner-question-focus](owner-question-focus.md)
> Release: R1
> Tags: constellation, header, owner-decisions, readability

## Intent

The header takes three rows above the map and shows every filter all the time, although
filters are used now and then. The owner wants the arrangement one project had before it
moved to the shared engine: a count for each kind of waiting work, and the filters behind
one button.

## Approval

The owner chose "Bring back the counters and fold the filters" on
question:header-counters-folded-filters, 2026-12-30: "One slim header row, and each kind
of waiting work has its own count and list."

## Acceptance criteria

- On a screen 1280 px wide or wider the constellation header is one row, no taller than
  56 px, without a horizontal scroll bar and without controls that overlap or are cut off.
  The machine-load strip above it, when shown, is not part of this row.
- The row has, in this order: the project title, delivery progress, three counters
  (Questions, Tests, In review), Filters, Look, Views, Export. Friction and the restart
  button keep their place when they are shown.
- **Questions** counts the open owner questions. **Tests** counts the stories whose latest
  test review is not over: every state except finished, invalidated and cancelled.
  **In review** counts the stories that are in review by their status, and those with a
  review step that waits for the owner where the project records reviews.
- The counts follow the other filters, as the question count did.
- Pressing a counter brings those stories forward and fades the rest, and narrows the
  story list to them, so the list beside the map is that counter's list. Several counters
  can be on together and then show the stories of each. Pressing again turns it off.
- A counter at zero is quiet and cannot be pressed, unless it is on.
- The Questions counter keeps what the "answers required" button did: its attention mark,
  its spoken name with the number of questions and stories, and the owner's color. Tests and
  In review have no attention mark and no owner ring.
- **Filters** opens a panel with every filter the header showed: lifecycle, release and its
  reset, role, size and lenses. They work as before, including press and hold for one alone.
  The button says how many of them are changed from their start value, and the panel has
  one action that puts them all back.
- **Look** opens a panel with the theme choices, the text size and Background.
- Each panel opens over the map and moves nothing below it. It closes with Escape, with a
  click outside and when another menu opens; Escape returns focus to its button. Changing a
  filter does not close it.
- Bug gaps and the completion percentage are still readable: the bug gaps beside the
  progress when there are any, the percentage in the progress bar's spoken name and tooltip.
- On a phone-sized screen (760 px or narrower) the header has at most two rows: title,
  Look, Views and Export first; counters, Filters and progress in a second row that can be
  swiped. Between a phone and a laptop (up to 1100 px) the bar alone shows progress, with
  the figures in its tooltip, so that no control leaves the screen. Every control is at least 32 px high there.
- Works from a file, without the service. Every control has a name, a visible focus ring and
  at least 8 px of padding at its sides. Changing a filter or counter takes at most 60 ms on
  a project with 325 stories.

## Not included

A table for each counter. The story list beside the map is the list.

## Named tests

- `web/tests/slim-header.spec.ts` (one row at 1280, 1440 and 1920 px; order; counts;
  union of counters; filters panel; look panel; phone; keyboard)
- `tests/test_header_counters.py` (what each counter counts, with the other filters)

## Amendment, 2027-01-01: the Look button names the theme

Ryder, about the theme in use: "should show what it's set to not the menu name."

- The button of the Look menu shows the theme in use, for example "Rez". "Look" is read aloud before it. A long name ends in dots.
- The version beside the title is 9px in every theme. Ryder: "the v number should be smaller text".

Named test: `web/tests/slim-header.spec.ts::the_look_button_names_the_theme`
