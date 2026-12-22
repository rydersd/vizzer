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
- A phase id is `phase:<ledger>/<NN>-<slug>`: `NN` is its position among the ledger's
  phases and does not depend on its marker, so `[→]`, `[~]` and `[x]` keep one id.
  One-line labelled phases (`- Now: [→] …`), which were skipped before, are numbered
  apart (`01x01-…`, after phase 01) and never renumber the others. The slug comes
  from the whole title, not the cut one, and two phases whose titles share their
  first 200 characters stay separate items.
- Known cost: a ledger that already holds `[~]` lines now counts them, so phases after
  a `[~]` line take the next number once. Ledgers without `[~]` keep every id.
- `[~]` reads as `in-flight`, in checkbox lists and in phase tables. It is not
  `shipped`.
- `- Done:`, `- Now:`, `- Next:` and `- Remaining:` lines that carry their own
  checkbox are phases. Other `- Label: [~] …` lines are not.
- A `## Done`/`## Now`/`## Next` section that mixes `[~]` or labelled lines with plain
  bullets keeps both, in written order; labelled one-line phases are read even when
  phase headings exist, and a labelled line never joins the line after it.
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
- `tests/test_ledgers.py::test_a_phase_keeps_its_id_as_its_marker_moves_from_building_to_unconfirmed_to_shipped`
- `tests/test_ledgers.py::test_one_line_phases_are_numbered_apart_and_never_renumber_the_rest`
- `tests/test_ledgers.py::test_heading_entries_keep_the_ids_they_had_before_tilde_was_read`
- `tests/test_ledgers.py::test_a_labelled_line_under_a_phase_heading_is_one_phase_not_two`
- `tests/test_ledgers.py::test_an_empty_labelled_line_does_not_swallow_the_next_line`
- `tests/test_ledgers.py::test_the_id_slug_comes_from_the_whole_title_not_the_cut_one`
- `tests/test_ledgers.py::test_unconfirmed_phase_under_a_heading_keeps_the_plain_entries`
- `tests/test_ledgers.py::test_one_line_now_is_read_when_phase_headings_exist_elsewhere`
- `tests/test_ledgers.py::test_the_ledger_table_names_the_phase_in_progress_over_one_awaiting_confirmation`
