# A served checkout keeps itself current, or says why not

> Status: shipped
> Deps: [illtool-intake-2026-10](illtool-intake-2026-10.md), [answer-ledger-merge](answer-ledger-merge.md)
> Release: R1
> Tags: upstream, git, serve

## Origin

IllTool's serve autosync script, rewritten as an engine command without its
scheduler, machine paths or service restart.

## Acceptance

- `vizzer autosync` is off until a project enables it and names the one branch it
  may change.
- When nothing local is at risk it merges the upstream branch and refreshes the
  views. Unrelated local edits stay exactly as they were.
- It changes nothing, and names the files or reason, when a modified, untracked
  or ignored local file also changed upstream, the index has staged changes, a
  Git operation is under way or the checkout is on another branch.
- A conflicting merge is undone. Nothing is ever stashed, reset or pushed.
- A refresh that failed after a merge is retried on the next run.
- The reason for stopping stays readable until a run succeeds. Two runs never
  overlap, and where that cannot be guaranteed the command refuses to run.
- An answer or edit saved through Vizzer waits for the checks and the merge, so
  neither can replace it. Git hooks are skipped for this merge for the same lock.
- Only the value `true` enables it. A project in a subdirectory of its repository
  gets the same protection.

## Not included

Scheduling, restarting `serve` after an engine update, and showing the stopped
state in the served page.

## Test plan (RC)

Run from a real scheduler for a day beside a live `serve`, including an engine
update and a network outage.

## Named tests

- `tests/test_autosync.py::test_safe_change_merges_rebuilds_and_keeps_local_edits`
- `tests/test_autosync.py::test_local_work_at_risk_stops_the_merge_and_says_why`
- `tests/test_autosync.py::test_overlap_sees_a_file_where_the_merge_needs_a_folder`
- `tests/test_autosync.py::test_project_in_a_subdirectory_keeps_its_ignored_file`
- `tests/test_autosync.py::test_an_answer_saved_by_the_server_during_a_run_is_kept`
- `tests/test_autosync.py::test_only_a_real_true_enables_it`
- `tests/test_autosync.py::test_a_platform_without_file_locks_is_refused`
- `tests/test_autosync.py::test_a_branch_switched_during_the_fetch_is_not_merged`
