# Seed placement suggestions as owner questions

> Status: specced
> Deps: [story-graph-seed](story-graph-seed.md), [story-graph-view](story-graph-view.md)
> Release: R1
> Tags: story-graph

## Origin

The owner asked for it on 2026-11-28, after the first real seed left 11 items unplaced, among them 40 of the opening scene's 41 numbered prompts. The requests, in order:

- "learn matching while seeding"
- "seed can suggest. put them in questions"
- "use vizzer's question mechanism. when questions pop up show them on the graph."

Learning from the owner's corrections is out of scope ("seed can suggest").

A throwaway spike on 2026-11-28 tested the matching method:

- It aligned the 41 numbered prompts with the 14 opening-scene beats in story order, scoring each pair by word overlap. About 33 of the 41 landed where a reader would place them.
- The misses clustered at `01`–`06`, which the alignment pulled forward to the Deadpan beat, and at `21 grub jump`.

Suggestions are therefore never applied without an answer.

## Acceptance

- **Suggest, never place.**
  - When the seed or a re-seed leaves an item unplaced, and the item is a numbered or lettered prompt whose package sits beside a page with a beats heading, the seed suggests a parent beat.
  - The suggestion comes from an in-order alignment of the item sequence with the beat sequence, scored by word overlap between their texts.
  - The item stays in the unplaced tray until the suggestion is answered.
- **Questions use Vizzer's own mechanism.**
  - Each suggestion is a Vizzer owner question (`OwnerQuestion`).
  - The prompt reads: "Which beat does ‹item› belong to?"
  - The options are the suggested beat, the next two beats by score, and "Leave unplaced".
  - The recommendation is the suggested beat, and its rationale names the matched words.
  - The evidence lists the item's file and the beat's source section.
  - The falsifier is: "The item's text describes a moment from a different beat."
  - It is answered through the same validated answer schema and served answer route as every other Vizzer question.
- **One question per item.** A re-seed never duplicates an open question. Once a question is answered, the seed never asks it again for the same item and text.
- **Answering places the node.** Accepting an answer moves the item under the chosen beat as one undoable story-graph operation. "Leave unplaced" keeps the item in the tray and closes the question.
- **Shown on the graph.**
  - While any open Vizzer question concerns a story-graph node, the graph marks that node's card, plus its unplaced-tray entry when it has one.
  - Selecting the mark shows the question with its options and recommendation, and an Answer control.
  - This applies to every question about a story node, not only seed suggestions.
  - A question that arrives while the page is open appears without a reload, in the same way the graph already shows other changes.
- **Ordinary work.** Opening a question and answering it each complete within the 60 ms interaction budget, with the network round trip reported separately as edits already are.

## Named tests

- (planned) `tests/test_story_graph_seed.py::test_unplaced_numbered_prompts_get_one_question_each`
- (planned) `tests/test_story_graph_seed.py::test_alignment_keeps_story_order`
- (planned) `tests/test_story_graph_seed.py::test_reseed_does_not_repeat_an_answered_question`
- (planned) `tests/test_story_graph_questions.py::test_answer_moves_node_under_chosen_beat_in_one_undo`
- (planned) `tests/test_story_graph_questions.py::test_leave_unplaced_closes_question_and_keeps_tray`
- (planned) `tests/test_story_graph_questions.py::test_answer_uses_vizzer_answer_schema`
- (planned) `tests/browser_story_graph_smoke.js` question mark, open and answer within 60 ms

## Open contract questions

- Resolved 2026-11-28 (owner ruling: "answers get recorded in the wiki"): each question belongs to the wiki page the beats came from, for example `wiki/story/opening-scene.md`, which Vizzer already tracks as a work item. Each accepted answer adds Vizzer's standard answer note to that wiki page.
  - This is a deliberate exception to the seed's copy-only rule, which applies only to answering questions.
  - The before/after hash check on future seeds still covers the wiki. Answering happens outside a seed.
