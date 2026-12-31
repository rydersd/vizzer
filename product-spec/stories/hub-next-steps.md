# Each project proposes next steps, in the owner's order

> Status: building
> Deps: [hub-one-screen](hub-one-screen.md), [story-list-priority](story-list-priority.md)
> Release: R1
> Tags: hub, planning, priority

## Origin

Ryder, 2026-12-31: "also for each have a proposed next steps list which i can sort and pioritize." The owner chose "Yes,
sessions follow my order" (`question:next-steps-order-guides-sessions`).

## Acceptance

- Each project has a list of next steps made from its own unfinished stories. Suggested order: bugs, work in progress,
  ready to build, ideas. In each group, stories that more unfinished stories wait for come first, then by name. Each line
  says why it is there.
- A story that waits for an unfinished story is left out, unless it is a bug or in progress. Parked, deferred, retired and
  unknown statuses are left out. The project's own status words decide, not a fixed list.
- The sidebar shows twelve and says how many more there are. It can sort by: suggested, my order, what unblocks the most, name.
- A step can be moved up, down or to the top, by button and by dragging. Doing so switches the list to "my order".
- The order is saved in that project's planning file (`planning.overlay_path`), the file the constellation's Push to top
  uses, with its revision, history and lock. So both show one order. Stories the owner has not placed follow in the
  suggested order. Stories deferred there are left out.
- If the file changed meanwhile, or cannot be written, nothing is lost: the page says so and shows the current order.
- Placed stories that ship or disappear leave the list by themselves and cause no error, here or in the constellation.
- Without a choice of its own, a browser shows "my order" once the owner has placed a story.
- `vizzer next` in a project prints its next steps in this order, with story id, title and reason, and `--json` for tools.
  It changes nothing. Sessions use it to choose work.
- Reading the next steps of 14 projects stays inside the hub's three-second refresh, off the request thread; a press answers
  within 60 ms.

## Not included

Sizing stories, and proposing steps that are not stories.

## Named tests

- `tests/test_hub_next_steps.py::test_suggested_order_and_reasons`
- `tests/test_hub_next_steps.py::test_waiting_and_parked_stories_are_left_out`
- `tests/test_hub_next_steps.py::test_the_order_is_saved_in_the_projects_planning_file`
- `tests/test_hub_next_steps.py::test_a_stale_or_unwritable_file_changes_nothing`
- `tests/test_hub_next_steps.py::test_next_prints_the_owners_order`
- `tests/test_hub_next_steps.py::test_a_placed_story_that_is_gone_breaks_nothing`
- `tests/test_hub_next_steps.py::test_a_save_never_uses_settings_that_changed_meanwhile`
- `web/tests/hub-one-screen.spec.ts::the_saved_order_shows_in_a_new_browser`
- `web/tests/hub-one-screen.spec.ts::moving_a_step_switches_to_my_order`

## Approval

2026-12-31: chosen by Ryder in the mockup and on the hub (Vizzer answers, revisions 38 and 39).
