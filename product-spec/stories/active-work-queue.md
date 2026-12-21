# Active work queue beside the map

> Status: specced
> Deps: [open-dependency-periphery](open-dependency-periphery.md)
> Release: R2
> Tags: constellation, activity, agents, queue

## Owner intent

Ryder, 21 Dec 2026: "when looking at a story, and features. I want to be able
to select the dependencies and send them to the work q. the active work q
should be a running list on the right side of the screen showing what is
working on it, agent, agent team, how long it's beein working on it, how many
tests have run, how much progress toward the goal. When the detail view is
visible, the work list should be pinned to it and push away from the edge.
Agent teams should be depicted differently than agents, claude vs codex should
show which model tier is working on the task (fable/astra, opus/sol, etc and if
it's a local model, show that as well)"

## Acceptance

- **Send to the queue.** When a Story or epic is selected, its open
  prerequisites (the ones the dependency periphery pulls in) can be ticked and
  sent to the work queue in one action. Sent items join the queue as waiting,
  in the order chosen; an item already queued or in progress is not added twice.
- **A running list on the right.** The queue is a list docked to the right edge
  of the map, live as the activity feed changes. Each row shows:
  - the Story it works on (choosing it opens the Story);
  - who is working: a single agent, or an agent team drawn differently (a team
    shows its member count and lists its members on expand);
  - the vendor and model tier for each agent: Claude (Fable, Opus, Sonnet,
    Haiku), Codex (Sol, Terra, Luna), or a local model shown by its own name
    and marked local;
  - how long it has been working, from its start time;
  - how many tests have run, and how many passed;
  - progress toward its goal as done of total (for example acceptance
    criteria met of those named), never an invented percentage.
  Waiting items sit below working ones and show no timer.
- **Pinned to the detail view.** When the detail panel is open, the queue sits
  against the panel's left edge and moves with it as the panel opens, closes or
  is resized; it never covers the panel or the map's controls.
- **Feed fields.** The activity feed gains optional fields for team members,
  vendor, model tier, local, startedAt, tests run and passed, and progress done
  and total. A record without them still shows, with those cells left out, and
  `vizzer check` warns about malformed values instead of dropping the record.
- Opening, collapsing and updating the queue stay inside the 60 ms interaction
  budget with 50 queued items.

## Not included

Starting or stopping agents from the queue. Vizzer shows the work; agents
still pick up their tasks from the feed themselves.

## Open questions (in vizzer)

- How a sent item reaches agents: written to the activity feed as `queued`
  (default), or kept in a separate queue file. Resolved 2026-12-21: activity
  feed (see the amendment below).

## Named tests (planned)

- `tests/test_active_work_queue.py::test_send_selected_prerequisites_queues_each_once`
- `tests/test_active_work_queue.py::test_feed_reads_team_vendor_tier_tests_and_progress`
- `tests/test_active_work_queue.py::test_record_without_optional_fields_still_shows`
- `web/tests/work-queue.spec.ts::team_rows_differ_from_agent_rows`
- `web/tests/work-queue.spec.ts::queue_pins_to_open_detail_panel`
- `web/tests/constellation-perf.spec.ts::work_queue_within_60ms`

## Amendment — 2026-12-21, transport and global feature

- **Transport** (Ryder in vizzer, question:queue-transport, "Into the activity
  feed as 'queued' records"): sending an item writes a `queued` record to the
  activity feed that agents already write and vizzer already reads; queued and
  working items live together. No separate queue file.
- **Global** (question:last-two-items): the queue is a global feature. Sending
  works from a selected Story, epic or capability (feature), and the list
  shows in every map view, not only while a Story is selected.

## Approval

- Proposed 2026-12-21 from the owner's request above; awaiting confirmation.
- 2026-12-21 15:48: approved by Ryder in vizzer (question:dependency-and-queue-stories, "Approve both"); the dependency view is built first.
