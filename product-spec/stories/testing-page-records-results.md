# The testing page shows what machines proved, and on which commit

> Status: specced
> Deps: [testing-page-shows-blind-spots](testing-page-shows-blind-spots.md)
> Release: R1
> Tags: testing, results, served

## Origin

Ryder, 2026-12-30: "testing needs to be tracked in vizzer as well to understand coverage and blind spots." Ryder approved the
[design](../../docs/superpowers/specs/2026-12-30-testing-page-design.md) on 2026-12-31. This Story is its second step.

## Who it is for

The owner, before each release and about weekly: which finished stories have tests that really ran, where, and on which commit?
Today the page says "named, no results yet" for every one of them. On 2027-01-01 twelve browser test files turned out to be on no
list, so Vizzer's own check never ran them. Nobody had noticed, because nothing showed it.

## Acceptance: recording

- `vizzer results add <file> [<file> ...] --commit <commit> --target <name>` records one finished test run. It reads JUnit XML from
  pytest, Vitest and Playwright, and the JSON of `xcresulttool get test-results tests`. Several files are one run.
- It works from any checkout of the project; `--root` names another one. The record is written where the hub reads it: in the registered
  project that is this checkout or a worktree of the same repository, otherwise in the registered copy with the same origin, otherwise in
  the repository's main folder. `--project <name>` decides when two fit.
- It keeps the newest result of each test and target: passed, failed or skipped, with the full commit, the time of the run and the
  duration. Tests that were not in the run keep their older result. An older run never replaces a newer one.
- A test with several cases failed if one case failed, and was skipped if one was skipped and none failed. When several files of one run
  hold the same test, a fail wins over a pass, and a pass over a skip.
- It prints how many tests it recorded by result, and how many results belong to no test file of that commit. It refuses, in plain words
  and without changing the record: a commit the project does not have, a file it cannot read, a file with no test in it, and a target that is not a short name.
- A damaged or hostile file cannot harm: documents with a DOCTYPE, files over 64 MB and deep nesting are refused. Messages,
  output and paths outside the project are never kept.
- The record is `.vizzer/runtime/test-results.json`, outside git. Two runs that end at once lose nothing.
- With automatic refresh on, the page shows new results without a command.

## Acceptance: the machine state

- A story's tests each show their newest result for every target: where, when, on which commit, and how long.
- The state is per target, and targets are never mixed. First match wins: not checked (no test named), test missing, failed, not run (a
  named test has no result there, or was skipped), out of date, passed, and unknown where the records cannot tell.
- A target is shown for a story only if one of its tests has a result there. A story none of whose tests has a result is "not run".
- A result is out of date when a merge that names the story landed and is not part of the tested commit, or when the test's file differs from
  the tested one. A merge is part of the tested commit if its branch was, or if both hold the same files: a check on a branch just
  before its merge stays current.
- When git or the merge record cannot tell, for example because this copy does not hold the tested commit yet, the state is unknown, with
  the reason, and never passed.
- An area shows its counts per target. The sentence "no results are recorded yet" goes once there is a record.

## Acceptance: blind spots

- New, and first in the list: a fail with nothing recorded after it. For machines the newest result is a fail. For the owner the newest
  verdict is a fail without a note, and no merge names the story since.
- New, after "checked, then changed": a test exists, and no run is recorded.
- Until a project has its first results, these two are one line that says so, and no story is listed for them.

## Acceptance: first use

- Vizzer's own check (`scripts/ci_local.py`) writes the results of every test run it makes and records them at its end, also after a
  failed run. A record that cannot be written never decides what the check says.
- Every browser test file is on one of the lists that the check or the speed run uses.
- The page still opens and reacts within 60 ms with 1,300 stories and 20,000 results.

## Decisions taken (reversible)

- The record lies beside Vizzer's other local records instead of in `vizzer/test-results.json`, as the design had it: that folder is not ignored by git in every project.
- "Landed later" goes by what the tested commit contains, not by time. By time, every check before a merge would be out of date a minute later.

## Not included

Builds and targets in the owner's verdicts, the next list, the count on the hub, projects with their own copy of the engine, running tests
from the page, and results from another computer except by adding the files there.

## Named tests

- (planned) `tests/test_results_record.py::test_real_files_of_each_runner_are_read`
- (planned) `tests/test_results_record.py::test_cases_and_files_of_one_run_are_joined`
- (planned) `tests/test_results_record.py::test_newest_result_stays_for_each_test_and_target`
- (planned) `tests/test_results_record.py::test_what_cannot_be_trusted_is_refused_and_changes_nothing`
- (planned) `tests/test_results_record.py::test_a_worktree_records_where_the_hub_reads`
- (planned) `tests/test_results_record.py::test_two_runs_at_once_lose_nothing`
- (planned) `tests/test_testing_results.py::test_each_machine_state_and_its_near_miss`
- (planned) `tests/test_testing_results.py::test_a_check_just_before_the_merge_stays_current`
- (planned) `tests/test_testing_results.py::test_targets_are_never_mixed`
- (planned) `tests/test_testing_results.py::test_what_git_cannot_tell_is_unknown`
- (planned) `tests/test_testing_results.py::test_a_fail_and_a_missing_run_are_blind_spots`
- (planned) `tests/test_testing_results.py::test_before_the_first_results_one_line_says_so`
- (planned) `tests/test_testing_results.py::test_a_new_record_starts_a_refresh`
- (planned) `tests/test_ci_local_results.py::test_results_are_recorded_and_never_decide_the_check`
- `tests/test_web_bundles.py::test_every_browser_test_file_is_on_one_list`
- (planned) `web/tests/testing-page.spec.ts::results_show_where_when_and_on_which_commit`
