# The hub hides resting projects and groups the rest by family

> Status: shipped
> Deps: [project-hub](project-hub.md), [hub-master-dashboard](hub-master-dashboard.md)
> Release: R1
> Tags: hub, dashboard, navigation

## Origin

Ryder, 2026-12-30: "in the hub let me hide projects i'm not workingo on", and "also
grop them by family."

## Intent

The hub lists every registered project alike. The owner works on a few at a time, and
several belong together. The list should show the ones being worked on, with related
projects next to each other.

## Acceptance

- Every project on the hub has a **Hide** button. A hidden project leaves the list, the
  question list and the summary's figures.
- Hidden projects are kept in a folded list at the bottom, which says how many there are
  and how many open questions they hold, so hiding never loses a question. Each can be
  opened from there, and **Show** puts it back.
- Hiding lasts until the owner shows the project again, also after the hub restarts. It
  changes no file in the project and stops nothing: its server, automatic refresh and
  startup service go on as before.
- `vizzer hub family <project> <family>` puts a project in a family, and without a family
  takes it out. The hub shows a heading per family, in alphabetical order, with the
  projects without one last. Without any family the list looks as it did.
- The question list follows the same order as the projects.
- Both buttons work with the keyboard, and focus stays near where it was.
- If a change cannot be saved the page says so, and the project stays where it was.

This narrows [hub-master-dashboard](hub-master-dashboard.md): its totals now cover the
projects that are not hidden.

## Not included

- Choosing a family on the page.
- Stopping a hidden project's server or automatic refresh.

## Named tests

- `tests/test_hub_families.py::test_a_hidden_project_leaves_the_list_and_its_totals`
- `tests/test_hub_families.py::test_only_the_hub_page_can_hide_a_project`
- `tests/test_hub_families.py::test_projects_are_ordered_by_family`
- `tests/test_hub_families.py::test_the_list_answers_while_a_change_waits_to_be_saved`
- `tests/test_hub_families.py::test_a_list_read_before_a_change_never_replaces_it`
- `web/tests/hub-families.spec.ts` "projects sit under their family, and a hidden one can be brought back"

## Amendment, 2027-01-01: a menu on every card

Ryder: "for each project card i need a ... menu on the upper right to show / hide and whatever actions come up later."

- Every card has a "…" button at its upper right, at every size. It opens a menu with **Hide**; later actions are added
  there. A hidden project keeps its **Show** button in the list at the bottom, and the sidebar keeps its Hide button.
- Opening the menu does not open the card. Arrow keys move in it. Escape, Tab, its own button and a press elsewhere close it.

Named test: `web/tests/hub-one-screen.spec.ts::each_card_has_a_menu_that_hides_it`
