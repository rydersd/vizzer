# Edit, translate and approve app strings in the table

> Status: specced
> Deps: [interface-copy-register](interface-copy-register.md)
> Release: R2
> Tags: product-loop, copy, localization

## Owner intent

Ryder, 28 Dec 2026: "vizzer gives app a platform to manage them, the review
process, localization etc."

## Acceptance

- On the served page a person can set an entry's kind, category, story and rule,
  for one row or for all selected rows at once.
- A person can propose new wording in any configured language, for each plural or
  device form. The app's current text stays visible beside it.
- Each text in each language is unreviewed, proposed, approved or sent back. The
  table filters by these, so "German, waiting for review" is one view.
- Sending back takes a reason, which stays with the text.
- An approval holds for the exact English and translation it was given for. If
  either changes, the text needs review again and the page says why.
- A proposal must keep the English text's placeholders, their types and the
  values they stand for (`%@`, `%lld`, `%1$@`). Otherwise it is refused with the
  difference named.
- When the same key and text is in another catalog, the person chooses whether
  the change covers both.
- Agents can propose from the command line. They cannot approve. An approval is
  given on the served page and records who gave it.
- A stale page never overwrites a newer change. It keeps what was typed and asks
  the person to look again.
- This review is separate from build acceptance and owner questions.
- The page never writes to the app's catalogs.

## Open

- Who may approve Japanese, German and French for illdraw.

## Approval

- 2026-12-28: Ryder approved all four stories ("build them all"), answering
  question:manage-app-strings-in-vizzer in the session.
