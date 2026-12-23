# Developer flow filters within 60 ms

> Status: building
> Deps: []
> Release: R3
> Tags: views, performance, developer-flow

## Origin

Ryder, 2026-12-23, answering question:developer-flow-60ms: "create the necessary story
to improve performance, and build that in concert with this." "This" is the React
version of the page ([interactive views](react-migration-interactive-views.md)).

## Intent

Typing in the developer-flow filter took 74 to 80 ms in the React page and 89 to 90 ms
in the page it replaces, on a busy Mac. Most of that is one full layout for every new
filter result. A keystroke must finish within 60 ms.

## Acceptance

- Typing a filter shows the matching objects, routed and in place, within 60 ms.
- The page never freezes while a layout runs, and an older result never replaces a
  newer one.
- With no filter, every object and route is where it is today.
- Under a filter, objects may sit elsewhere than today, but groups never overlap,
  routes avoid cards, and clearing the filter restores the original layout exactly.
- The bundle grows by at most 10% over the page on `main`.

## Named tests

- `web/tests/developer-flow-perf.spec.ts::developer_flow_filter_within_60ms`
- (planned) `web/tests/developer-flow.test.tsx::a_stale_layout_never_replaces_a_newer_one`
- (planned) `web/tests/developer-flow.test.tsx::clearing_the_filter_restores_the_original_layout`
- (planned) `web/tests/developer-flow.test.tsx::filtered_groups_never_overlap`

## Not included

- Faster first load, or a different layout engine for the unfiltered page.
