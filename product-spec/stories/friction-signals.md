# Friction signals

> Status: shipped
> Deps: []
> Release: R2
> Tags: product-loop, friction, activity

## Owner intent

Ryder, 19 Dec 2026: "can we highlight and discern patterns where the dev gets
stuck?" Ruling (grill Q9 = A): signals measured against the project's own
history. Split from the original friction story on owner ruling, 2026-12-20.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- Before each signal is built, a spike confirms its data source exists in
  vizzer's inputs; a signal without a source is dropped from this story and
  recorded as a gap, not faked.
- vizzer computes, per Story, against the project's own history:
  - loops: touched in three or more sessions with no status change;
  - dwell: in building more than twice the median for Stories in the same epic;
  - rework: two or more review rounds, a reopening or a reverted merge;
  - waiting: a blocker or owner question older than the project's median
    answer time;
  - attempts: repeated failed test or build attempts, read through a
    configured adapter (none configured: shown as unavailable, not as zero).
- With too little history for a signal's baseline, that signal is shown as
  "not enough history", not as zero.

## Named tests

- `tests/test_friction.py::test_dwell_signal`
- `tests/test_friction.py::test_rework_signal`
- `tests/test_friction.py::test_missing_attempts_adapter_shows_unavailable`
- `tests/test_friction.py::test_attempts_signal_from_configured_log`
- `tests/test_friction.py::test_insufficient_history_not_zero`
- `tests/test_friction_gaps.py::test_loops_signal_from_session_ledger`
- `tests/test_friction_gaps.py::test_loops_unavailable_without_a_session_ledger`
- `tests/test_friction_gaps.py::test_session_touches_are_hashed_and_union_across_machines`
- `tests/test_friction_gaps.py::test_refresh_records_touches_from_the_local_history_cache`
- `tests/test_friction_gaps.py::test_refresh_never_creates_a_history_cache`
- `tests/test_friction_gaps.py::test_waiting_signal_from_question_times`
- `tests/test_friction_gaps.py::test_waiting_needs_four_answered_questions`
- `tests/test_friction_gaps.py::test_blocked_since_is_read_from_the_activity_feed`
- `tests/test_friction_gaps.py::test_blocked_work_older_than_median_answer_time_fires`
- `tests/test_friction_gaps.py::test_merge_log_records_reverts_and_paths`
- `tests/test_friction_gaps.py::test_rework_fires_for_a_story_whose_merge_was_reverted`

## Gaps (spike, 2026-12-20)

The spike checked each signal's data source in vizzer's inputs. Per the first
acceptance line, signals without a project-level source are not faked:

- **loops**: gap. Session touches live only in the machine-local history cache
  (`~/.cache/vizzer/history-*`), not in project files, so a view built from
  them would differ per machine. Needs a project-level session ledger first.
- **waiting**: gap. Owner answers carry `answeredAt`, but owner questions have
  no durable asked time, so no answer-time median exists.
- **rework, reverted merges**: gap. The merge ledger records no reverts.
  Review rounds and reopenings are built.
- **attempts**: no adapter exists yet. This story adds `friction.attempts_path`
  (a JSONL log of `{story, at, kind, outcome}`); with none configured the signal
  is unavailable.

Gaps show as `gap` with their reason, never as zero.

## Gaps closed (owner 2026-12-20: "close gaps now")

- **loops**: refresh copies story touches from the machine-local session
  history cache, only when that cache already exists, into a project ledger
  (`friction.sessions_path`, default `vizzer/session-touches.json`). Session ids
  are stored hashed; ledgers from several machines union, keeping the earliest
  touch. Loops fire at three or more sessions after the Story's last lifecycle
  change, for Stories not done. No ledger yet: unavailable, never zero.
- **waiting**: asked time is the question's `raisedAt` in the activity feed,
  else the commit that introduced it; answered time is the answer ledger's
  `answeredAt`. The median needs four answered questions. Blocked work carries
  an optional `blockedSince` in the activity feed.
- **reverted merges**: the merge ledger records, per merge, the Stories whose
  files it changed and the PR a revert merge reverted.

## Validation

`tests/test_friction.py` covers dwell, rework (review rounds, reopenings) and
attempts, and "not enough history" in place of zero. `tests/test_friction_gaps.py`
covers the closed gaps: loops from the hashed, cross-machine session ledger that
refresh fills only from an existing local cache; waiting from question asked and
answered times and `blockedSince`; and rework from reverted merges recorded in
the merge ledger. Both files pass on Python 3.12 and 3.9.
