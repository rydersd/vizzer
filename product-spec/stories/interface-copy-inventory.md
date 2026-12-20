# Interface copy inventory

> Status: shipped
> Deps: [react-view-platform](react-view-platform.md)
> Release: R2
> Tags: product-loop, docs, copy

## Owner intent

Ryder, 20 Dec 2026: "track interface messages and microcopy. e.g. store all the
tool descriptions in illdraw, and interface messages e.g. drying the wet media
resets the undos." And: "The info/error messages should be filterable and
organized by category and displayed in a filterable datatable."

## Acceptance

- vizzer reads a project's interface copy through a configured adapter: an
  Xcode String Catalog (`.xcstrings`) first. No adapter configured: shown as
  unavailable.
- Each entry carries its text, kind (info, warning, error, tool description,
  label), category, owning Story or capability, and the rule it states, if any.
  Ownership comes from a Story id in the catalog comment; an entry without one
  is listed as unowned, never guessed.
- A data table (TanStack Table on the React view platform) groups entries by
  category and filters by kind, category, owner and "unowned", with keyword
  search across the text.
- A Story change flags the copy it owns, and a copy change flags its Story.

## Named tests

- `tests/test_copy_inventory.py::test_xcstrings_adapter_reads_entries`
- `tests/test_copy_inventory.py::test_unowned_entries_are_listed_not_guessed`
- `tests/test_copy_inventory.py::test_story_change_flags_owned_copy`
- `tests/test_copy_inventory.py::test_no_adapter_is_unavailable`
- `tests/test_copy_inventory.py::test_confirming_a_story_clears_both_flags`
- `tests/test_copy_inventory_review.py` covers metadata parsing, source-language
  variations, scoped Story lookup, concurrent confirmation, and symlink-race
  resistance.
- `web/tests/copy-table.test.tsx::filters_and_groups_by_category`
- `web/tests/copy-table.test.tsx::keyword_search_ignores_host_locale_casing`
- `web/tests/copy-empty-state.test.tsx::empty_catalog_shows_a_message_instead_of_a_blank_table`
- `tests/test_copy_view.py::test_copy_view_renders_react_bundle_with_escaped_props`
- `tests/test_copy_view.py::test_copy_view_without_adapter_is_unavailable`
- `tests/test_copy_view.py::test_copy_view_is_read_only`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).

## Test contract

- `read_interface_copy(root: Path) -> dict` reads `[interface_copy]` from
  `vizzer/vizzer.toml`: `adapter = "xcstrings"`, `catalog_path`, and
  `confirmation_ledger_path`. No adapter returns
  `{"available": false, "entries": [], "stories": {}}`.
- The `.xcstrings` catalog is JSON with `sourceLanguage` and `strings`; each
  entry comment uses semicolon-separated fields such as
  `story:wet-media-undo; kind:warning; category:wet-media; rule:...`.
  Only `story`, `kind`, `category`, and `rule` are valid; duplicates and unknown
  fields are catalog errors that name the offending key. `rule:` must be the
  last field and consumes the rest of the comment verbatim, so its rule text may
  contain semicolons.
  `story:` is optional and becomes `owner: null` when absent; it is never
  inferred. Returned entries have `key`, `text`, `kind`, `category`, `owner`,
  `rule`, and `storyChanged`. A source-language plural uses its `other` form;
  a device variation uses the first sorted form. Variation entries include a
  sorted `variants` list. A missing usable source-language text is a catalog
  error naming the entry key.
- `confirmation_ledger_path` is a tracked schema-1 JSON file with
  `confirmations[story-id].story_sha256` (the Story source bytes) and
  `copy_sha256` (the SHA-256 of canonical JSON: sorted owned entry records
  with `key`, `text`, `kind`, `category`, `owner`, and `rule` (plus `variants`
  when present), using compact sorted-key encoding). `storyChanged` compares the first; returned
  `stories[story-id]["copyChanged"]` compares the second. An owner without a
  confirmation baseline has neither change flag set.
- `confirm_interface_copy(root, story_id)` records the current Story and copy
  hashes for that owner in the confirmation ledger under a sibling advisory
  lock (atomic write), clearing both flags until either changes again. Story
  source lookup uses only the configured spec-tree adapter, so unrelated source
  failures do not block list or confirm. Exposed as
  `vizzer copy confirm <story-id>`.

## Test contract (proposed)

- `web/src/views/copy/copy-table-model.ts` exports `CopyEntry`,
  `CopyTableFilters`, and `createCopyTable(entries, filters)`. It is a pure
  `@tanstack/table-core` model: its final row model groups by `category`, with
  category groups sorted ascending by category text. `CopyEntry` is the entry
  shape returned by `read_interface_copy` (`key`, `text`, `kind`, `category`,
  `owner`, `rule`, `storyChanged`, and optional `variants`).
- `CopyTableFilters` has optional exact-match `kind`, `category`, and `owner`
  fields, an `unowned` boolean, and a `keyword` string. `unowned: true` retains
  only `owner === null`; absent or false leaves ownership unconstrained.
  Non-empty keyword matching is a case-insensitive substring search of
  `entry.text` only. Every active filter is combined with AND.
- `web/src/views/copy/entry.tsx` reads `CopyProps` and
  `web/src/views/copy/copy.tsx` renders it. `CopyProps` comes from
  `src/vizzer/render/copy_view.py` as `{available, entries, stories}`, exactly
  the `read_interface_copy(root)` result. The Python renderer is registered as
  `copy` in `render_all`, always writes `copy.html`, places
  `data-vizzer-view="copy"` on the HTML root, and follows the vision renderer's
  two-script escaped-JSON pattern. With no adapter its props are
  `{available: false, entries: [], stories: {}}` and the React view shows the
  unavailable state.
- Add the `copy` entry point to `web/vite.config.ts`, and add `copy.js` and
  `copy.css` to `web/scripts/sync-bundles.mjs` so the committed package-data
  bundle is synchronized into `src/vizzer/render/web/`. The existing
  `tests/test_web_bundles.py::test_committed_bundles_match_source` compares the
  full built and committed file sets, so those two artifacts are covered by the
  same reproducibility check.
