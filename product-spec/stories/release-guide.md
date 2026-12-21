# Release guide

> Status: shipped
> Deps: [stage-story-map](stage-story-map.md), [intake-review-launch](intake-review-launch.md), [release-dates-forecast](release-dates-forecast.md)
> Release: R2
> Tags: product-loop, releases, testing, served

## Owner intent

Ryder, 19 Dec 2026: "tell the user what to do as the capabilities approach
release, where to test." The guide is for the owner and testers the owner picks,
owner-side and served (grill Q2 = A). It reuses the testing hub and review launch
rather than adding a third testing system.

Design: [Product loop design](../../docs/superpowers/specs/2026-12-20-product-loop-design.md).

## Acceptance

- For each release, a served guide lists what the release ships, grouped by
  stage, with each capability's status.
- Each item says whether it is testable now. "Testable" comes from events (a
  review-launch staging recorded for that build), never from a date; otherwise
  it names what it waits on.
- Each testable item names where to test (the review launcher target and build)
  and what to check, drawn from the Story's acceptance and any saved testing plan.
- Each release shows its target date and forecast from
  [Release dates and forecast](release-dates-forecast.md); this guide owns
  that display.
- Review launch today keeps its launch record only in a staging folder that
  `prune` removes, so a durable "build staged" record (by Story and release)
  is written by the launcher as part of this story.
- The guide links each item to the review-launch action rather than
  reimplementing it.
- A project without stages gets the guide grouped by capability alone.

## Named tests

- `tests/test_release_guide.py::test_testable_only_after_staging_event`
- `tests/test_release_guide.py::test_items_grouped_by_stage_then_capability`
- `tests/test_release_guide.py::test_untestable_item_names_what_it_waits_on`
- `tests/test_release_guide.py::test_staged_record_survives_prune`
- `tests/test_release_guide.py::test_no_stages_groups_by_capability_alone`
- `tests/test_release_guide.py::test_testable_item_names_launcher_target_and_check`
- `tests/test_release_guide.py::test_item_links_to_review_launch_action`

## Not included

Choosing or inviting testers: the owner shares the guide with the testers they
pick. A file export for testers off this machine can come later.

## Validation

`tests/test_release_guide.py`

## Amendment — 2026-12-21 (owner-approved)

Ryder, 21 Dec 2026, answering the vizzer question on the release guide's
React migration: "change test". The named test
`tests/test_release_guide.py::test_item_links_to_review_launch_action` drops its
"no script on the page" check, which came from the old renderer, not from this
Story. It keeps checking the review link, "Testable now" and the build number
through the React page's data, and `web/tests/release-guide.test.tsx` checks the
rendered link. Acceptance is otherwise unchanged.
