# Feedback rulings and proposals

> Status: shipped
> Deps: [feedback-triage-drafts](feedback-triage-drafts.md)
> Release: R2
> Tags: product-loop, feedback, rulings

## Owner intent

Ruling on grill Q6: "team or lead weighs options." Accepted items become
proposals, never spec edits. Split from the original triage story on owner
ruling, 2026-12-20. Friction patterns are ruled through the same flow.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- The team or lead rules on drafts in batches: accept, park or decline.
- A `conflicts` verdict never closes without a ruling.
- An accepted defect becomes a bug-gap story proposal; accepted new work that
  fits or extends the intent becomes a story or amendment proposal. Proposals
  are written to the project's tracked proposal queue, never to `product-spec/`.
- A repeat report attaches to the existing proposal and raises its count
  instead of creating a new one.
- Rulings are appended to the feedback ledger with who ruled and when.

## Named tests

- `tests/test_feedback_rulings.py::test_batch_ruling_accept_park_decline`
- `tests/test_feedback_rulings.py::test_conflicts_never_closes_without_ruling`
- `tests/test_feedback_rulings.py::test_accept_writes_proposal_not_spec_edit`
- `tests/test_feedback_rulings.py::test_repeat_report_attaches_to_existing_proposal`
- `tests/test_feedback_rulings.py::test_latest_ruling_is_by_time_not_merge_order`

## Validation — 2026-12-20

All five pass; the first four were committed failing before the code existed,
the fifth was added on reading it (the latest ruling was taken by list order,
which a union merge does not preserve). The lead rules with `vizzer feedback
rule --by NAME --accept ITEM[=PROPOSAL] --park ITEM --decline ITEM`; a batch is
all-or-nothing and only drafted items can be ruled. Rulings are appended to
the ledger's `rulings` list with `by` and a UTC `ruled` time. Proposals are
derived from accept rulings: a defect becomes a `bug-gap`, new work becomes a
`story`, or an `amendment` when it names a capability. They are written to the
tracked `vizzer/views/proposal-queue.md`, never to `product-spec/`.
`ITEM=PROPOSAL` attaches a repeat report and raises the count.

Default taken without an owner ruling: a `conflicts` or `outside` verdict
cannot be accepted. It stays under "Awaiting ruling" until it is parked or
declined. Accepting work the vision rules out would need a vision amendment
first.
