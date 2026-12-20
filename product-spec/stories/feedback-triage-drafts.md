# Feedback triage drafts

> Status: shipped
> Deps: [feedback-capture](feedback-capture.md), [product-vision-file](product-vision-file.md)
> Release: R2
> Tags: product-loop, feedback, desktop-watcher

## Owner intent

Feedback is weighed against the vision first and the spec second (grill Q3 = A
with C as the second check). vizzer never calls a model; it follows the
desktop-watcher pattern of [capability-planning-chat](capability-planning-chat.md).
Split from the original triage story on owner ruling, 2026-12-20.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- New items land as untriaged. vizzer makes no model call.
- A desktop watcher drafts, per item: the capability (or none), a vision
  verdict (fits, extends, conflicts or outside) citing one clause id, a spec
  check (defect in something built, or new), a one-line reason and a neutral
  summary. Drafts are shown as **proposed** and never as fact.
- The page never claims an agent is working when none has been seen.

## Not included

Rulings and proposals ([Feedback rulings and proposals](feedback-rulings-proposals.md));
map counts ([Feedback on the map](feedback-map-counts.md)).

## Named tests

- `tests/test_feedback_triage.py::test_new_item_untriaged_no_model_call`
- `tests/test_feedback_triage.py::test_draft_verdict_marked_proposed_and_cites_clause`
- `tests/test_feedback_triage.py::test_page_never_claims_agent_working`
- `tests/test_feedback_triage.py::test_draft_summary_is_neutral_not_copied_from_raw`
- `tests/test_feedback_triage.py::test_drafts_merge_by_union`
- `tests/test_feedback_triage.py::test_concurrent_drafts_and_adds_all_survive`

## Validation — 2026-12-20

All six pass; the first five were committed failing before the code existed,
the sixth was added on reading it (draft writes did not take the ledger lock).
The watcher reads `vizzer feedback queue [--by NAME]` (untriaged items with
their raw text from the local cache, vision clause ids, capability ids, on
stdout only) and writes `vizzer feedback draft --item --capability --verdict
--clause --spec --reason --summary --by`. Drafts are appended to the ledger's
`drafts` list; a summary copied from the raw text is refused. `feedback.html`
shows each item's latest draft with a **Proposed** badge and says when a
drafting agent was last seen (a local `watcher.json`), never that one is working.
