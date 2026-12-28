# Interface copy shows every app string and language

> Status: building
> Deps: [interface-copy-inventory](interface-copy-inventory.md)
> Release: R2
> Tags: product-loop, copy, localization

First of four stories:
this one, [register](interface-copy-register.md), [editing and
approval](interface-copy-review-table.md), [carrying approved text into the
app](interface-copy-apply.md).

## Owner intent

Ryder, 28 Dec 2026: "app should store them and vizzer should register and allow
the user to manage them in a data table." And: "app maintians the strings,
vizzer gives app a platform to manage them, the review process, localization
etc."

## What is missing (checked 2026-12-28)

The shipped reader refuses both illdraw catalogs (2,043 Mac and 1,608 iPad
entries), because it treats every comment as metadata. It also takes one
catalog, reads only the working tree, and shows only the source language.

## Acceptance

- A project can name several String Catalogs, each with a title. The existing
  single `catalog_path` keeps working.
- An entry is identified by its catalog and key. The same key in two catalogs
  is two entries, each saying which other catalog also has it.
- A comment is metadata only when its first field is `story`, `kind`,
  `category` or `rule`. Any other comment is shown as a note saying where the
  text appears. Metadata comments stay as strict as today.
- Each entry shows its text in every language, with the catalog's own state,
  and says which languages are missing. The page can filter to entries missing
  a language. The catalog's "translated" is never shown as "approved".
- Plural and device forms are listed separately, in every language.
- Catalogs can be read from a git ref. The page shows the ref, its commit and
  date. Vizzer never fetches, and refuses a ref that starts with `-`.
- The constellation links to the page, and the page updates when a catalog or
  the ref's commit changes.
- With 4,000 entries, typing, filtering and paging each finish within 60 ms.
- Existing confirmations and their two change flags keep working. They follow the
  source text; a changed translation does not flag the Story, because the review in
  [editing and approval](interface-copy-review-table.md) covers translations.
- Catalogs of one project share one source language; otherwise the page says which
  one differs.
- A folder can be registered with the hub only for its strings. With
  `questions.enabled = false` it lists no owner questions, and `vizzer ask`
  refuses it.

## Not included

Changing anything. The page stays read-only in this story.

## Approval

- 2026-12-28: Ryder approved all four stories ("build them all"), answering
  question:manage-app-strings-in-vizzer in the session.

## Named tests

- `tests/test_copy_catalogs.py` (every test in the file)
- `tests/test_hub_no_questions.py` (every test in the file)
- `web/tests/copy-catalogs.test.tsx` (every test in the file)

## Test contract

- Catalogs are `[[copy_catalog]]` tables with `id`, `title` and `path`. They
  cannot be combined with `interface_copy.catalog_path`. `interface_copy.languages`
  lists the languages the app means to ship, and `interface_copy.ref` names a git
  ref.
- `read_interface_copy` adds `catalogs`, `sourceLanguage`, `languages` and, with a
  ref, `ref` (`name`, `commit`, `date`). With `[[copy_catalog]]`, each entry adds
  `catalog`, `alsoIn`, `note`, `languages` and `missing`. A project that uses
  `catalog_path` keeps the entry shape of the shipped story, plus `note` when its
  comment is a note.
