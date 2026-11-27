# Story graph agent-written summaries

> Status: specced
> Deps: [story-graph-store](story-graph-store.md)
> Release: R1
> Tags: story-graph

## Origin

[Story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md) (section "Summaries"), approved by the owner on 2026-11-27. Built by Task 5 of the [Story graph plan](../../docs/superpowers/plans/2026-11-27-story-graph.md).

## Acceptance

- Long text is summarised by whichever LLM is working with Vizzer, in about two sentences, and the summary shows on the node. Nodes with short text show the text itself.
- The mechanism mirrors owner questions, model-neutral (designer call): `story summaries pending` prints a packet of each node whose combined text (its `story` and `script` folders and its prompts) is longer than about 600 characters and has no summary for the current text hash; the agent submits summaries with `story summaries write`.
- Vizzer validates each: the node exists, the hash still matches the text, at most two sentences and about 320 characters. The summary is stored in `<store>/summaries.json` with the hash, time and model name as metadata only.
- The install note tells any agent to clear pending summaries during a refresh. For Spurious Interrupt it is written into the project's `AGENTS.md` as Vizzer's managed block, after a backup copy of `AGENTS.md` is made (owner ruling 2026-11-27 ("start with your recs")).
- When the text changes, the old summary stays on the node marked stale until replaced.
- The owner can type a summary by hand; a hand-written summary is pinned and never regenerated. Pinning is owner-only and served through a pin route.
- Nodes with no text of their own get a summary rolled up from their children's summaries, by the same packet mechanism. Movement and scene cards prefer the roll-up once any child has a summary, falling back to their own text (owner ruling 2026-11-27 ("start with your recs")).
- Each summary record is checked on its own: an invalid record is rejected with its reason and the valid ones in the batch are stored (owner ruling 2026-11-27 ("start with your recs")). A sentence does not end at a short abbreviation such as `Mr` or `Dr` (assessment).
- Summaries update on refresh, not as the owner types.
- An LLM summary never becomes story canon: it does not change a node's `state`.

## Named tests

- (planned) `tests/test_story_graph_summaries.py::test_long_text_is_pending_short_is_not`
- (planned) `tests/test_story_graph_summaries.py::test_write_then_not_pending`
- (planned) `tests/test_story_graph_summaries.py::test_text_change_marks_stale_and_pending_again`
- (planned) `tests/test_story_graph_summaries.py::test_three_sentences_rejects_that_record_only`
- (planned) `tests/test_story_graph_summaries.py::test_abbreviations_are_not_sentence_ends` (assessment)
- (planned) `tests/test_story_graph_summaries.py::test_stale_hash_rejected`
- (planned) `tests/test_story_graph_summaries.py::test_pinned_is_never_pending_or_overwritten`
- (planned) `tests/test_story_graph_summaries.py::test_rollup_from_child_summaries`
- (planned) `tests/test_story_graph_summaries.py::test_movement_prefers_rollup_over_own_text` (ruling)
- (planned) `tests/test_story_graph_summaries.py::test_binary_and_oversize_files_are_skipped`
- (planned) `tests/test_story_graph_http.py::test_pin_summary_route` (assessment)

## Open contract questions

- Resolved 2026-11-27 (owner ruling 2026-11-27 ("start with your recs")): the AGENTS.md note goes in after a backup copy, and a bad record no longer rejects the whole batch.
