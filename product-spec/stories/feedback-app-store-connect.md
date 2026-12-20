# TestFlight and App Store feedback capture

> Status: specced
> Deps: [feedback-capture](feedback-capture.md)
> Release: R2
> Tags: product-loop, feedback, docs

## Owner intent

Ryder, 20 Dec 2026: "we can pull in questions we get from test flight, app
store etc and understand themes." And: "app store connect is optional for
projects that need it. part of the config."

## Acceptance

- An optional `[feedback.app_store_connect]` config (`app_id`, `issuer_id`,
  `key_id`, `key_path`, `sources` = testflight and/or reviews). A project
  without it shows these sources as "not configured", never as zero.
- vizzer refuses a `key_path` inside the project or tracked by git, reads the
  key without copying or printing it, and fetches TestFlight feedback and App
  Store customer reviews read-only.
- Fetched text, names and screenshots go to the existing machine-local private
  cache. The repo tracks only ids, the capability each item maps to and its
  confirmed theme.
- Exported feedback can be imported by hand with or without the API.
- Each item maps to a capability through the existing per-capability counts.
  An agent proposes themes per capability; the owner confirms or merges them
  into a tracked theme ledger, and later items match existing themes.

## Named tests

- (planned) `tests/test_feedback_asc.py::test_unconfigured_source_is_not_zero`
- (planned) `tests/test_feedback_asc.py::test_key_inside_project_is_refused`
- (planned) `tests/test_feedback_asc.py::test_private_text_stays_in_cache`
- (planned) `tests/test_feedback_asc.py::test_manual_import_matches_api_shape`
- (planned) `tests/test_feedback_asc.py::test_confirmed_themes_match_new_items`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).
