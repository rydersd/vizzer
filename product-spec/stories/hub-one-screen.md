# The hub shows every project on one screen

> Status: building
> Deps: [hub-project-dashboard](hub-project-dashboard.md), [hub-hide-and-group-projects](hub-hide-and-group-projects.md)
> Release: R1
> Tags: hub, dashboard

## Origin

Ryder, 2026-12-31: "can you make th dashboard fit in a single view w/o scrolling. have the cards flip over for additional
details or show in sidebar". The owner chose the sidebar (`question:hub-one-screen-details`). Also that day: "i should be
able to show and hide based on what i'm focusing on. hidden are in an accordion at the bottom. I should also be able to
prioritize."

## Acceptance

- All shown projects fit in the window without scrolling the page: 14 projects at 1280x720, 1440x900, 1194x834 and
  3440x1300, and at 390x844, where a card is one short row: name, questions for you, as many figures as fit, a bar, and
  what is wrong with it if anything is; old data is grey, and the sidebar says the rest. The grid picks its columns from the window and the number of
  projects. With more projects than can stay readable, the grid scrolls inside itself and the header stays.
- A card shows: name, family, state when it is not running, shipped of total with a bar, the figures that are not zero
  (questions for you first), the age of old data, and as many next steps as fit whole
  ([hub-next-steps](hub-next-steps.md)). Nothing on a card is cut in half.
- Choosing a card opens a sidebar beside the grid; the cards get narrower and keep their places. Escape, Close or the same
  card closes it, and focus returns to the card. On a narrow screen it covers the page.
- The sidebar holds everything the block showed before: all figures, both progress bars, to-dos with their reasons and
  "and N more", next steps, links to the project's views, engine, automatic refresh, errors, and Hide.
- A question for the owner is visible without opening the sidebar: the count on the card leads to it.
- Cards can be put in the owner's own order by dragging, and with Earlier, Later and First in the sidebar. The order is
  kept with the hub's list of projects and survives a restart. A move keeps every other move, also one from a second page,
  and the places of hidden projects. Until the owner orders them, the order is as before.
- Hidden projects stay in a fold at the bottom, which opens upward over the grid.
- The full question list opens from the count in the header and is not on the first screen. No rule of
  [hub-lists-every-question](hub-lists-every-question.md) about never dropping a question changes.
- The hub's refresh never closes the sidebar, moves its scroll position, or replaces something being pressed or dragged.
- A move that cannot be saved is said, and the saved order comes back. A slow save holds up no other project.
- A press answers within 60 ms. Everything works with the keyboard, and dragging is never the only way.

## Replaces

In [hub-project-dashboard](hub-project-dashboard.md) and [hub-master-dashboard](hub-master-dashboard.md): one long block for
each project, and the question list below the projects. What a block said is now on the card or in the sidebar.

## Named tests

- `web/tests/hub-one-screen.spec.ts::every_project_fits_without_scrolling`
- `web/tests/hub-one-screen.spec.ts::the_sidebar_holds_all_details_and_returns_focus`
- `web/tests/hub-one-screen.spec.ts::a_refresh_keeps_the_sidebar_and_a_drag`
- `web/tests/hub-one-screen.spec.ts::cards_can_be_ordered_without_dragging`
- `web/tests/hub-one-screen.spec.ts::a_press_answers_at_once`
- `web/tests/hub-one-screen.spec.ts::a_failed_move_never_stays_on_the_page`
- `web/tests/hub-one-screen.spec.ts::new_data_waits_for_a_press_and_one_save_holds_up_nothing_else`
- `web/tests/hub-one-screen.spec.ts::on_a_phone_everything_is_in_reach_over_the_details`
- `tests/test_hub_order.py::test_a_move_keeps_every_other_move_and_hidden_places`
- `tests/test_hub_order.py::test_the_owners_order_survives_a_restart`
- `tests/test_hub_order.py::test_only_the_hub_page_can_change_the_order`

## Approval

2026-12-31: Ryder saw the mockup with real projects and chose "Sidebar" (Vizzer answers, revision 38).
