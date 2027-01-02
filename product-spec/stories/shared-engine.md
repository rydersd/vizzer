# Projects share the hub's Vizzer

> Status: shipped
> Deps: [project-hub](project-hub.md), [local-themes-and-fonts](local-themes-and-fonts.md)
> Release: R1
> Tags: hub, distribution, engine

## Origin

Ryder, 2026-12-23: "make the shared vizzer". This approves the first proposed later
Story in [project-hub](project-hub.md), and with it the change to the rule that every
project runs its own copy. It came up because private themes were missing from every
project whose copy was too old to load them.

## Intent

A fix or a theme reaches a project when the hub is updated, not when someone updates
that project's copy.

## Acceptance

- `vizzer hub engine <name> shared` makes the hub open and refresh a project with the
  hub's Vizzer. `own` switches it back. Neither changes a file in the project, and
  the choice is kept in the hub's list. Every project starts on its own copy.
- A folder that has `vizzer/vizzer.toml` and no engine copy can be registered. It
  uses the shared Vizzer.
- Switching is refused when it would lose something: the project's copy has files the
  hub's Vizzer lacks, or files edited in the project. The refusal names them.
  `--drop-local-changes` switches anyway. An edit is recognised by comparing with
  Vizzer's Git history; without that history every differing file is named.
- The hub runs a private snapshot of its own code, so editing or updating the Vizzer
  checkout never changes a running server. A new snapshot is used after the hub restarts.
- Answers, edits and settings work as before and stay in the project. An older copy
  left in the project does not make the shared server refuse them.
- Pages drawn by another version are redrawn: after switching, after the hub is
  updated, and after someone refreshes the project with its own copy.
- Switching needs no hub restart. The hub stops a server it started with the other
  engine. One it did not start keeps running, and its row says it is not the shared one.
- One hub runs per user. A second one says so and stops, because two would refresh the
  same projects at once and could redraw each other's pages.
- The list shows which projects use the shared Vizzer and its version.

## Not included

- Removing the copies from projects. Agents and CI still call `vizzer/engine` there,
  and a check run with an old copy will report pages drawn by the shared Vizzer as stale.
- Switching any project. On 2026-12-23 none could switch without a loss or a decision:
  - EQ_AI_Experience: two edited files, an always-light palette and a second status format.
  - SpuriousEcosystem: a catalog adapter and an activity view Vizzer lacks.
  - IllTool, illdraw, Illmater and ps-die: 33 to 39 files Vizzer lacks, among them
    reviews, CI status and bug pulse.
  - vidback: about 20 files that match no recorded version.

## Proposed later Stories

1. Bring the missing features home, smallest first: the EQ and SpuriousEcosystem
   ones, then the IllTool family's through
   [cross-project intake](cross-project-change-intake.md).
2. Replace a switched project's copy with a small launcher for the shared Vizzer.

## Named tests

- `tests/test_shared_engine.py::test_a_shared_project_runs_the_hub_vizzer_and_saves_its_answers`
- `tests/test_shared_engine.py::test_switching_refuses_to_lose_what_only_the_project_has`
- `tests/test_shared_engine.py::test_pages_drawn_by_another_version_are_redrawn_once`
- `tests/test_shared_engine.py::test_only_one_hub_runs_and_a_changed_snapshot_is_replaced`

## Test plan (RC, not automated)

Switch a real project on a Mac with private themes. Check the themes appear, answer a
question, refresh with the project's own copy and watch the page return to the shared
version, update Vizzer and restart the hub, then switch back to `own`.

## Closed 2027-01-01

Every named test ran and passed on 2027-01-01, none skipped. Nine registered projects run on the shared Vizzer that day.
