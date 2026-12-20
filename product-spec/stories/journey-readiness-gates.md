# Journey readiness gates

> Status: shipped
> Deps: [stage-story-map](stage-story-map.md), [release-guide](release-guide.md)
> Release: R2
> Tags: product-loop, stages, constellation, layout

## Owner intent

Ryder asked how a linear, storyboard-like project would show on the map, with
later clouds unreachable until conditions are met. Once stages were defined as
phases of the user's job (grill Q10a), the gate ruling became (Q7, rechecked):
a gate is a readiness check for the user's journey and never blocks work.
Ryder, 20 Dec 2026, on whether readiness carries across releases: "should be
able to reach and discuss / evolve." Read as: every stage stays reachable, and
any stage can be discussed and evolved; a gate reports readiness, it is not a
wall. (Reading to be confirmed by the owner before this Story is built.)

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- Each stage may declare exit conditions in user terms in the stage list in
  config, each tied to Stories whose shipped status satisfies it.
- Per release, vizzer computes how far a user can get through the job,
  counting everything shipped in that release and earlier (cumulative). The
  journey's readiness breaks at the first stage whose conditions are unmet.
- Stages past the break are marked "not ready yet" with their unmet
  conditions, on the map and in the release guide. They are never hidden,
  dimmed out of reach or locked.
- Every stage, ready or not, can be opened, discussed and evolved: it has a
  discussion thread using the capability planning-chat flow, and its Stories
  can be taken, launched and tested.
- A project with stages may opt into an ordered layout in which stage
  clusters sit along a path in stage order instead of on the sphere.

## Named tests

- `tests/test_journey_gates.py::test_journey_breaks_at_first_unmet_stage`
- `tests/test_journey_gates.py::test_not_ready_stage_still_reachable_and_workable`
- `tests/test_journey_layout.py::test_ordered_layout_places_stages_in_order`
- `tests/test_journey_gates.py::test_exit_conditions_parse_to_stories`
- `tests/test_journey_gates.py::test_readiness_counts_earlier_releases`
- `tests/test_journey_gates.py::test_every_stage_has_a_discussion_thread`
- `tests/test_journey_gates.py::test_not_ready_stage_shows_unmet_conditions_on_map_and_guide`

## Test contract

`tests/test_journey_layout.py::test_ordered_layout_places_stages_in_order`
owns the ordered-layout acceptance because it is a constellation rendering
contract, rather than a readiness-gate test. `render.ordered_stage_layout` is
a boolean opt-in and defaults to `false`. The constellation DATA payload
contains `orderedStageLayout` (boolean), `stageOrder` (the configured
`[[stage]]` IDs in authored order), and each node's `stage` (its ID or `""`).
`src/vizzer/render/constellation/state.js` exposes the pure
`orderedStageLayoutTargets(nodes, stageOrder, enabled)` function before the
first layout run. It returns one `{x, y, z}` target per input node when enabled
and `null` when disabled, so the existing sphere layout remains unchanged.

## Approval

- 2026-12-20: Ryder confirmed the reading ("confirm", answering question:journey-readiness-reading): every stage stays reachable and workable, each stage has its own discussion thread, readiness counts everything shipped in this release and earlier, and a gate only reports "not ready yet" with its unmet conditions. It never locks or hides a stage.

## Validation

- Added configured stage exit-condition parsing and cumulative per-release journey readiness.
- Added stage discussion-thread catalog rows and directory creation for new stage conversations.
- Added non-blocking readiness notes to the story map and release guide without changing their existing story grouping data.
