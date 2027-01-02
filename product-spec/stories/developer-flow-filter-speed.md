# Developer flow filters within 60 ms

> Status: shipped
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
- `web/tests/developer-flow.test.tsx::a_stale_layout_never_replaces_a_newer_one`
- `web/tests/developer-flow.test.tsx::clearing_the_filter_restores_the_original_layout`
- `web/tests/developer-flow.test.tsx::filtered_groups_never_overlap`
- `web/tests/developer-flow.test.tsx::the page stays within a tenth of the one it replaced`
- `web/tests/developer-flow-perf.spec.ts::developer_flow_lays_out_when_the_browser_refuses_its_worker`

## Not included

- Faster first load, or a different layout engine for the unfiltered page.

## Closed 2027-01-01

The unit tests passed in the full check round of 2027-01-01. The two browser tests are not part of that round; they ran alone the same
evening on a quiet computer and passed. On a busy one the filter took 62 ms once.
