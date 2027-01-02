# How long agents take to build a story

> Status: specced
> Deps: [story-sizes](story-sizes.md), [release-dates-forecast](release-dates-forecast.md)
> Release: R1
> Tags: size, planning, velocity, agents
> State (2027-01-01): Part 1 (collecting) is built with incremental session and run accounting, story attribution and size snapshots. Its tests pass, and a first round over all projects on one computer took 190 seconds of processor time and 45 MB. The decisions are to keep a shared local SQLite store with hashed identities, attribute work by branch and command or edit location, and estimate run starts from append times and durations, with part 2 not built.

## Origin

Ryder, 2027-01-01, about story sizes: "and with agent time not human time?", "do we have enough data around how long it takes
agents to build yet to start coming up with a model?", "for time to delivery?" and "if we don't we need to improve what we are
collecting to start accurately determining the actual time required to build w agents and agent teams (inclusing reasonable
amounts of testing)".

## What one project's records show

Measured once on 2027-01-01, from session records, merged pull requests and the test log:

- 883 merged pull requests since October. 452 have recorded agent time, and 412 of the 580 since December.
- 52 finished stories, rated without showing their times. Middle values by size, 2 to 5: 17, 54, 99 and 170 minutes of agent work;
  1.1, 2.8, 4.0 and 11.5 hours from first work to merged, added up over a story's pull requests. No story came out as size 1.
- Size and agent time rise together (rank correlation 0.48), but the size's middle value misses a single story by a factor of 2.6, and
  only a third are within a factor of two. That is enough for a range over many stories, not for a promise about one.
- 38 of the 52 were rated from text written after the build, because the story did not exist before it. That can flatter the result.
- An agent was active in about 11 % of the time from first work to merged. The rest is waiting: a device, a queue, a review, an answer.
- Logged builds and tests came to 45 % of the recorded agent time. On average 1.5 agents worked at once.

What is missing:

- Session records are deleted after about a month, and with them the times.
- 193 of 701 hours since December belong to sessions that were not on a story's branch, so to no story.
- 28 % of the logged test runs name a commit that is in no merged pull request.
- Nothing says why a story waited, or what size it had before work began.

## Acceptance: collecting

- For each story, Vizzer keeps: first work, each pull request opened and merged, agent minutes, minutes with at least one agent
  at work, the most agents at once, build and test minutes, number of test runs and how many failed, and the models used.
- Agent minutes count from the session records of Claude and Codex. A pause counts as work for at most 10 minutes, unless a
  command was running. Two agents at work for 10 minutes are 20 agent minutes and 10 minutes of work.
- Time after an agent has finished its turn is waiting, not work. The time before an action counts where that action happens, because it
  was spent preparing it. Time that ends without an action counts where the agent last acted.
- Work counts for a story by its branch, its worktree or the files an agent changed there, also when the session itself was started elsewhere.
  Work that fits no story is kept as "not tied to a story", and its share is shown. It is never spread over the stories.
- Work in other clones and in deleted worktrees counts when the records name the repository, the branch or the worktree.
- Time without work has one reason where the records show it: device, build queue, review, question for the owner. Else it says "unknown".
- The story's size, the three ratings and its text's fingerprint are kept as they were when work began.
- Only times, counts, model names, branches and pull request numbers are kept. Nothing from a conversation is read into the records.
- The records stay on this computer, outside the project's repository, and older ones survive the deletion of the sessions.
- The hub collects once an hour in a background process of low priority, reads only what is new, and never makes a page wait.

## Acceptance: estimating

- A story shows two ranges, agent work and time to delivery, each from the lower to the upper quarter of finished stories of its
  size in the same project. Testing is part of both.
- A range needs 10 finished stories of that size in the project. Below that it says "not enough finished stories yet" and how many there are.
- Work and waiting are shown apart, so it is visible which of them makes a story late.
- Each finished story is compared with the range it had before work began. The page shows how many fell inside it. If fewer than
  four in ten do over the last 30 stories, the ranges are marked as unreliable.
- Ranges never become a date by themselves. The release forecast may use them once half of the last 30 stories fell inside theirs.

## Not included

Cost in tokens or money, comparing people, and human hours.

## Named tests

- `tests/test_agent_time.py::test_two_agents_at_once_count_twice_as_work_and_once_as_time`
- `tests/test_agent_time.py::test_a_long_pause_is_waiting_and_a_running_command_is_work`
- `tests/test_agent_time.py::test_work_from_another_folder_counts_for_the_story_it_changed`
- `tests/test_agent_time.py::test_work_in_a_second_clone_and_its_worktrees_counts`
- `tests/test_agent_time.py::test_a_clone_of_another_repository_does_not_count`
- `tests/test_agent_time.py::test_codex_work_in_a_deleted_folder_counts_by_repository_and_branch`
- `tests/test_agent_time.py::test_claude_work_in_a_deleted_folder_counts_by_its_pull_request_branch`
- `tests/test_agent_time.py::test_a_branch_known_to_two_projects_ties_nothing`
- `tests/test_agent_time.py::test_a_recorded_worktree_add_names_a_deleted_folder`
- `tests/test_agent_time.py::test_shell_expansion_in_a_worktree_command_is_ignored`
- `tests/test_agent_time.py::test_a_reused_folder_counts_for_the_branch_of_its_time`
- `tests/test_agent_time.py::test_the_order_of_files_does_not_matter`
- `tests/test_agent_time.py::test_the_store_holds_no_path_or_address`
- `tests/test_agent_time.py::test_a_repository_without_an_origin_does_not_identify_another_checkout`
- `tests/test_agent_time.py::test_detached_worktrees_count_as_untied_and_do_not_claim_earlier_work`
- `tests/test_agent_time.py::test_a_later_codex_session_identifies_earlier_work_in_a_deleted_folder`
- `tests/test_agent_time.py::test_unknown_work_expires_but_later_identified_work_survives`
- `tests/test_agent_time.py::test_relative_worktree_command_can_resume_from_a_private_subdirectory`
- `tests/test_agent_time.py::test_work_without_a_story_is_shown_and_never_spread`
- `tests/test_agent_time.py::test_records_survive_deleted_sessions_and_hold_no_conversation`
- `tests/test_agent_time.py::test_the_size_before_work_began_is_kept`
- `tests/test_agent_time.py::test_too_few_finished_stories_give_no_range`
- `tests/test_agent_time.py::test_ranges_say_how_often_they_were_right`
- `tests/test_agent_time.py::test_thinking_between_commands_counts_where_the_commands_ran`
- `tests/test_agent_time.py::test_a_command_without_a_folder_returns_to_the_sessions_own`
- `tests/test_agent_time.py::test_waiting_after_a_finished_turn_is_not_work`
- `tests/test_agent_time.py::test_a_session_file_has_one_cursor_for_all_projects`
- `tests/test_agent_time.py::test_work_in_an_unknown_folder_is_stored_once`
- `tests/test_agent_time.py::test_a_project_registered_later_gets_earlier_work_without_reading_again`
- `tests/test_agent_time.py::test_work_stays_known_after_its_folder_and_session_are_deleted`
- `tests/test_agent_time.py::test_many_pieces_of_work_are_shown_quickly`
- `tests/test_agent_time.py::test_a_person_message_keeps_the_place_and_a_changed_cwd_names_another`
- `tests/test_agent_time.py::test_a_nested_registered_repository_owns_its_work`
- `tests/test_agent_time.py::test_a_missing_nested_worktree_does_not_count_for_its_parent_before_creation`
- `tests/test_agent_time.py::test_a_foreign_address_does_not_override_a_live_checkouts_branch`
- `tests/test_agent_time.py::test_the_hub_collects_in_a_process_of_its_own`
- `tests/test_agent_time.py::test_stopping_the_hub_stops_the_collector`
- `tests/test_agent_time.py::test_a_record_rewritten_in_place_is_read_again`
- `tests/test_agent_time.py::test_a_copied_entry_without_counted_time_hides_nothing`
- `tests/test_agent_time.py::test_bookkeeping_after_a_finished_turn_is_still_waiting`
- `tests/test_agent_time.py::test_a_running_command_counts_across_other_entries`
- `tests/test_agent_time.py::test_a_run_that_names_another_project_is_not_counted_here`
- `tests/test_agent_time.py::test_a_cut_list_of_pull_requests_is_asked_for_again`
- `tests/test_agent_time.py::test_an_unchanged_branch_is_compared_once`
- `tests/test_agent_time.py::test_an_open_story_shows_its_waiting_so_far`
- `tests/test_agent_time.py::test_a_path_or_address_is_no_model_name`
- `tests/test_agent_time.py::test_a_pipe_in_place_of_a_record_does_not_block`
- `web/tests/agent-time.spec.ts::a_story_shows_work_and_waiting_apart`
