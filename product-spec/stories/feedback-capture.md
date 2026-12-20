# Feedback capture

> Status: shipped
> Deps: [product-vision-file](product-vision-file.md)
> Release: R2
> Tags: product-loop, feedback, adapters, privacy

## Owner intent

Ryder, 19 Dec 2026: "pull in details from the app store, and git issues as
feedback is submitted … really any feedback should be captured." Rulings:
raw feedback stays local and the verdict ledger goes into git (grill Q4);
GitHub issues and manual capture come first behind an adapter contract that App
Store Connect fits without change (Q5).

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- Feedback sources are adapters declared in project config. Two ship: GitHub
  issues (through `gh`, with labels or a query set in config) and manual capture
  (a `vizzer feedback add` command and a paste box in the served view). The
  paste box follows the served-write origin and CSRF rules of
  [capability-planning-chat](capability-planning-chat.md).
- Each captured item gets a stable id from its source id; capturing the same
  issue again updates it rather than duplicating it.
- Raw text, author names and attachments are kept in a local cache outside git.
  Nothing personal is written to a tracked file.
- A tracked, append-only feedback ledger holds per item: source, source id and
  capture date. A summary is added only by the person capturing it (manual) or
  by the desktop watcher at triage, and is never copied or truncated from raw
  text. Capability, verdict and ruling are added later.
- The ledger merges like the answer ledger, so two branches never lose
  entries. Its merge driver is installed by the same `answers install-merge`
  command, which learns the feedback ledger's path.
- Sources are read on `refresh` and on an optional poll at the autosync
  interval. Nothing listens beyond loopback; there are no webhooks.
- A source that fails (signed out, offline, rate limited) is shown as failed
  with its reason, never as "no feedback".

## Not included

App Store reviews and TestFlight feedback: deferred until the owner has a
read-only App Store Connect key and has named which apps are live. Triage
([Feedback triage drafts](feedback-triage-drafts.md)).

## Named tests

- `tests/test_feedback_capture.py::test_github_issue_recapture_updates_not_duplicates`
- `tests/test_feedback_capture.py::test_raw_text_and_authors_never_in_tracked_files`
- `tests/test_feedback_capture.py::test_ledger_merge_keeps_both_sides`
- `tests/test_feedback_capture.py::test_failed_source_shows_reason_not_empty`
- `tests/test_feedback_capture.py::test_adapters_declared_in_config`
- `tests/test_feedback_capture.py::test_manual_add_cli_and_paste_box`
- `tests/test_feedback_capture.py::test_paste_box_refuses_cross_origin_write`
- `tests/test_feedback_capture.py::test_poll_at_autosync_interval`
- `tests/test_feedback_capture.py::test_no_summary_text_from_raw_in_ledger`
- `tests/test_feedback_capture.py::test_gh_timeout_is_a_reported_failure`
- `tests/test_feedback_capture.py::test_refresh_survives_a_corrupt_feedback_ledger`
- `tests/test_feedback_capture.py::test_cache_dir_with_tracked_files_is_refused`
- `tests/test_feedback_capture.py::test_symlinked_cache_outside_project_is_refused`
- `tests/test_feedback_capture.py::test_concurrent_manual_adds_all_survive`
- `tests/test_feedback_capture.py::test_identical_manual_notes_are_distinct_items`
- `tests/test_feedback_capture.py::test_issue_limit_reached_is_reported`
- `tests/test_feedback_capture.py::test_cache_check_treats_path_literally_and_fails_closed`
- `tests/test_feedback_capture.py::test_symlink_inside_cache_is_refused`
- `tests/test_feedback_capture.py::test_manual_id_collision_is_retried`
- `tests/test_feedback_capture.py::test_served_feedback_page_has_paste_box`

## Validation — 2026-12-20

Twenty pass. The paste box is on the served feedback page (`feedback.html`),
added with [Feedback triage drafts](feedback-triage-drafts.md): it reads the
manual sources and CSRF token from `GET /api/feedback` and saves through
`POST /api/feedback`. The test checks the page markup and both routes; the
in-browser submit is on the owner's test list. The first nine were committed failing before the code
existed. The last two were added on reading the implementation: a hung `gh`
escaped as an uncaught timeout, and a corrupt ledger would have stopped
`refresh` instead of being reported. Sources are `[[feedback_source]]` tables
with `id`, `adapter` (`github_issues` or `manual`) and an optional `query`.
Raw items are cached under `feedback.cache_dir` (default
`vizzer/.feedback-cache`, which ignores itself); the ledger is at
`feedback.ledger_path` (default `vizzer/feedback-ledger.json`).

The PR #58 review (Codex sol) added the last five: a cache directory holding
files git already tracks is refused; paths resolve symlinks and must stay in
the project; ledger writes are locked; identical manual notes stay distinct
items; reaching `gh`'s 1000-issue limit is reported, not treated as complete.
Round two added the last three; see the [review record](../../docs/reviews/2026-12-20-pr58-feedback-capture-review.md).
