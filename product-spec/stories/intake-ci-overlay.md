# Provider-neutral CI overlay

> Status: shipped
> Deps: [intake-testing-hub](intake-testing-hub.md)
> Release: R1
> Tags: upstream, ci

## Origin

Pre-b6a67bb IllTool `ci_status.py`, `ci.js`; excluded in 2026-08 for binding the GitHub CLI.

## Acceptance

- Story nodes show CI state from a configured provider adapter; GitHub (via `gh`)
  is one adapter, invoked only from trusted configuration.
- Story-to-CI mapping uses the neutral story identity, not a directory grammar.

## Named tests

- (planned) `tests/test_ci_overlay.py::test_fixture_adapter_output_maps_by_neutral_story_identity`
- (planned) `tests/test_ci_overlay.py::test_missing_or_failing_provider_shows_unknown_never_passing`

## Open contract questions

- Adapter declaration and result schema for a CI provider.
- Timeout and cache policy for provider calls.
- How are malformed, stale, unauthorized and unavailable results told apart?

## Amendment 2027-01-01: local and GitHub checks, every project

Ryder, 2026-12-31: "why isn't vizzer able to provide ci status from local", and on
`question:show-ci-status-in-vizzer`: "Local and GitHub checks, every project". Each
project page shows what is running, passed or failed, wherever it ran. This answers the
open contract questions above; where it says more than the acceptance above, it wins.

### What is shown

- The header has a "Checks" chip only while something needs attention: checks failing on
  the main branch or on a pull request that is not a draft, or checks running. It says
  which, for example "2 failing" or "4 of 7 done". Nothing failing and nothing running
  shows no chip.
- A pull request whose checks are older than 7 days is listed, and no longer counted in
  the chip or on the hub.
- Pressing it lists the runs in the details pane, in this order: failing, running,
  unknown, passed. Each says the branch or pull request with its title, the story, the
  commit, where it ran (this computer's name for it, or GitHub), how long ago, and its
  checks by name with their time. A pull request and a failed check link to GitHub.
- A story's details have one "Checks" line for its newest commit, for example
  "5 of 7 passed, 2 running, on studio-mac". It opens the same list at that run.
- The hub card of a project says "checks failing" with the count, only when that is known.
- "Passed" is said only when every check the source names for that commit has passed.
  A skipped or cancelled check is not a pass and not a failure.

### Local checks

- A check script writes one small file per run to `vizzer-checks/` in the repository's
  common Git folder, so that every worktree of a project reports to the same place and
  nothing is committed. `vizzer checks` writes it for scripts:
  `vizzer checks start --commit <sha> --name <check> [--name ...] [--where <text>]` prints a
  run id; `vizzer checks set <run> <check> running|passed|failed|skipped [--seconds n]`;
  `vizzer checks finish <run>`.
- The file has `schema`, `id`, `commit`, `branch`, `where`, `startedAt`, `updatedAt`,
  `finishedAt` and `checks` (name, state, seconds). It is replaced in one step, so a reader
  never sees half a file. Ids and names are checked; a run id never becomes a path.
- `scripts/ci_local.py` reports its jobs this way while they run.
- A check that has not begun is waiting.
- A run that has not finished and has not been updated for 30 minutes is unknown:
  "stopped reporting". Runs older than 7 days are not read, and `start` removes them.

### GitHub

- One read per project, `gh pr list` with the checks of each pull request's newest commit,
  and one for the main branch's newest commit. Results posted by a local script arrive
  the same way. A run known locally and on GitHub for the same commit is shown once; the
  newer state of each check counts.
- It is asked only while a page is open and its server runs, for a repository whose
  `origin` is on github.com and only when `gh` is installed. `[ci] github = false` turns it
  off. Vizzer never asks for a token and never writes to GitHub.
- The page gets the last answer at once, with its age; one refresh runs behind it, at most
  once a minute, and gives up after 8 seconds. Rendered files never contain check results.
- Pull requests without any check are counted in words, not listed.
- Not installed, not signed in, no access, timed out and unreadable are told apart in words
  in the list. Each of them is "unknown" and never "passed"; an answer older than 10 minutes
  says its age and no longer counts as passed.

### Which story

- A pull request belongs to the stories its `Spec:` lines name by path. A local run belongs
  to the stories of a pull request with the same commit or branch. Nothing is guessed from
  a branch's name.

## Named tests (amendment)

- `tests/test_checks.py::test_a_run_is_written_whole_and_shared_by_every_worktree`
- `tests/test_checks.py::test_names_and_ids_never_become_paths`
- `tests/test_checks.py::test_a_run_that_stopped_reporting_is_unknown`
- `tests/test_checks.py::test_old_runs_are_not_read_and_start_removes_them`
- `tests/test_checks.py::test_skipped_and_missing_checks_are_never_a_pass`
- `tests/test_checks.py::test_each_github_problem_has_its_own_words_and_is_unknown`
- `tests/test_checks.py::test_the_last_answer_returns_at_once_while_one_refresh_runs`
- `tests/test_checks.py::test_one_commit_known_twice_is_shown_once`
- `tests/test_checks.py::test_a_pull_request_maps_to_stories_by_its_spec_lines_only`
- `tests/test_checks.py::test_rendered_files_hold_no_check_results`
- `tests/test_checks.py::test_github_is_not_asked_when_off_or_for_another_host`
- `tests/test_checks.py::test_checks_not_begun_are_waiting_and_progress_counts_what_is_done`
- `tests/test_checks.py::test_an_older_commit_of_the_main_branch_needs_no_attention`
- `tests/test_checks.py::test_pull_requests_without_checks_are_counted_not_listed`
- `tests/test_checks.py::test_a_pull_request_left_alone_for_a_week_is_listed_and_not_counted`
- `tests/test_checks.py::test_only_the_newest_commit_of_the_main_branch_counts`
- `tests/test_checks.py::test_two_checks_of_one_name_never_hide_a_failure`
- `tests/test_checks.py::test_more_pull_requests_than_were_read_is_not_nothing_failing`
- `tests/test_checks.py::test_a_story_names_the_newest_commit_not_the_newest_check`
- `tests/test_checks.py::test_a_report_gives_up_when_another_process_keeps_the_file`
- `tests/test_checks.py::test_gh_is_found_by_a_service_with_a_short_path`
- `tests/test_ci_local_parallel.py::test_jobs_report_while_they_run`
- `tests/test_hub_dashboard.py::test_failing_checks_count_only_when_known`
- `web/tests/checks.spec.ts::the_chip_shows_only_what_needs_attention`
- `web/tests/checks.spec.ts::the_list_says_where_and_why_and_links_out`
- `web/tests/checks.spec.ts::a_story_names_its_checks_and_opens_them`
- `web/tests/checks.spec.ts::an_unknown_answer_is_never_shown_as_passed`
- `web/tests/checks.spec.ts::the_list_takes_the_place_of_a_story_being_read`
- `web/tests/checks.spec.ts::an_answer_that_fails_is_not_an_empty_list`

## Test plan for the amendment (RC)

Start the local checks of a project and watch the chip count up; break one check and see it
named; sign `gh` out and see "unknown" with the reason; look at the hub card meanwhile.
