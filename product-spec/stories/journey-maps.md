# Journey maps

> Status: shipped
> Release: R2
> Tags: product-loop, journeys, constellation

## Intent

Follow an outcome from an input to a usable result. A user can switch between
the actions they take and the technical work that makes each action possible.
This view is separate from release readiness gates and changes no story state.

## Acceptance

- Views → Journeys lists ordered workflows authored in `vizzer/journeys.json`.
  The same link restores the journey, step and perspective in the static or served map.
- A step shows the desired result and the observable check for it. Every step stays
  reachable. Show the first gap and let the reader inspect all gaps in order.
- A technical requirement links to its actual story. Derive coverage from the
  current project, distinguish unmatched references from unfinished work, and
  keep explicit verification gaps open even when related stories ship.
- Distinguish reused work from new requirements. Show the other steps that use
  a story. Opening it in the dossier preserves journey context.
- Reject malformed plans with a location. Render project text safely. An absent
  plan never invents a workflow.

## Named tests

- `tests/test_journeys.py::test_linked_coverage_and_unverified_claims`
- `tests/test_journeys.py::test_bad_plan_and_absent_plan`
- `tests/test_journeys.py::test_journey_route_and_task_switch`
- `tests/test_render_constellation.py::test_journey_deep_link_keeps_step_story_and_open_checks`
- `web/tests/journeys.spec.ts::journeys_clear_the_queue_and_owner_notice`

## Note 2026-12-24: browser tests on the React page

The map page is moving to React. Ryder approved naming the browser tests that take over on 2026-12-24 (`question:react-map-replacement-tests`, "Approve all 11 now"). What this Story promises does not change, and the tests above keep their names. The browser tests ran on the page from before the move and on the new one:

- `web/tests/map-journeys-reviews-more.spec.ts::test_journey_route_and_task_switch`
- `web/tests/map-journeys-reviews-more.spec.ts::test_journey_deep_link_keeps_step_story_and_open_checks`
- `web/tests/map-journeys-reviews.spec.ts::a_journey_is_walked_by_its_links`
