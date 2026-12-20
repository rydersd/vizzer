# Release dates and forecast

> Status: shipped
> Deps: [stage-story-map](stage-story-map.md)
> Release: R2
> Tags: product-loop, releases, velocity

## Owner intent

Grill Q11 = A: the person who owns a date sets it, and the data shows how
realistic it is. Test points are events, not dates.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- A release entry in config can carry a target date and a state, `proposed` or
  `committed`. A bare release id (`"R1"`) keeps working as a release with no date.
- A target becomes `committed` when the owner or lead sets `state =
  "committed"` in config; vizzer never commits a date.
- vizzer computes a forecast from Stories shipped per week over the last eight
  weeks (reusing the velocity view's lead-time data) and the release's remaining
  Stories and shows it beside the target, labelled as a forecast. It never
  replaces the target.
- A release whose forecast passes a committed target is flagged in `check`
  and exposed for the release guide to show.
- With fewer than four weeks of history, the view says so instead of showing a
  date.
- Forecasts take the current date from an injectable clock so tests are not
  time-dependent.

## Named tests

- `tests/test_release_dates.py::test_bare_release_id_still_parses`
- `tests/test_release_dates.py::test_forecast_shown_beside_target_never_replacing`
- `tests/test_release_dates.py::test_slip_past_committed_target_flagged_in_check`
- `tests/test_release_dates.py::test_commit_state_only_from_config`
- `tests/test_release_dates.py::test_insufficient_history_says_so`

## Validation

- 2026-12-20: `tests/test_release_dates.py` (5 tests) green with `test_velocity`,
  `test_stage_map`, `test_cli` and `test_config` (106 passed). Views take "today"
  from the newest recorded history event, never the wall clock, so a refresh
  is deterministic; `check` takes it from `vizzer.release_dates.today()`.
