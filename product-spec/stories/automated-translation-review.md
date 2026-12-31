# An automated reviewer can approve translations

> Status: shipped
> Deps: [interface-copy-review-table](interface-copy-review-table.md), [user-interface-text-discussion](user-interface-text-discussion.md)
> Release: R2
> Tags: copy, localization, review

## Owner intent

Ryder, 30 Dec 2026, asked who may approve German, French and Japanese
(`question:who-approves-translations`):

> We will automate testing, advesarial review for each language using either claude or codex, acting as a native speaker in each language, and taking offense to bad translations.

This replaces one rule of [the review table](interface-copy-review-table.md),
"Agents can propose from the command line. They cannot approve.", for named
automated reviewers only.

## Behavior

A project can name an automated reviewer and its languages. Its verdicts are
filed from the command line, many at a time. The page says that a review was
automated, so nobody mistakes it for a person's.

## Acceptance

1. A `[[copy_reviewer]]` whose name ends in `.auto` is an automated reviewer. The
   name alone decides it, so a settings change never turns an old decision by a
   person into an automated one, or the reverse. It must name its languages, and
   the catalog's source language cannot be one of them.
2. `vizzer copy review FILE --by NAME` files approvals and send-backs from a JSON
   array. Only an automated reviewer can use it. The other commands still cannot
   approve.
3. Each verdict carries the translation the reviewer read and the English it was
   checked against. If either is not the current text, the batch is refused and
   the text is named. One bad verdict refuses the batch and writes nothing.
4. A reviewer cannot approve or send back wording it proposed itself, also after
   another reviewer has decided it or someone else has proposed the same.
5. An automated reviewer cannot decide wording that a person has approved or sent
   back, even when the same wording is proposed again or the English changes. It
   cannot decide a text with an open discussion for that language or for the
   whole text. Different wording proposed after a person's decision can be reviewed.
6. The served page never offers an automated reviewer's name as the person who is
   acting, and refuses a decision sent under that name.
7. On the page, a text decided this way reads "Approved by automated review" or
   "Sent back by automated review", with the reviewer's name. A person can still
   approve it, send it back or propose other wording. A page that cannot show the
   reviewed wording is told to reload.
8. The register's format does not change.

## Approval

- 2026-12-30: the owner's answer quoted above.

## Named tests

- `tests/test_copy_automated_review.py` (every test in the file)
- `web/tests/copy-review.spec.ts`: `an_automated_review_is_named_as_one`

## Not included

- The reviewer itself. A project runs its own and files the verdicts.
- Whether a language also needs a person to read it before release. That is the
  project's rule.
