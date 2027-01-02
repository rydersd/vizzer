# The testing page for projects with their own copy of Vizzer

> Status: specced
> Deps: [testing-count-on-the-hub](testing-count-on-the-hub.md)
> Release: R1
> Tags: testing, hub, reviews

## Origin

Fifth and last step of the [testing page's design](../../docs/superpowers/specs/2026-12-30-testing-page-design.md), which Ryder approved on
2026-12-31: "Projects that run their own copy of the engine: the hub's engine reads their records and shows the page for them."

## Who it is for

The owner, before a release of a project whose own copy of Vizzer is older and has no testing page. Today they cannot see there which
finished stories name no test, or name one that does not exist.

## Acceptance

- The hub shows the testing page of a project that has its own copy of Vizzer, has reviews switched on, and has no testing page itself. The
  sidebar of that project has a link "Testing page", also when no check waits and when the project is not running.
- The page is the same page, made from the project's own records by the hub's Vizzer. The hub writes nothing into the project.
- "All projects" at the top leads back to the hub. An older map cannot open one story from a link, so each story names its file instead
  of linking to the map, and checks that wait are listed without links.
- The card's count and the page come from the same reading, so they never show different numbers.
- New records change the page within a minute for a project that takes up to a few seconds to read. A project that takes longer is read again
  after ten times as long as the last reading took, so that reading never uses more than about a tenth of one processor core.
- A project with its own testing page keeps using that one. A project with reviews switched off has no link and is never read.
- Records that cannot be read: the sidebar says so, as for the count, and there is no link.
- A project on another computer's hub shows no link.
- Tests written in Objective-C are found like those in Swift, also in files that are included into a test class, and recorded results are
  matched to them. The name of a whole bundle of tests, which stories write in front of a class, does not count as a test that is missing.

## What could surprise

- The page of a large project is several megabytes. Sign: the page opens slowly, or the hub's memory grows.
- The records of an older copy can have another form. Sign: the sidebar says that they cannot be read.

## Not included

Recording verdicts or test results for such a project from this page, and bringing the project's own copy up to date.

## Named tests

- `tests/test_hub_testing_own.py::test_the_hub_shows_the_page_of_a_project_with_its_own_copy`
- `tests/test_hub_testing_own.py::test_who_has_no_page_from_the_hub`
- `tests/test_hub_testing_own.py::test_a_slow_project_is_read_less_often`
- `tests/test_hub_testing_own.py::test_unreadable_records_take_the_page_away`
- `web/tests/hub-one-screen.spec.ts::the_sidebar_leads_to_the_testing_page_of_an_own_copy`
- `web/tests/testing-page.spec.ts::a_page_from_the_hub_names_files_instead_of_links`
- `tests/test_testing_page.py::test_objective_c_tests_are_found`
- `tests/test_testing_page.py::test_a_file_included_into_a_class_belongs_to_it`
- `tests/test_testing_page.py::test_a_bundle_of_tests_is_no_test`
- `tests/test_results_record.py::test_real_files_of_each_runner_are_read`
