# TestFlight and App Store feedback capture

> Status: shipped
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

- `tests/test_feedback_asc.py::test_unconfigured_source_is_not_zero`
- `tests/test_feedback_asc.py::test_key_inside_project_is_refused`
- `tests/test_feedback_asc.py::test_private_text_stays_in_cache`
- `tests/test_feedback_asc.py::test_manual_import_matches_api_shape`
- `tests/test_feedback_asc.py::test_confirmed_themes_match_new_items`
- `tests/test_feedback_asc.py::test_api_token_is_signed_without_reading_the_key_into_vizzer`
- `tests/test_feedback_asc.py::test_owner_can_merge_a_proposed_theme_into_a_confirmed_one`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).

## Test contract

- `[feedback.app_store_connect]` has `app_id`, `issuer_id`, `key_id`, an absolute external `key_path`, and `sources` containing `testflight` and/or `reviews`.
- `capture(cfg, root, *, runner=None, app_store_fetcher=None, today=None)` accepts an injected `app_store_fetcher(endpoint) -> API-shaped dict`; it reports unconfigured App Store sources with `state = "not configured"` and `captured = None`.
- App Store items use ledger sources `app-store-testflight` and `app-store-reviews`; `import_app_store_export(cfg, root, *, documents, today=None)` accepts the same endpoint-to-document shape without App Store configuration and returns the normalized new ledger entries.
- `add_theme_proposal(cfg, root, *, item, capability, label, by, today=None)`, `confirm_theme(cfg, root, *, proposal_id, by, today=None)`, and `match_confirmed_themes(cfg, root, *, item, capability, candidates)` record owner-confirmed themes and return matching `{id, label, state}` rows without raw feedback text.
- `tests/test_feedback_asc_review.py` names six security and correctness regressions: `test_asc_fetch_refuses_redirects`, `test_asc_fetch_caps_response_size`, `test_theme_label_refused_when_cache_text_missing`, `test_key_path_inside_project_refused_even_through_symlinks`, `test_asc_endpoints_are_scoped_to_app_id`, and `test_theme_proposal_checks_asc_attribute_text`.

## Validation

The original seven named tests cover unconfigured source state, key placement,
private-cache boundaries, export/API normalization, confirmed-theme matching,
ES256 token shape, and theme alias merging. The five ASC security regressions
above extend that contract. Status remains `specced` pending review.
