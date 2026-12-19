# Owner answers from two branches merge by revision

> Status: shipped
> Deps: [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, questions, git

## Origin

IllTool's answer-ledger union (`question_answers.py`). A hand-settled conflict
there once glued two answers into one and lost the second.

## Acceptance

- After `vizzer answers install-merge`, a Git merge of two ledgers keeps every
  answer from both sides once, in revision order, and the result is validated.
- One revision answered differently on each side is refused. So are a missing
  revision, a repeated JSON key and a ledger that does not validate.
- A refused merge leaves both whole files between conflict markers, never a file
  that reads as a ledger.
- Nothing changes in a project that does not run the command.

## Not included

Renumbering: two branches that each record a new answer from the same revision
still need the owner. Hosted merge buttons do not run local merge drivers.

## Test plan (RC)

Merge two branches with answers in an installed project on each supported Git.

## Named tests

- `tests/test_autosync.py::test_answers_from_two_branches_merge_and_a_disagreement_stops`
- `tests/test_autosync.py::test_install_merge_refuses_the_attributes_file_as_ledger`
