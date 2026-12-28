# Approved app strings are carried into the app

> Status: specced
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
