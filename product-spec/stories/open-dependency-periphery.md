# Open dependencies at the edge of the focused view

> Status: specced
> Deps: [map-node-menu](map-node-menu.md), [constellation-theme-and-cluster-focus](constellation-theme-and-cluster-focus.md)
> Release: R2
> Tags: constellation, dependencies, focus

## Owner intent

Ryder, 21 Dec 2026: "i need a better way to see what dependencies are still
open when clicking on a capability, epic or story. e.g. if i click on a story,
even if a dependency is grouped with another epic, it should be pulled into the
view at the periphery of the view, but fully visable so i can see everything
related at once, and understand why something doesn't work easily."

## Acceptance

- Clicking a Story, epic or capability, on the map or in the left list, pulls
  every open (unshipped) prerequisite it has, direct or indirect, that lives
  outside its own group into the focused view. For an epic or capability that
  means the open prerequisites of its members that sit outside it.
- Pulled prerequisites sit on the edge of the view around the focused group,
  at full strength (never subdued), with their names visible, and an edge to
  each Story that waits on them.
- Each pulled prerequisite says why it is still open, in one line: its status,
  its open owner questions, its own open prerequisites.
- Filters work as they do for Show all dependencies: a pulled prerequisite
  appears on the map even when a filter hides it, and the left list keeps its
  filter.
- Choosing a pulled prerequisite opens it. Closing the panel, selecting
  something else or Escape returns every pulled node to its place.
- Shipped prerequisites are not pulled. Selection and pull-in stay inside the
  60 ms interaction budget on a large project.

## Not included

Dependents (what waits on the selection); the panel's Impact tab already lists
them.

## Named tests (planned)

- `tests/test_dependency_periphery.py::test_story_click_pulls_open_prerequisites_from_other_groups`
- `tests/test_dependency_periphery.py::test_capability_and_epic_pull_member_prerequisites_outside_them`
- `tests/test_dependency_periphery.py::test_pulled_prerequisite_states_why_it_is_open`
- `tests/test_dependency_periphery.py::test_closing_returns_pulled_nodes`
- `web/tests/constellation-perf.spec.ts::dependency_pull_within_60ms`

## Amendment — 2026-12-21, global feature

Ryder in vizzer (question:last-two-items): the "global features" he meant are
"the dependencies pulled into view and the other feature I was writing about
right after it" (the work queue). The pull-in therefore works wherever a
Story, epic or capability is selected, in every map view, not only from one
entry point. The two closing bullets above stay in this Story.

## Approval

- Proposed 2026-12-21 from the owner's request above; awaiting confirmation.
- 2026-12-21 15:48: approved by Ryder in vizzer (question:dependency-and-queue-stories, "Approve both"); the dependency view is built first.
