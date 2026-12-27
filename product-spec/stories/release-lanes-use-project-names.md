# Release lanes use the project's own names

> Status: building
> Deps: none
> Release: R3
> Tags: roadmap, constellation, migration

## Owner intent

Ryder, 27 Dec 2026: "can you use codex to migrate illdraw?" `render.releases` is documented
as the project's release names and order, but the map ignores it and always shows
v0, v1, v2 and v3. A project whose releases are Mac, Slice1 and Later loses its lanes.

## Who uses it

The owner reading the Roadmap and filtering the map by release, weekly. Today such a project
stays on its own older engine, which shows its names.

## Acceptance

- The Roadmap columns, its Column menu and the map's release filter use `render.releases`, in
  that order, followed by the lane for work with no release.
- `R0`, `R1`, `Rn` and `R?` still read v0, v1, vn and v?. Any other name is shown as written.
- A project that keeps the default releases sees no change.
- The outer ring on a story still fades from the first release to the last.

Named tests: `tests/test_release_lanes.py`, and
`web/tests/constellation-views.test.tsx::roadmap lanes keep the project's own release names`.

## Non-goals

Assigning releases to stories, or release dates.
