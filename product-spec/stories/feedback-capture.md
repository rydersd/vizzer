# Feedback capture

> Status: specced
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

- (planned) `tests/test_feedback_capture.py::test_github_issue_recapture_updates_not_duplicates`
- (planned) `tests/test_feedback_capture.py::test_raw_text_and_authors_never_in_tracked_files`
- (planned) `tests/test_feedback_capture.py::test_ledger_merge_keeps_both_sides`
- (planned) `tests/test_feedback_capture.py::test_failed_source_shows_reason_not_empty`
- (planned) `tests/test_feedback_capture.py::test_adapters_declared_in_config`
- (planned) `tests/test_feedback_capture.py::test_manual_add_cli_and_paste_box`
- (planned) `tests/test_feedback_capture.py::test_paste_box_refuses_cross_origin_write`
- (planned) `tests/test_feedback_capture.py::test_poll_at_autosync_interval`
- (planned) `tests/test_feedback_capture.py::test_no_summary_text_from_raw_in_ledger`
