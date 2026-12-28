# Approved app strings are carried into the app

> Status: building
> Deps: [interface-copy-review-table](interface-copy-review-table.md)
> Release: R2
> Tags: product-loop, copy, localization

## Owner intent

Ryder, 28 Dec 2026: "app should store them", and "app maintians the strings,
vizzer gives app a platform to manage them."

## Acceptance

- `vizzer copy apply --to <checkout>` writes approved texts into the catalogs of
  that checkout. An agent then opens a normal pull request in the app.
- It shows what it would change first, and writes only when told to.
- Proposed, sent-back and out-of-date texts are never written.
- If any catalog text has changed since its approval, nothing is written and the
  entries are listed.
- Xcode's formatting and key order are kept, so the diff holds only the changed
  texts. The catalog's state for a written text is set to translated.
- It writes only to a checkout, never to a git ref, and never commits or pushes.
- Once the app's catalog holds an approved text, the page shows it as in the app.
- The README's Safety section names this as the one command that writes to an
  app's files.

## Approval

- 2026-12-28: Ryder approved all four stories ("build them all"), answering
  question:manage-app-strings-in-vizzer in the session.

## Named tests

- `tests/test_copy_apply.py` (every test in the file)

## Test contract

- `apply_copy(root, checkout, write=False)` in `vizzer.copy_apply` returns
  `changes` (catalog, key, language, form, before, after), `skipped` (approved
  texts that cannot go in yet, with the reason) and `written`.
- `vizzer copy apply --to CHECKOUT [--write] [--root ROOT]` prints the changes and
  writes only with `--write`.
- A text is judged against the checkout, not against the ref the page reads: its
  English and its current text must be the ones it was approved for.
- A translation with several forms goes in once its `other` form is approved or
  already there.
- The catalog is edited as text. Every byte outside the changed texts stays, and
  the result is read back and compared before it replaces the file.
- The checkout must be a git work tree, and a catalog that would change must have
  no uncommitted edits, so the change can always be undone with git.
