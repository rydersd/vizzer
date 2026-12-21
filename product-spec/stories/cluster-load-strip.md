# Show machine load for the local cluster at the top of the screen

> Status: specced
> Deps: none
> Release: R2
> Tags: shell, cluster, agents

## Owner intent

Ryder, 21 Dec 2026: "vizzer should also show machine load stats at the top of
the screen", then "all machines on local cluster".

## Acceptance

- A one-line strip at the top of every vizzer view lists each machine on the
  local cluster (the tailnet machines LocalCluster knows: today rezmac, rezbox,
  doombook, rez4090, rez23), by name.
- Each machine shows CPU busy %, memory used of total, and GPU busy % where
  the machine reports it. A value that isn't reported reads "unknown", never 0.
- An offline machine says offline; a reading older than 15 seconds is shown as
  stale. vizzer never invents a number.
- Readings refresh about every 5 seconds without reloading the page, and the
  strip never blocks an interaction (the 60 ms budget holds).
- The strip stays on one line. When the window is too narrow, machines beyond
  the width collapse into a "+N" button that lists the rest.
- With no cluster source running, the strip shows one line saying so and how to
  start it; the rest of vizzer works as before.
- The stats are read-only: vizzer shows load, it never starts, stops or moves
  work (product identity: it shows; it never decides).

## Not included

History graphs, alerts, and per-process breakdowns.

## Named tests (planned)

- `tests/test_cluster_load.py::test_strip_lists_every_cluster_machine`
- `tests/test_cluster_load.py::test_unreported_values_read_unknown_not_zero`
- `tests/test_cluster_load.py::test_offline_and_stale_machines_are_marked`
- `tests/test_cluster_load.py::test_missing_source_shows_one_line_and_vizzer_still_works`
- `tests/test_cluster_load.py::test_strip_stays_one_line_and_overflows_to_more_button`
- `web/tests/constellation-perf.spec.ts::cluster_strip_refresh_within_60ms`

## Approval

- Proposed 2026-12-21 from the owner's request above; awaiting confirmation.
- 2026-12-21: approved by Ryder in chat ("LocalCluster feed"): LocalCluster serves its per-machine metrics on a localhost-only JSON endpoint; vizzer reads that and never measures machines itself.
