# Owner answers can be corrected and stay reachable

> Status: shipped
> Deps: [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, questions, decisions

## Origin

IllTool 52fb8eaec, fb18d93b9, 7dab24045, 9593634e2, 0304eb9f1, 5d821558d.

## Acceptance

- A served decision card offers **revise answer**: the question's options or a
  suggestion. Recording it posts to `/api/questions/<id>/revise` with the same
  CSRF check, fingerprint and revision compare-and-swap as an answer.
- A correction is a new ledger entry carrying `supersedes: <revision>`. The
  highest revision for a question fingerprint is operative; earlier entries stay
  verbatim and the card lists them behind a count.
- The source story gains one correction event. Its original event is unchanged.
  Marker text typed into an answer never counts as an event.
- A correction of an unanswered question, or of a revision that is no longer
  operative, is refused and writes nothing.
- Every accepted answer is current, historical (its question left the feed or was
  reworded) or named in a warning. Historical answers appear in the decision
  journal and are never listed as awaiting the owner.
- Replaying decisions never edits recorded story text: a duplicated event is
  retired by one appended reconciliation record, and a second replay writes nothing.
- A workstream escalation stays readable after its question is answered. A new or
  edited escalation still has to name an open question.
- An unsent correction survives a background refresh of the open story.

## Not included

IllTool's automatic ledger merge (`union_answer_ledger_texts`) belongs to its
repository autosync and was not brought over. Testing-plan answers wait for
[question checklists](intake-question-navigation.md).

## Test plan (RC)

Two browser windows correcting the same answer at once; correcting a freeform
answer that contains long Markdown.

## Named tests

- `tests/test_answer_correction.py::test_a_correction_supersedes_the_answer_and_appends_one_event`
- `tests/test_answer_correction.py::test_marker_text_inside_an_answer_never_stands_in_for_its_correction`
- `tests/test_answer_correction.py::test_an_answer_whose_question_left_the_feed_stays_in_the_journal`
- `tests/test_answer_correction.py::test_the_card_corrects_an_answer_and_keeps_an_unsent_draft`
- `tests/test_decision_journal.py::test_replay_identity_is_question_fingerprint_not_mutable_ledger_position`
- `tests/test_workstreams.py::test_an_answered_escalation_stays_readable_and_cannot_be_raised_again`

## Note 2026-12-24: browser tests on the React page

The map page is moving to React. Ryder approved naming the browser tests that take over on 2026-12-24 (`question:react-map-replacement-tests`, "Approve all 11 now"). What this Story promises does not change, and the tests above keep their names. The browser tests ran on the page from before the move and on the new one:

- `web/tests/map-panel.spec.ts::an_answer_is_corrected_with_the_shown_revision`
- `web/tests/map-panel.spec.ts::a_correction_names_the_answer_on_screen`
