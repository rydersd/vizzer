# Question checklists and navigation

> Status: shipped
> Deps: [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, questions, constellation

## Origin

IllTool 29884954e (#1340), b62d13726 (#1400), 332006f9d.

## Acceptance

- A review testing plan renders as a checklist; checked state is an answer
  recorded through the existing answer ledger, not page-local state.
- Open owner questions show `Previous | N of M | Next`; arriving at another
  story's questions starts at its first one.
- Review-plan checklist progress is a distinct record from owner-question
  answers: checking a test item never answers an owner question or approves a review.

- A question's `testingPlan` is optional. Without one, its stored form, its
  fingerprint and its recorded answers are unchanged.
- The answer records which cases are included (`includedCaseIds`), and a
  correction records its own. A checked case is never shown as run or passed.
- A plan that is added, revised or removed under an unsent answer withdraws the
  choice and keeps the owner's words.

## Not included

Running the cases, and recording their results: those belong to the review
workflow ([guide](../../wiki/guides/review-workflows.md)).

## Test plan (RC)

Keyboard navigation and a question edited mid-navigation are not automated.

## Named tests

- `tests/test_question_navigation.py::test_next_and_previous_walk_open_questions_across_stories_in_list_order`
- `tests/test_question_navigation.py::test_answering_through_real_serve_moves_to_the_next_question`
- `tests/test_question_navigation.py::test_draft_answers_survive_navigating_away_and_back`
- `tests/test_review_plans.py::test_checking_a_plan_item_never_answers_an_owner_question`
- `tests/test_review_plans.py::test_the_included_cases_are_recorded_with_the_answer_and_its_correction`
- `tests/test_review_plans.py::test_a_changed_plan_withdraws_the_choice_and_keeps_the_words`

## Note 2026-12-24: browser tests on the React page

The map page is moving to React. Ryder approved naming the browser tests that take over on 2026-12-24 (`question:react-map-replacement-tests`, "Approve all 11 now"). What this Story promises does not change, and the tests above keep their names. The browser tests ran on the page from before the move and on the new one:

- `web/tests/map-panel.spec.ts::questions_are_stepped_through_from_the_header`
- `web/tests/map-panel.spec.ts::a_draft_answer_survives_other_stories_updates_and_a_reload`
- `web/tests/map-panel.spec.ts::an_answer_is_chosen_sent_and_shown`
- `web/tests/map-panel.spec.ts::the_panel_keeps_its_content_for_every_story`
