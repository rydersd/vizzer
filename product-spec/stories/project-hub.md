# One Vizzer hub that opens every project

> Status: idea
> Deps: [stable-local-startup](stable-local-startup.md), [history-cache-per-project](history-cache-per-project.md)
> Release: R1
> Tags: hub, distribution, served, self-hosting

## Origin

Ryder, 2026-12-23: "rather than having vizzer integrate into apps per project,
can the apps just register into a vizzer service and send their data in. vizzer
can launch the views for each project?" Then: "i'm assuming it won't be a big deal
to switch to a hub model."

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
- ps-die and illdraw are both configured for port 8481, so they cannot run together.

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
- Data stays in the project. The hub reads the files a project already produces,
  and answers are still written to that project's repository.
- One broken, missing or slow project is shown as such and never affects the rest.
- The hub stops only servers it started. Existing startup services keep working and
  are neither changed nor removed.
- The hub listens on 127.0.0.1 only, with the same Host and CSRF checks as a project
  server. Only the command line can register a folder; a web page cannot.
- A project works without the hub exactly as it does today.

## Not included

- Removing engine copies or existing startup services.
- Starting the hub at login. That adds a service to the Mac and needs its own yes.
- Combined search, a combined map, or projects on other machines.

## Proposed later Stories

1. **Projects share one engine.** The hub runs its own engine for a project whose
   copy has nothing Vizzer lacks, starting with EQ_AI_Experience. The project keeps
   its settings and data. This amends the current rule that Vizzer installs a copy
   into each project, so it needs Ryder's approval.
2. **Bring the forked modules home**, one feature at a time, through
   [cross-project intake](cross-project-change-intake.md). IllTool, illdraw and
   Illmater can share the engine only after this.

## Named tests

- (planned) `tests/test_hub.py::test_register_and_remove_leave_the_project_unchanged`
- (planned) `tests/test_hub.py::test_a_worktree_is_refused_unless_named`
- (planned) `tests/test_hub.py::test_a_running_server_is_reused_and_a_stopped_one_is_started`
- (planned) `tests/test_hub.py::test_two_projects_with_the_same_port_both_open`
- (planned) `tests/test_hub.py::test_a_server_for_another_folder_is_never_opened`
- (planned) `tests/test_hub.py::test_an_answer_is_written_only_to_its_own_project`
- (planned) `tests/test_hub.py::test_a_hung_project_does_not_delay_the_list`
- (planned) `tests/test_hub.py::test_the_hub_stops_only_servers_it_started`
- (planned) `tests/test_hub.py::test_hub_refuses_other_hosts_and_web_registration`

## Test plan (RC, not automated)

Register Vizzer, IllTool, Illmater, illdraw and ps-die. Open each, answer one
question in two of them, then restart the hub with a project server still running.

## Open question

Does "send their data in" mean registering a folder, as written here, or posting
data to the hub? Every current project is a folder on this Mac, so registering
needs no new code in them. Posting would serve apps with no local folder, but needs
a data format, sign-in and a copy of the data that can go stale.
Default: register a folder.
