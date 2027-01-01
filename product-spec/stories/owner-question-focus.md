# Bring open owner questions forward and fade everything else

> Status: shipped
> Deps: []
> Release: R1
> Tags: constellation, owner-decisions, readability

## Intent

Owner directive, 2026-12-23 (from a downstream project): while answering questions, the
question should be prominent and readable. Everything else is knocked back but
not removed, so relationships and current work can still be followed.

## Approval

The owner chose "The new hub page, and questions first in the constellation" on question:hub-dashboard-layout, 2026-12-30.

## Acceptance criteria

- Question focus is on while the question filter is on, or while the story shown
  in the panel has an open owner question. It is off otherwise, and the map then
  draws as it did before.
- The question filter still narrows counts and search results to stories with questions.
  The map keeps the other stories, faded. Lifecycle, release, role and area
  filters still remove stories from the map.
- Question stories paint last, over the faded map, with a halo and the owner
  ring, and take the pointer there. Faded stories do not glare over them or flare
  on the panels.
- The map stays faded when no question story is on screen. Searching for something
  else does not fade the question being answered.
- Links to a question story are drawn while questions are forward.
- In the story panel, open question cards come before the rest of the story, for
  reading and for Tab. Option, tradeoff and recommendation text is at least 14px, and
  stays readable while the card cannot be answered.
- Pointing at or tabbing into a faded part of the page restores it. With reduced
  motion the change is immediate.
- Story text beside the question stays readable (at least 4.5 to 1) without pointing at
  it. A touch screen fades nothing further than that, and forced colours turn fading off.
- Question focus ends with the last answer, when the panel closes or shows something
  else, and when a phone-sized page hides the panel.

## Decisions taken (reversible)

- Cluster depth blur is off during question focus, so the two effects do not
  stack.
- Agent trails between faded stories stay visible during question focus only;
  at other times a trail still follows the capability focus and filters.

## Evidence

Tests: `tests/test_question_focus.py` (the page styles and painted pixels need Chrome
and are skipped without it), `tests/test_trail_visibility.py`, `web/tests/question-first.spec.ts`
(a hub link shows the question without scrolling, wide and phone-sized), `web/tests/question-focus.spec.ts`.

## Amendment, 2027-01-01: an open question hides the rest of the map

Ryder, with a question open: "also didn't hide the rest of the constellation when looking at the question."

- While the panel shows an open question, the map draws only its story, the stories linked to it with their links, and a
  dependency chain the owner asked to see. Everything else is hidden and cannot be pressed. This replaces "knocked back
  but not removed" for an open question; the question filter alone still fades.
- The other question stories are reached with Previous and Next. Closing the panel brings the map back.

Named test: `tests/test_question_focus.py::test_an_open_question_hides_the_rest_of_the_map`
