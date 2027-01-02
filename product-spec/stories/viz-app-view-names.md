# Views name the app they show

> Status: shipped
> Deps: []
> Release: R1
> Tags: views, appearance

## Owner intent

Ryder, 20 Dec 2026: "when opening vizzer per app. name it 'viz-illtool' or
'viz-illdraw' so i know what i'm looking at."

## Acceptance

- Every rendered HTML view's title starts with `viz-<project.name>`. The
  constellation is `viz-<project.name>`; other views add ` · <view name>`.
- A configured `render.title` follows the name: `viz-<project.name> · <title>`.
- Served views carry the same titles.

## Named tests

- `tests/test_view_names.py::test_every_view_title_starts_with_viz_and_the_project_name`
- `tests/test_view_names.py::test_configured_render_title_follows_the_project_name`

## Closed 2027-01-01

Every named test ran and passed on 2027-01-01, none skipped.
