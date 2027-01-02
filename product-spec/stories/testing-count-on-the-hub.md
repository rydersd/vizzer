# The hub says how many checks wait for the owner

> Status: specced
> Deps: [testing-page-next-for-you](testing-page-next-for-you.md), [hub-one-screen](hub-one-screen.md)
> Release: R1
> Tags: testing, hub, reviews

## Origin

Fourth step of the [testing page's design](../../docs/superpowers/specs/2026-12-30-testing-page-design.md), which Ryder approved on
2026-12-31: "One count on the hub's block for each project: rows waiting for the owner to test."

## Who it is for

The owner, who opens the hub daily and the testing page of one project about weekly. Today the hub says which project has questions, and
says nothing about what is ready to be tried.

## Acceptance

- A project's card shows how many checks are ready for the owner, next to the questions, when there are any. The sidebar says it in words,
  with the minutes if every check states them, and how many more wait and cannot be tested yet.
- The number is the one that the project's testing page would show if it were opened now: all offered checks of all targets, also those
  behind the first ten. The same code works it out.
- The smallest card, which a narrow window uses, keeps only the questions; the sidebar still says how many checks wait.
- The testing page itself is written again after a verdict and after newly recorded results, so that it never shows another number than the
  hub until the next refresh. Recording a verdict does not wait for it.
- Pressing it opens the project's testing page. A project that is not running shows the number without a link.
- A new verdict, newly recorded test results, a changed plan or a new build change the number within a minute, without a refresh of the
  project. The hub writes nothing into the project for it.
- A project whose engine has no testing page shows nothing.
- No checks: no figure on the card. Reviews switched off: nothing anywhere. Records that cannot be read: the sidebar says so, and the card
  shows no number.
- The header's totals stay as they are.
- Working it out never delays the hub's page or its other figures, and happens only when something it depends on has changed.
- A list from another computer's hub that does not send the number is still accepted and shows none.

## What could surprise

- A count that stays after the owner tested everything would teach them to ignore it. Sign: the number differs from the testing page.
- A large project takes about a second to work out. Sign: the hub answers slowly after a change. It runs beside the page, one project at a time.

## Not included

Testing pages for projects with their own copy of the engine (next step of the design), and a list of all checks on the hub.

## Named tests

- `tests/test_hub_testing.py::test_the_count_is_the_testing_pages_own`
- `tests/test_hub_testing.py::test_a_verdict_or_new_results_change_the_count_and_nothing_is_written`
- `tests/test_hub_testing.py::test_off_unreadable_and_empty_are_different`
- `tests/test_hub_testing.py::test_a_slow_project_delays_neither_the_page_nor_the_others`
- `tests/test_hub_testing.py::test_the_source_a_row_is_pinned_to_changes_the_count`
- `tests/test_testing_page_rewrite.py::test_a_served_verdict_rewrites_the_testing_page`
- `tests/test_testing_page_rewrite.py::test_recorded_results_rewrite_the_testing_page`
- `tests/test_testing_page_rewrite.py::test_a_verdict_during_a_refresh_is_not_undone_by_it`
- `tests/test_testing_page_rewrite.py::test_the_rewritten_page_is_the_refreshed_page`
- `tests/test_testing_page_rewrite.py::test_a_page_that_cannot_be_written_never_fails_the_record`
- `tests/test_hub_testing.py::test_a_list_without_the_count_is_accepted`
- `web/tests/hub-one-screen.spec.ts::a_card_leads_to_the_checks_that_wait`
