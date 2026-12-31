# Every view knows how big a story is

> Status: specced
> Deps: [hub-next-steps](hub-next-steps.md)
> Release: R1
> Tags: size, planning, constellation, forest, peaks, garden

## Origin

Ryder, 2026-12-31: "scale objects by the complexity / risk / effort, things that are ginormous probably need to be broken
down further. (also for all views)" and "applies to the cluster view as well." On the hub, the same day:

- `question:where-story-sizes-come-from`: "A model estimates each unfinished story" (revision 43).
- `question:unknown-size-look`: "Once a project has its first size" (revision 45).

## Acceptance: one size for all views

- A story has one size from 1 to 5, or none. Every view reads it from the project's graph and none works out its own. No view
  falls back to the number of stories that need it.
- The size is the largest of three ratings from 1 to 5: effort, complexity and risk. So a small but risky story stands out.
- A size a person wrote in the story wins: XS, S, M, L and XL are 1 to 5. It is never overwritten.
- A model rates each unfinished story that has no written size, with one line of reason. It reads the story once, and again
  only when its text changes. Until then the old estimate stays and is marked as out of date.
- The details of a story show its size, the three ratings, the reason, and whether a person wrote it or a model estimated it.
- A story of size 5 says "may need splitting". One filter shows all of them.
- The model may answer "can't tell". It then names what the story leaves open and gives no number.
- No size, not read yet, and "can't tell" are three different things in the details. In a view they look the same: size missing.

## Acceptance: how the views draw it

- The map's clusters and the constellation draw a bigger story bigger, by area, in five clear steps. A story stays easy to
  hit at size 1, and names, lines and marks keep clear of a size 5.
- As long as a project has no size at all, everything is drawn as before and the key says "sizes not recorded".
- From its first size on, a story without one is drawn at size 3 with the mark for a missing size, and pointing at it says
  "size not recorded".
- The forest, peaks and gardens follow the same rules with their own marks, in their own stories.

## Acceptance: estimating

- `vizzer size` in a project estimates what is missing or out of date, next steps first, and says how many it read and how many
  are left. `--limit` stops it earlier, and `--dry-run` only counts.
- Several stories go in one request. The model gets the story's own text and nothing else from the project.
- Estimates are kept in a file of their own in the project, apart from the graph and the story. Nothing in a story changes.
- An answer that is malformed, out of range or about another story is refused, and leaves what was there.
- Without the model, or once its allowance is used up, everything else works and the command says why it stopped.
- The model and the number of stories a day are settings. Nothing is estimated in a project that turns it off.

## Open

- Ryder, 2026-12-31, to the garden session: "if the size is unknown, probably need to do a grilling session about the story,
  right?" Proposed, waiting for Ryder: only "can't tell" asks for one. It starts from what the story leaves open, and the
  story is estimated again afterwards.
- Whether the hub estimates by itself (`question:when-to-estimate-sizes`). Until that is answered, only the command does.

## Tried first

2026-12-31, one run on 15 stories with a written size of S, M or L, the size hidden, 15 in one request, low effort:

- `gpt-6-luna` gave no usable rating for 8 of 15. `gpt-6.1-terra` rated 12 and could not tell for 3, in 19 seconds and about
  3,300 tokens for each story.
- Terra's effort put 81 of 100 comparable pairs, net of wrong ones, in the order people did; the largest of the three ratings 42.
  8 of 12 sizes were within one step, and most were too high. So the instructions must say what each step means, with examples,
  and be measured again on more stories before the views use the sizes.

## Not included

Splitting a story, sizes for finished stories, and dates or durations.

## Named tests

- `tests/test_story_sizes.py::test_a_written_size_wins_over_an_estimate`
- `tests/test_story_sizes.py::test_a_story_is_read_again_only_when_its_text_changes`
- `tests/test_story_sizes.py::test_a_bad_answer_changes_nothing`
- `tests/test_story_sizes.py::test_cannot_tell_names_what_is_open_and_gives_no_number`
- `tests/test_story_sizes.py::test_without_the_model_everything_else_works`
- `web/tests/story-sizes.spec.ts::bigger_stories_are_drawn_bigger_in_every_cluster`
- `web/tests/story-sizes.spec.ts::a_missing_size_is_marked_only_once_a_project_has_sizes`
- `web/tests/story-sizes.spec.ts::the_details_say_where_a_size_comes_from`
