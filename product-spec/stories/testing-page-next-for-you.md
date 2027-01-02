# The testing page says what to test next, and on which build it was judged

> Status: shipped
> Deps: [testing-page-records-results](testing-page-records-results.md)
> Release: R1
> Tags: testing, reviews, served

## Origin

Ryder, 2026-12-30: "human centric testing is targeted at me. need an overarching strategy." Ryder decided the same day to test the main
jobs, what changed visibly, and ten minutes of free use, about 20 minutes a session (`question:owner-release-test-scope`), and approved the
[design](../../docs/superpowers/specs/2026-12-30-testing-page-design.md) on 2026-12-31. This Story is its third step.

## Who it is for

The owner, before a release and about weekly. Today the page says what is untested, and the owner has to work out alone what to open first. A
verdict does not say which build it was about, so an old pass looks like a new one.

## Acceptance: build and target of a verdict

- A review run may say which build it is about: a number, a commit, or both, and a target such as `mac` or `ipad`. Runs without them
  stay valid, keep their fingerprint and show as "build not recorded".
- `vizzer review record` and `preverify` take `--build`, `--commit` and `--target`. A target follows the same rule as in `vizzer results add`.
- The owner never types them: a verdict takes the build and target of the agent's run that it answers. The review page shows them above
  the verdict buttons.
- A malformed build, commit or target is refused in plain words, and nothing is written.

## Acceptance: the owner's state

- The state "you" is kept per target. A pass on the Mac never counts for the iPad.
- A story's verdicts show the build and target they were given on.
- The page names the last build the owner tested, for each target.

## Acceptance: main jobs

- A plan can say that it holds the project's main jobs. A project has at most one such plan; with two, the page says so and uses none.
- A row may say that no machine can check it, and why. Only then may it name no test.
- Vizzer has its own main jobs plan, with the jobs the owner agreed to, and one row for ten minutes of free use.

## Acceptance: next for you

- The list stands above the blind spots: main jobs first that are not passed on the newest recorded build, then product changes without a
  verdict, newest first. Each target has its own list.
- It holds 10 rows at most and says how many wait behind them. A minute count is shown only if every row states one.
- A row is offered when its named tests passed on that target, or when it says that no machine can check it. Otherwise it is not in
  the list, and its area says why it is held.
- Each row opens the review page at that row. The testing page records nothing itself.
- With nothing to test, one line says so. With reviews switched off, or records that cannot be read, one line says that instead.
- A story with `Visible: no` in its header never enters the list as a product change.
- The page still opens and reacts within 60 ms with 1,300 stories and 20,000 results.

## Decisions taken while building (reversible)

- Recording test results also offers the rows: for every row whose own tests passed, or that no machine can check, `vizzer results add`
  writes an agent's run with the tested commit and target. It says "skipped", never "pass", because nobody did the steps. Rows that
  need evidence still wait for an agent.
- The main jobs are the owner's own list. They name their story, but carry no fingerprint of it: every answer of the owner adds a note to
  a story file, and would otherwise make the whole list invalid. A changed list starts again with the next recorded run.
- A main job is offered even if its story still waits for another story or an open question: the owner named the job, and its tests passed
  on that build. Product changes wait for both, as the design says.
- The newest build is the one tested or run last. A verdict of the owner is about a build and never makes an older one the newest.
- A verdict that names its commit covers exactly the changes inside that commit, whenever it was given.
- An offer never replaces a later run of a real agent, and results of an older commit offer nothing.
- A row is held when an agent's run on the newest build failed or was blocked.

## What could surprise

- A new field could change a plan's fingerprint and so drop all earlier verdicts. Sign: existing plans show "only earlier review records
  exist". A test keeps the fingerprint of a real older plan fixed.
- The list could be empty for weeks, because rows wait for an agent's run. Sign: rows are held, none is offered. The page counts the held rows.

## Not included

The count on the hub, projects with their own copy of the engine, the main jobs of other projects (they live in those projects), and running tests from the page.

## Named tests

- `tests/test_review_contract.py::test_a_run_names_its_build_and_old_runs_stay_valid`
- `tests/test_review_contract.py::test_new_plan_fields_keep_old_fingerprints`
- `tests/test_review_service.py::test_a_verdict_takes_build_and_target_from_the_run_it_answers`
- `tests/test_testing_next.py::test_main_jobs_come_before_changes_and_ten_rows_at_most`
- `tests/test_testing_next.py::test_each_held_reason_and_its_near_miss`
- `tests/test_testing_next.py::test_targets_have_their_own_verdicts_and_lists`
- `tests/test_testing_next.py::test_two_main_job_plans_are_said_and_not_used`
- `tests/test_testing_next.py::test_vizzers_own_main_jobs_plan_is_valid`
- `tests/test_testing_next.py::test_recorded_results_offer_the_rows_and_a_story_edit_changes_nothing`
- `tests/test_testing_next.py::test_a_newer_failed_run_and_a_verdict_on_an_older_build_are_noticed`
- `tests/test_testing_next.py::test_a_class_with_an_unrun_test_has_not_passed`
- `tests/test_testing_next.py::test_an_offer_hides_no_agents_run_and_survives_another_writer`
- `web/tests/testing-page.spec.ts::the_next_list_opens_the_review_at_its_row`
- `web/tests/testing-page.spec.ts::nothing_to_test_and_no_records_say_different_things`
