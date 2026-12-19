# Story list priority, multi-select and push to top

> Status: shipped
> Deps: [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, constellation, planning, stories

## Origin

IllTool e711e7f3d, 0ccf9b55a, 81ab092bd, c4b417dda.

## Acceptance

- With priority enabled, every Story in the constellation's left list shows its
  planning rank, or that it is unranked, deferred or shipped. Capabilities and
  groups show the best rank among their unshipped Stories and how many are
  ranked. The list sorts by priority until the reader picks Default order.
- With priority and planning both enabled on the served page, Stories can be
  picked by checkbox, shift-click range or Select all visible. One bar analyzes the selection, then
  pushes it to the top, defers it or releases it from backlog, with a rationale.
- Push to top keeps the selected Stories in their current relative order and
  moves them ahead of everything else, including Stories pushed earlier.
- Right-click, the context-menu key or Shift+F10 on a Story offers Push to top.
  On a Story outside the selection it acts on that Story alone and keeps the
  selection.
- A bulk change is one revision in the existing planning overlay. It needs the
  same origin, CSRF token and current revision as a single change. A stale page
  takes the newer plan, keeps the selection and asks for a new analysis. A change
  whose views cannot be rebuilt is rolled back.
- Stories hidden by a filter or search leave the selection. Edits made while a
  request is running never drop a Story that was not submitted.
- With priority off, the list is unchanged and a bulk change is refused, because
  there is no order to change.

## Not included

The list's menu offers only Push to top. The map has its own menu:
[map-node-menu](map-node-menu.md).

## Test plan (RC)

On a large project: pick a shift-click range across groups, push it to the top,
and confirm the list re-sorts in place without losing scroll or focus. Repeat
with a second browser window open on the same plan to see the stale path.

## Named tests

- `tests/test_rail_priority.py::test_push_to_top_leads_the_order_and_a_repush_moves_to_the_front`
- `tests/test_rail_priority.py::test_bulk_routes_need_csrf_and_the_current_revision`
- `tests/test_rail_priority.py::TestStoryListPage::test_edits_during_the_apply_post_never_clear_unsubmitted_stories`
