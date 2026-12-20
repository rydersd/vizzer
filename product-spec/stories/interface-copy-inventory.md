# Interface copy inventory

> Status: specced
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
- (planned) `web/tests/copy-table.test.tsx::filters_and_groups_by_category`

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
