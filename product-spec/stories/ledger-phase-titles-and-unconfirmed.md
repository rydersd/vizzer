# Continuity-ledger phases: bounded titles, `[~]` and one-line `Now:`

> Status: building
> Deps: []
> Release: R1
> Tags: ledgers, adapters, regression

## Origin

`refresh` failed on a project whose continuity ledger held a 579-character
checkbox line, with `object detail title exceeds 500 characters`. Reading the
same ledgers also showed two lines of the owner's format that the adapter
silently dropped: `[~]` (built, not yet confirmed) and the one-line
`- Now: [→] …` / `- Next: [ ] …` forms.

## Acceptance criteria

- A ledger phase title is whitespace-collapsed and kept to 200 characters, with a
  trailing `…` when cut. The full text stays in the ledger file. `refresh` no
  longer fails on a long phase line.
- Item ids keep their per-ledger index, so two phases whose titles share their
  first 200 characters stay separate items.
- `[~]` reads as `in-flight`, in checkbox lists and in phase tables. It is not
  `shipped`.
- `- Done:`, `- Now:`, `- Next:` and `- Remaining:` lines that carry their own
  checkbox are phases. Other `- Label: [~] …` lines are not.
- Ledgers that use none of this parse exactly as before.

## Not included

Choosing a different title limit per project, or showing the untruncated phase
text on the dossier.

## Evidence

Not yet recorded. PR and integration commit to be added after merge.

## Named tests

- `tests/test_ledgers.py::test_unconfirmed_and_one_line_now_phases_and_long_titles`
