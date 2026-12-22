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
- Item ids that exist today do not change. Phases the adapter used to skip (`[~]`
  and labelled one-line phases) are numbered on their own, `x01-`, `x02-`, so they
  never renumber the rest. The id slug comes from the whole title, not the cut one,
  and two phases whose titles share their first 200 characters stay separate items.
- `[~]` reads as `in-flight`, in checkbox lists and in phase tables. It is not
  `shipped`.
- `- Done:`, `- Now:`, `- Next:` and `- Remaining:` lines that carry their own
  checkbox are phases. Other `- Label: [~] …` lines are not.
- A `## Done`/`## Now`/`## Next` section that mixes `[~]` lines with plain bullets
  keeps both; labelled one-line phases are read even when phase headings exist.
- The ledger table names the phase being worked (`building`) ahead of one that is
  built and awaiting confirmation (`in-flight`).
- Ledgers that use none of this parse exactly as before.

## Not included

Choosing a different title limit per project, or showing the untruncated phase
text on the dossier.

## Evidence

Not yet recorded. PR and integration commit to be added after merge.

## Named tests

- `tests/test_ledgers.py::test_unconfirmed_and_one_line_now_phases_and_long_titles`
- `tests/test_ledgers.py::test_a_newly_read_phase_does_not_renumber_ids_that_already_exist`
- `tests/test_ledgers.py::test_the_id_slug_comes_from_the_whole_title_not_the_cut_one`
- `tests/test_ledgers.py::test_unconfirmed_phase_under_a_heading_keeps_the_plain_entries`
- `tests/test_ledgers.py::test_one_line_now_is_read_when_phase_headings_exist_elsewhere`
- `tests/test_ledgers.py::test_the_ledger_table_names_the_phase_in_progress_over_one_awaiting_confirmation`
