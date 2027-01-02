# The hub lists every owner question, and one command files them

> Status: shipped
> Deps: [project-hub](project-hub.md), [hub-master-dashboard](hub-master-dashboard.md)
> Release: R1
> Tags: hub, questions, agents

## Origin

Ryder, 2026-12-26: "why aren't the questions going into the vizzer hub?" and "how do we get ALL the questions going
to the hub, and create a process so that all the other apps have an easy to follow guideline?"

## What went wrong (measured 2026-12-26)

- The hub knew 2 of 8 projects with a Vizzer. The other six have since been registered.
- It showed a count linked to one question, not the questions.
- The count came from the built graph, so it left out questions that could not attach to a story. illdraw showed 9
  of 13. An agent had listed the other four as historical although they were never answered.
- Questions filed in a linked worktree reach nobody.
- Agents write the JSON by hand; a wrong field hides the question without an error.

## Acceptance

- The hub page lists every open question of every registered project: project, prompt, options with their trade-offs,
  the recommendation, the default, and how long it has been open when that is known. Grouped by project. The project
  row's count is the number listed.
- The hub reads each project's own question and answer files, not its built graph, so a question shows without a
  refresh. It writes nothing in a project.
- No open question is dropped silently. One that its project cannot show is still listed, with the reason in plain
  words: unknown story, wrong number of options, evidence that is not a list, duplicate id, set aside as historical.
- A question that exists only in a linked worktree of a registered project is listed as "in a side checkout", with
  the folder. A copy of one the main folder has, open or answered, is not listed again.
- Selecting a question unfolds it in place, and it stays open while the page updates. Its "Answer in <project>" link
  opens that question's story in its own project, starting the project if it is stopped. Answers are still given and written there.
- One project whose files are missing or broken says so and never affects the others. A read never blocks the page.
- `vizzer ask <file.json>` (or `-` for standard input) files one question. Run from a linked worktree, it files in the
  registered main folder. `--project <name or folder>` names another. It refuses, naming the field and how to fix it,
  whatever would hide the question; an id already used or answered; and a project the hub does not have. It writes
  the file atomically, keeps every other entry and the file's own formatting as they were, and prints the hub address.
- `vizzer ask --example` prints a complete question to copy. `vizzer ask --check` lists every hidden question in every
  project and exits 1 if there is one.
- `wiki/guides/owner-questions.md` is the guideline for agents in any project, built around these commands. (The owner,
  2026-12-26: "i need to know where it is to share it with other machines. put it in the vizzer folder /wiki".)

## Not included

- Answering inside the hub. Each project keeps its own address and answers file.
- Changing any project's engine, or finding projects that are not registered.

## Named tests

- `tests/test_hub_questions.py::test_every_open_question_is_listed_with_the_reason_it_was_hidden`
- `tests/test_hub_questions.py::test_a_worktree_only_question_is_listed_once`
- `tests/test_hub_questions.py::test_an_answer_in_any_checkout_closes_the_question`
- `tests/test_hub_questions.py::test_an_unreadable_file_never_decides_which_answers_count`
- `tests/test_hub_questions.py::test_a_large_project_still_has_its_story_names_checked`
- `tests/test_ask.py::test_ask_refuses_what_would_hide_a_question_and_files_the_rest`
- `tests/test_ask.py::test_check_lists_every_hidden_question_and_the_example_can_be_filed`
- `web/tests/hub-dashboard.spec.ts::a question unfolds in place and stays open while the page updates`

## Note 2026-12-30: answered in another checkout

Ryder: "a questions surfaced from 84 days ago", then "fix the mapping problem".
A question answered in one checkout was still listed as open when another checkout, the
registered main folder included, had the question but not yet the answer. The same
question, with the same wording and options, answered in any checkout of a project is now
answered on the hub. A question asked again with other wording is listed, and where the
main folder has its own answer to that id, that record decides.

## Note 2026-12-30: large projects

A project whose map data passed 16 MB no longer had its questions' story names checked,
and the hub showed a warning instead. The limit is now 64 MB.

## Closed 2027-01-01

Every named test ran and passed on 2027-01-01, none skipped.
