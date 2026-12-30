# Every project links back to the hub

> Status: building
> Deps: [project-hub](project-hub.md), [hub-master-dashboard](hub-master-dashboard.md)
> Release: R1
> Tags: hub, navigation

## Origin

Ryder, 2026-12-29: "vizzer needs a way to get back to the dashboard from all projects."

## Intent

The hub opens a project, but nothing on the project's map leads back. The owner has
to find the hub's tab or type its address.

## Acceptance

- The title at the top of a project's map starts with a **Projects** link that opens
  the hub, as the user interface text page's already does. It is there in every view
  of the map.
- It works for a project the hub started and for one with its own startup service.
  The hub records its address for this user while it runs.
- Without a running hub there is no link, rather than one that leads nowhere, even
  after a hub crashed or another program took its port. A map left on screen follows
  within 10 seconds. A project page opened as a file has no link.
- Only an address on this computer is ever linked.
- The link can be reached and followed with the keyboard, and stays visible in a
  narrow window.

## Not included

- Links on About, Progress pathing playback, Developer Flow and Change radar. Each
  already leads to the map.
- Projects that run an older copy of Vizzer get the link when their copy is updated.

## Named tests

- `tests/test_hub_link.py::test_a_project_finds_the_running_hub`
- `tests/test_hub_link.py::test_a_stopped_or_foreign_hub_is_never_linked`
- `web/tests/hub-link.spec.ts` "the map links back to the hub only while one is running"
