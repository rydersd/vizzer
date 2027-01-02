# The testing page shows what nobody has checked

> Status: shipped
> Deps: none
> Release: R1
> Tags: testing, reviews, served

## Origin

Ryder, 2026-12-30: "need an overarching strategy. and testing needs to be tracked in vizzer as well to understand coverage and blind spots."
Ryder approved the [design](../../docs/superpowers/specs/2026-12-30-testing-page-design.md) on 2026-12-31. This Story is its first step:
the facts that can be read from records Vizzer already has.

## Who it is for

The owner, before each release and about weekly: which finished stories has no machine and no person checked? Today that means reading every Story.

## Acceptance

- "Testing" is a page of a project, opened from the same menu as the other pages. It shows each area with its finished stories, two
  states side by side (machines, you) and the number of blind spots. An area opens to its stories, a story to its named tests and verdicts.
- Named tests are read from the sections of a Story about tests and acceptance: a file path, a path with a test name, or a class with a
  test name. Names marked "(planned)" are not tests yet.
- Until results can be recorded, the machine state of a story is one of: not checked (no test named), test missing (a named test does not
  exist), unknown (a name fits several tests or cannot be read), or "named, no results yet". Never passed.
- The owner's state follows the design's table: nothing to judge, failed, out of date, passed, skipped, ready or held, with the reason.
  Only a verdict the owner gave counts as the owner's.
- Blind spots come in the design's order, as far as the records reach: no test is named; a named test does not exist; product source
  changed after the owner's newest verdict with no review row; checked, then changed; ready for the owner for more than 14 days.
  A story appears once, with all its reasons.
- Merges that name no story are counted as "changes no story names". When the merge record does not reach back to a verdict, the page says it cannot tell.
- A story with `Visible: no` is left out of the owner's half.
- Each figure leads to the stories behind it. A missing, old or unreadable record gives "unknown", never 0 and never passed.
- "Start testing" opens the existing review page at the first row. This page records nothing.
- A project with reviews switched off sees the machine half only.
- The page opens and reacts within 60 ms on a project with 1,300 stories. Reading test files happens at refresh, never when the page is asked for.

## Not included

Test results, machine failures, the owner's next list, builds and targets, and the count on the hub. They are the design's later steps.

## Named tests

- `tests/test_testing_page.py::test_names_are_read_from_test_sections_only`
- `tests/test_testing_page.py::test_a_missing_and_an_ambiguous_test_are_told_apart`
- `tests/test_testing_page.py::test_text_in_strings_and_comments_is_no_test`
- `tests/test_testing_page.py::test_a_hostile_test_file_is_read_in_line_with_its_length`
- `tests/test_testing_page.py::test_xcode_names_helper_types_and_line_numbers_find_their_test`
- `tests/test_testing_page.py::test_planned_names_are_not_tests`
- `tests/test_testing_page.py::test_each_owner_state_and_its_near_miss`
- `tests/test_testing_page.py::test_each_blind_spot_and_its_near_miss`
- `tests/test_testing_page.py::test_a_story_appears_once_with_all_reasons_in_order`
- `tests/test_testing_page.py::test_unreadable_records_say_unknown`
- `tests/test_testing_page.py::test_a_record_that_is_gone_says_unknown_and_not_held`
- `tests/test_testing_page.py::test_plans_that_are_gone_are_no_empty_record`
- `tests/test_testing_page.py::test_a_late_start_of_the_merge_record_is_said`
- `tests/test_testing_page.py::test_reviews_switched_off_leaves_the_machine_half`
- `web/tests/testing-page.spec.ts::an_area_opens_to_its_stories_and_their_reasons`
- `web/tests/testing-page.spec.ts::opens_within_60_ms_with_1300_stories`

## Owner check

Compare the page with 20 stories picked at random from a real project. It has failed if a figure cannot be traced to a record, or if the list is too long to read.

## Closed 2027-01-01

Every named test passed on 2027-01-01: the Python tests in the full check round, the two browser tests in a run of their own.
The owner check above is still open.
