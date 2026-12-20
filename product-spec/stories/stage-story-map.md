# Stages and the story map

> Status: shipped
> Deps: []
> Release: R2
> Tags: product-loop, configuration, served, releases

## Owner intent

Ryder, 20 Dec 2026: "stages are the phases of jobs to be done in a system,
releases ship something for some or all of the stages." Stages and releases
stay two lists (grill Q10 = B); together they form a user story map: stages are
the backbone, each release is a slice across it (Q10a).

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- A project can declare an ordered stage list in config, each with an id and a
  title (for example illdraw: sketch, refine, ink, colour, export).
- A Story may carry `Stage:` beside `Release:`. A Story naming an undeclared
  stage is reported by `check` with the Story path and the declared stages.
  A Story names at most one stage. In a project with stages, a Story without
  `Stage:` appears in an "unstaged" column and is not an error.
- A served story-map view shows stages as columns and releases as rows; each
  cell lists the Stories and capabilities in it and their status.
- Per release, the view shows which stages the release adds to and which it
  leaves untouched, counting only Stories with that `Release:` (a slice, not
  cumulative).
- `render.releases` keeps working unchanged. A project without stages sees no
  new view and no change to existing views.

## Not included

Stage exit conditions and journey readiness
([Journey readiness gates](journey-readiness-gates.md)); release dates
([Release dates and forecast](release-dates-forecast.md)).

## Named tests

- `tests/test_stage_map.py::test_stage_field_parses_and_orders_by_config`
- `tests/test_stage_map.py::test_undeclared_stage_reported_with_path`
- `tests/test_stage_map.py::test_cells_group_stories_by_stage_and_release`
- `tests/test_stage_map.py::test_project_without_stages_unchanged`
- `tests/test_stage_map.py::test_unstaged_story_in_unstaged_column`
- `tests/test_stage_map.py::test_release_row_marks_added_and_untouched_stages`
- `tests/test_stage_map.py::test_story_map_view_renders_cells_with_status`
- `tests/test_stage_map.py::test_story_naming_two_stages_is_reported`
- `tests/test_stage_map.py::test_stage_read_from_header_line_only`
- `tests/test_stage_map.py::test_reserved_stage_and_release_ids_refused`

## Validation — 2026-12-20

All ten pass. The first seven were committed failing before the code
existed; the eighth was added on reading the implementation, which silently
kept the first of two named stages. The last two come from the PR #57
review: `Stage:` is read only from `>` header lines (case-insensitive), and
the ids `unstaged` (stage) and `unscheduled` (release) are reserved. Stages are a `[[stage]]` table array with
`id` and `title`; a Story's stage is stored as its `stage` facet.
