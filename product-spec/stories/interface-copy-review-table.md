# Edit, translate and approve app strings in the table

> Status: shipped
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
  - 2026-12-30: For the exception for named automated reviewers, see
    [Automated translation review](automated-translation-review.md).
- A stale page never overwrites a newer change. It keeps what was typed and asks
  the person to look again.
- This review is separate from build acceptance and owner questions.
- The page never writes to the app's catalogs.

## Open

- Who may approve Japanese, German and French for illdraw.

## Approval

- 2026-12-28: Ryder approved all four stories ("build them all"), answering
  question:manage-app-strings-in-vizzer in the session.

## Named tests

- `tests/test_copy_review.py` (every test in the file)
- `web/tests/copy-review.spec.ts` (every test in the file)

## Test contract

- `[[copy_reviewer]]` tables name who may approve or send back, and in which
  languages. Without any, texts can be proposed but nobody can decide. A name is
  a record of who acted on this machine, not a sign-in.
- An entry's `review` holds, per language and form, `state` (`missing`,
  `unreviewed`, `proposed`, `approved`, `sent back`), `text`, `inApp`, `by`,
  `reason`, `waiting` (approved but not in the app yet) and `reopened` (why an
  approval no longer holds).
- `propose_copy` and `decide_copy` in `vizzer.copy_register` append `propose`,
  `approve` and `return` events, each with the hashes of the English and the text
  it was given for. One bad change refuses the batch.
- `version` covers everything the page shows for an entry that a person can
  change. A change made against an older version is refused.
- The served page reads and saves through `/api/interface-copy`, with the same
  origin and token checks as the other endpoints. Opened as a file, it is read only.
