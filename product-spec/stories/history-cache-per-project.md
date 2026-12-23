# One history cache per project, and none left behind

> Status: shipped
> Deps: [session-history-upstream-integration](session-history-upstream-integration.md)
> Release: R1
> Tags: session-history, privacy, cache

## Origin

Ryder, 2026-12-23: "fix the other things", after two findings. Every project
served as `.` used one shared history cache, so serving one project cleared
another's history. And `~/.cache/vizzer` held 4,940 caches without any history,
left by temporary projects.

## Acceptance

- The cache belongs to the project's resolved folder, however the path was typed.
  Two projects served as `.` never share history, in one process or in several.
- When a server first opens session history, it removes other caches in
  `~/.cache/vizzer` that hold no event and no session and that no server has
  updated for 7 days. A server using a cache updates it every 30 seconds and locks
  it while it runs, so one that wakes from sleep keeps its cache.
- Where the system has no such locks (Windows), nothing is removed.
- A cache with any history, an unreadable database, a file Vizzer does not know or
  no Vizzer record is never removed. It is checked again just before removal.
- A cache placed elsewhere never causes its neighbours to be removed.

## Not included

- Moving history out of an old shared cache. Transcripts from the last 14 days are
  read again; the old folder and its archives stay on disk.

## Named tests

- `tests/test_session_history.py::test_projects_served_as_dot_keep_separate_history`
- `tests/test_session_history.py::test_only_idle_caches_without_history_are_removed`

## Test plan (RC, not automated)

Serve two real projects as `.` in turn and check each keeps its trails.
