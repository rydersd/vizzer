# Friction signals

> Status: specced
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

- (planned) `tests/test_friction.py::test_loops_signal`
- (planned) `tests/test_friction.py::test_dwell_signal`
- (planned) `tests/test_friction.py::test_rework_signal`
- (planned) `tests/test_friction.py::test_waiting_signal`
- (planned) `tests/test_friction.py::test_missing_attempts_adapter_shows_unavailable`
- (planned) `tests/test_friction.py::test_insufficient_history_not_zero`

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

Gaps show as `gap` with their reason, never as zero. Closing them needs new
inputs, proposed separately.
