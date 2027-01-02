# One Vizzer hub that opens every project

> Status: shipped
> Deps: [stable-local-startup](stable-local-startup.md), [history-cache-per-project](history-cache-per-project.md)
> Release: R1
> Tags: hub, distribution, served, self-hosting

## Origin

Ryder, 2026-12-23: "rather than having vizzer integrate into apps per project,
can the apps just register into a vizzer service and send their data in. vizzer
can launch the views for each project?" Then: "i'm assuming it won't be a big deal
to switch to a hub model." Asked whether that means registering a folder or
posting data: "register a folder seems right, and the data is ingested by a watcher?" Then, on this Story: "lets do the larger work of making vizzer the
hub, use an agent team".

## Intent

Each project carries its own copy of the Vizzer engine, startup service and port.
Copies drift and fixes have to be carried between them. The owner wants one place
that knows every project and opens its views.

## What the code says (measured 2026-12-23)

- Five project servers run on this Mac, on ports 8477, 8480, 8481, 8766 and 57727.
- Opening projects from one place is small. A server already takes a project
  folder and a port.
- Replacing the copies is not small. Against current Vizzer, IllTool's served copy
  and illdraw each have 15 Python modules Vizzer lacks, and Illmater has 20. They
  include reviews, CI status and bug pulse. Switching those projects now would
  remove views the owner uses.
- EQ_AI_Experience is close: apart from its launcher, two files differ from every
  known Vizzer version.
- No general watcher exists. A server rebuilds its views after an answer; other
  edits wait for a refresh. The radar watcher is opt-in and set up only for Vizzer.
  SpuriousEcosystem is being served from a work graph last written on 2026-08-14.
- The ps-die folder is a link to illdraw, so they are one project with one server.

This Story therefore covers the hub. Sharing one engine is a proposed later Story.

## Acceptance

- `vizzer hub add <folder>` registers a project and `vizzer hub remove <name>`
  forgets it. Neither changes a file in the project. The list is kept per user on
  this Mac, outside every repository.
- Registering is explicit. The hub never scans the disk or adds folders itself, and
  a git worktree is refused unless the owner names it with a flag.
- One local address lists every registered project with its name, folder, engine
  version, whether it is running, its open-question count and when it last refreshed.
- Opening a project shows its own views. If its server is running the hub uses it;
  otherwise the hub starts that project's own engine and shows progress. The list
  responds within 60 ms and never waits for a slow project.
- The hub chooses a free port when a project's port is taken by another project.
  It confirms that a server belongs to the expected folder before opening it.
- Each project keeps its own address, so drafts, settings and write permission in
  one project are never available to another.
- A watcher keeps each registered project current. It checks the source files named
  in the project's own settings (added, changed, renamed and deleted) and the
  current Git commit, then runs that project's own refresh. It is on by default and
  can be turned off per project.
- A saved change starts a refresh within 15 seconds, once the files have been quiet
  for 3 seconds. Changes made during a refresh cause one more, never a queue.
- Files a refresh writes never trigger another refresh. Only one project refreshes
  at a time, and an unchanged project is never rebuilt.
- A failed refresh keeps the last good views, shows the reason and time in the list,
  and retries with increasing delays.
- The watcher never commits, pulls, pushes or runs anything but the project's
  refresh. Refresh rewrites generated files, so ones a project tracks in Git can
  show as modified, as they do today.
- Data stays in the project. The hub copies none of it, and answers are still
  written to that project's repository.
- One broken, missing or slow project is shown as such and never affects the rest.
- The hub stops only servers it started. Existing startup services keep working and
  are neither changed nor removed.
- The hub listens on 127.0.0.1 only, with the same Host and CSRF checks as a project
  server. Only the command line can register a folder; a web page cannot.
- A project works without the hub exactly as it does today.

## Not included

- Removing engine copies or existing startup services.
- Starting the hub at login. That adds a service to the Mac and needs its own yes.
- Projects posting data to the hub. Apps with no folder on this Mac are not covered.
- Combined search, a combined map, or projects on other machines.

Added 2027-01-01 with Ryder's approval of the [one-hub design](../../docs/superpowers/specs/2026-12-31-one-hub-design.md): projects on
other computers of the owner are covered by [hub-lists-every-computer](hub-lists-every-computer.md) and the Stories after it. Addresses
beyond this Mac are then reachable only through the owner's private Tailscale network; the hub itself still listens on 127.0.0.1.

## Proposed later Stories

1. **Projects share one engine.** Approved by Ryder on 2026-12-23; see
   [shared-engine](shared-engine.md). The hub runs its own engine for a project whose
   copy has nothing Vizzer lacks, starting with EQ_AI_Experience. The project keeps
   its settings and data. This amends the current rule that Vizzer installs a copy
   into each project, so it needs Ryder's approval.
2. **Bring the forked modules home**, one feature at a time, through
   [cross-project intake](cross-project-change-intake.md). IllTool, illdraw and
   Illmater can share the engine only after this.

## Named tests

- `tests/test_hub.py::test_register_and_remove_leave_the_project_unchanged`
- `tests/test_hub.py::test_a_worktree_is_refused_unless_named`
- `tests/test_hub.py::test_a_running_server_is_reused_and_a_stopped_one_is_started`
- `tests/test_hub.py::test_two_projects_with_the_same_port_both_open`
- `tests/test_hub.py::test_a_server_for_another_folder_is_never_opened`
- `tests/test_hub.py::test_an_answer_is_written_only_to_its_own_project`
- `tests/test_hub.py::test_added_changed_renamed_and_deleted_sources_each_refresh_once`
- `tests/test_hub.py::test_a_refresh_never_triggers_itself`
- `tests/test_hub.py::test_a_change_during_a_refresh_causes_one_more`
- `tests/test_hub.py::test_a_failed_refresh_keeps_the_last_good_views_and_retries`
- `tests/test_hub.py::test_a_hung_project_does_not_delay_the_list`
- `tests/test_hub.py::test_the_hub_stops_only_servers_it_started`
- `tests/test_hub.py::test_hub_refuses_other_hosts_and_web_registration`

## Test plan (RC, not automated)

Register Vizzer, IllTool, Illmater and illdraw. Open each, answer one
question in two of them, then restart the hub with a project server still running.

## Design notes

- The watcher polls file times and sizes. Vizzer's runtime uses only the Python
  standard library, which has no macOS file-event support.
- A full rebuild takes 5 to 20 seconds on a large project, so the views follow a
  saved change by that long plus the wait above.
- Before building, measure one polling pass over IllTool, the largest project here
  at about 1,000 items, and set the polling interval from it.

## Evidence

- 2026-12-23: PR #119, merged as 5c69dc1. Local CI 7 of 7 on d068208, covering every
  named test on Python 3.9 to 3.13. The test plan above is still Ryder's to do.
- One pass over IllTool's sources takes about 0.1 s of CPU, so the hub checks every
  5 seconds.
- A refresh running longer than 60 seconds no longer holds up the other projects.
  Otherwise one refreshes at a time.
