# A key that folds into its button

> Status: backlog
> Deps: [forest-map](forest-map.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: "legend avail on demand, doesn't always need to be present. in first viewing it should show, and then
meanigfully / visibably collapse into it's trigger affordance."

## Acceptance

- The first time someone opens the forest in a browser, the key is open: finished, unfinished, waiting. It says that the
  kind of tree, the land, the rivers and the wind have no meaning.
- After about 9 seconds it folds: its leaves move into the **Show key** button and become its icon. It does not fold
  while the pointer or the keyboard focus is in it.
- Show key and Hide key open and close it at any time, also during the movement. Later visits start with it closed.
- With reduced motion it closes at once, without the movement.
- The button's spoken name and state say whether the key is open. Nothing on the map moves when it opens or closes.

## Not included

A help page for the forest.

## Named tests (planned)

- `web/tests/forest.spec.ts::key_is_open_once_then_folds_into_its_button`
- `web/tests/forest.spec.ts::key_stays_while_pointed_at_or_focused`
- `web/tests/forest.spec.ts::key_button_works_during_the_movement_and_says_its_state`
- `web/tests/forest.spec.ts::key_closes_at_once_with_reduced_motion`

## Test plan (RC, not automated)

Open the forest in a private window and watch the key fold without touching anything.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
