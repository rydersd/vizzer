# Feedback rulings and proposals

> Status: specced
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

- (planned) `tests/test_feedback_rulings.py::test_batch_ruling_accept_park_decline`
- (planned) `tests/test_feedback_rulings.py::test_conflicts_never_closes_without_ruling`
- (planned) `tests/test_feedback_rulings.py::test_accept_writes_proposal_not_spec_edit`
- (planned) `tests/test_feedback_rulings.py::test_repeat_report_attaches_to_existing_proposal`
