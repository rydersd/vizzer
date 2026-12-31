# The hub opens on every project's key figures and to-dos

> Status: building
> Deps: [hub-master-dashboard](hub-master-dashboard.md), [hub-lists-every-question](hub-lists-every-question.md)
> Release: R1
> Tags: hub, dashboard, questions

## Origin

The owner, 2026-12-28: "that hub page is just odd. The idea was that ther was a dashboard
with kpi's and immediate todos for each of the projects, and it served as a jumping off
point to the individual product pages." And: "the questions should be presented in the
constellation."

## What went wrong (measured 2026-12-28)

- The question list was put above the projects. With 46 open questions the first screen
  held nothing else; the progress figures were pages below.
- Links to a story stopped working on 2026-12-27 for every project on the current engine.
  The hub recognised a page by a function name in its script, and the new build shortens
  names.

## Acceptance

- The first screen shows projects, not questions. Each project has one block with its name,
  its key figures, its next to-dos and links to its own views.
- Key figures: shipped out of total with a bar, in progress, bugs, blocked, shipped in 7
  days, and the age of the data. The rules in
  [hub-master-dashboard](hub-master-dashboard.md) decide each figure.
- To-dos: at most three, one line each: open owner questions, those that block current work
  first, then the oldest. After them, a count of the rest. A project with none says so. A
  question blocks current work when its story is in progress or waits at a `[[gates]]`
  entry. A question with no date comes after the dated ones.
- A to-do opens its story in that project's constellation, with the question ready to answer.
  A stopped project is started first. Nothing is answered on the hub.
- Each block links to the views that project's page really has (map, dashboard, roadmap,
  velocity, workstreams and the rest). A view it lacks is not offered.
- Projects that need the owner come first, then current ones, then those with old data.
  Families stay together ([hub-hide-and-group-projects](hub-hide-and-group-projects.md)):
  the family with a project that needs the owner comes first, and the same order holds
  inside each family.
- The full question list stays, folded, below the projects. Every rule of
  [hub-lists-every-question](hub-lists-every-question.md) about never dropping a question
  still holds: one that cannot open in its project is a to-do that says why, and so is one
  that can only open the map because the project's pages cannot address a story.
- A block names the engine it runs and, when it is not the shared one, says so.
- Pressing any control responds within 60 ms, and it works by keyboard and at 760 px wide.

## Not included

- Showing a project's pages inside the hub. The owner chose a jumping-off point.
- Moving any project to the shared engine.
- Putting question cards first in the constellation's panel. That is
  [PR #115](https://github.com/rydersd/vizzer/pull/115).

## Named tests

- `tests/test_hub_story_links.py::test_the_hub_can_link_to_a_story_on_a_page_this_engine_renders`
- `tests/test_hub_dashboard.py::test_projects_come_before_the_question_list`
- `tests/test_hub_dashboard.py::test_todos_put_blocking_questions_first_and_count_the_rest`
- `tests/test_hub_dashboard.py::test_no_questions_and_unreadable_questions_are_told_apart`
- `tests/test_hub_dashboard.py::test_only_views_the_page_has_are_linked`
- `tests/test_hub_dashboard.py::test_the_view_names_this_engine_writes_are_the_ones_its_page_opens`
- `tests/test_hub_dashboard.py::test_a_question_that_cannot_open_says_why`
- `tests/test_hub_dashboard.py::test_projects_that_need_the_owner_come_first`
- `tests/test_hub_dashboard.py::test_reading_a_broken_page_stays_quick`
- `web/tests/hub-dashboard.spec.ts`: "the first screen is projects with to-dos, and a to-do opens its story"
- `web/tests/hub-dashboard.spec.ts`: "a to-do keeps its place and its story while the list changes"

## Approval

The owner, 2026-12-30, on `question:hub-dashboard-layout`, chose "The new hub page, and
questions first in the constellation". This story is the first half. The second half, the
question at the top of the constellation's panel, comes after it as its own change.
