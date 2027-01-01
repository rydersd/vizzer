# Every view knows how big a story is

> Status: shipped
> Deps: [hub-next-steps](hub-next-steps.md)
> Release: R1
> Tags: size, planning, constellation, forest, peaks, garden

## Origin

Ryder, 2026-12-31: "scale objects by the complexity / risk / effort, things that are ginormous probably need to be broken
down further. (also for all views)" and "applies to the cluster view as well." On the hub, the same day:

- `question:where-story-sizes-come-from`: "A model estimates each unfinished story" (revision 43).
- `question:unknown-size-look`: "Once a project has its first size" (revision 45).
- `question:when-to-estimate-sizes`: "By itself, a limited number a day" (revision 47): up to 200 stories a day, those next in
  the order first, without hidden projects.

## Acceptance: one size for all views

- A story has one size from 1 to 5, or none. Every view reads it from the project's graph and none works out its own. No view
  falls back to the number of stories that need it.
- A model gives three ratings from 1 to 5: effort, complexity and risk. The size is the effort, and one step more when complexity
  or risk is at least two steps above it. So a small but risky story stands out, and the sizes still spread over the scale.
- A size a person wrote in the story wins and is never overwritten. XS, S, M, L and XL are 1 to 5, and so are the usual
  words for them, from tiny to extra large. Of a range such as "small to medium" the larger one counts. A number or any other text
  is no size. The graph already carries what a person wrote as `appetite`.
- A model rates each unfinished story that has no written size, with one line of reason. It reads the story once, and again
  only when its text changes. Until then the old estimate stays and is marked as out of date.
- The details of a story show its size, the three ratings, the reason, and whether a person wrote it or a model estimated it.
- A story of size 5 says "may need splitting". One filter shows all of them.
- The model may answer "can't tell". It then names what the story leaves open and gives no number.
- In a project with sizes, no size, not read yet, and "can't tell" are three different things in the details. In a view they look the same: size missing.

## Acceptance: how the views draw it

- The map's clusters and the constellation draw a bigger story bigger, by area, in five clear steps. A story stays easy to
  hit at size 1, and names, lines and marks keep clear of a size 5.
- As long as a project has no size at all, everything is drawn as before and the key says "sizes not recorded".
- From its first size on, a story without one is drawn at size 3 with the mark for a missing size, and pointing at it says
  "size not recorded". A finished story gets no mark, because it is not estimated.
- The forest, peaks and gardens follow the same rules with their own marks, in their own stories.

## Acceptance: estimating

- `vizzer size` in a project estimates what is missing or out of date, next steps first, and says how many it read and how many
  are left. `--limit` stops it earlier, and `--dry-run` only counts.
- A story whose answer was unusable is not asked about again on the same day, unless its text changes.
- The model has no tools: whatever a story says, it cannot make the model open files or reach the network.
- Several stories go in one request. The model gets the story's own text, at most its first 12,000 characters, and nothing else
  from the project.
- The instructions say what each step means in pull requests, not in days, and that only the work still to do counts.
- The hub estimates by itself: at most 200 stories a day over all projects, those next in the order first. It leaves out hidden
  projects and projects that turned it off, never runs two requests at once, and never makes the hub or a view wait.
- Estimates are kept in a file of their own in the project, apart from the graph and the story. Nothing in a story changes.
- An answer that is malformed, out of range or about another story is refused, and leaves what was there.
- Without the model, or once its allowance is used up, everything else works and the command says why it stopped.
- The model and the number of stories a day are settings. Nothing is estimated in a project that turns it off.

## Open

- Ryder, 2026-12-31, to the garden session: "if the size is unknown, probably need to do a grilling session about the story,
  right?" Proposed, waiting for Ryder: only "can't tell" asks for one. It starts from what the story leaves open, and the
  story is estimated again afterwards.

## Tried first

2026-12-31, one run on 15 stories with a written size of S, M or L, the size hidden, 15 in one request, low effort:

- `gpt-6-luna` gave no usable rating for 8 of 15. `gpt-6.1-terra` rated 12 and could not tell for 3, in 19 seconds and about
  3,300 tokens for each story.
- Terra's effort put 81 of 100 comparable pairs, net of wrong ones, in the order people did; the largest of the three ratings 42.
  8 of 12 sizes were within one step, and most were too high, because the steps were given in days.

2026-12-31, new instructions with steps in pull requests, `gpt-6.1-terra` at low effort, one run on 45 other unfinished stories
(15 small, 15 medium and 15 large), the size hidden:

- All 45 were rated. Effort was the same as the written size for 23 and within one step for 43. The size as defined above was the
  same for 20 and within one step for 43. The largest of the three ratings was within one step for only 36, and most stories
  came out as 4 or 5, which is why it is not the rule.
- Of 12 more stories that people had marked "unscoped", it could not tell for 2, and both leave open what is to be built.
- About 4,000 tokens a story, so 200 stories a day are about 0.8 million tokens.
- The same 45 with Claude models, one run each: `claude-sonnet-5-5` at low effort rated 43, 39 within one step and 20 the same, neither
  too high nor too low on average. `claude-haiku-5-5` rated 42, 33 within one step, and called 11 of the 15 large ones very large.
- Ryder, 2026-12-31: "tone down the codex usage, lean on claude". So Sonnet is the default. The setting `sizes.model` also takes a Codex model.
- The written sizes come from one project. How well the ratings fit other projects is not measured.

## Not included

Splitting a story, sizes for finished stories, and dates or durations.

## Named tests

- `tests/test_story_sizes.py::test_a_written_size_wins_over_an_estimate`
- `tests/test_story_sizes.py::test_a_story_is_read_again_only_when_its_text_changes`
- `tests/test_story_sizes.py::test_a_bad_answer_changes_nothing`
- `tests/test_story_sizes.py::test_cannot_tell_names_what_is_open_and_gives_no_number`
- `tests/test_story_sizes.py::test_without_the_model_everything_else_works`
- `tests/test_story_sizes.py::test_a_risky_story_is_one_step_bigger_than_its_effort`
- `tests/test_story_sizes.py::test_the_hub_stops_at_the_daily_number_and_skips_hidden_projects`
- `tests/test_story_sizes.py::test_next_steps_are_estimated_first_and_the_story_text_stays_text`
- `tests/test_story_sizes.py::test_a_project_with_sizes_passes_its_check_and_draws_them`
- `tests/test_story_sizes.py::test_a_second_estimate_is_refused_while_one_is_running`
- `web/tests/story-sizes.spec.ts::bigger_stories_are_drawn_bigger_in_every_cluster`
- `web/tests/story-sizes.spec.ts::a_missing_size_is_marked_only_once_a_project_has_sizes`
- `web/tests/story-sizes.spec.ts::the_details_say_where_a_size_comes_from`

## Validation

- 2026-12-31: all named tests passed in the local checks of pull request 156 on commit 6f2adde.
