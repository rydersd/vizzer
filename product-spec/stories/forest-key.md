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
- In a project with sizes it also says that a bigger leaf is a bigger story, and that a broken outline has no size yet.
  Without any size it says "Sizes not recorded".
- After nine seconds it folds: its leaves move into the **Show key** button and become its icon. The count stops while
  the pointer or the keyboard focus is in it, and while the page is hidden. A key opened by hand stays open until it is
  closed by hand.
- Show key and Hide key open and close it at any time, also during the movement. Later visits start with it closed.
- With reduced motion it stays as long, and then closes without the movement.
- The button's spoken name and state say whether the key is open. Nothing on the map moves when it opens or closes.

## Not included

A help page for the forest.

## Named tests (planned)

- `web/tests/forest.spec.ts::key_is_open_once_then_folds_into_its_button`
- `web/tests/forest.spec.ts::key_stays_while_pointed_at_or_focused`
- `web/tests/forest.spec.ts::key_button_works_during_the_movement_and_says_its_state`
- `web/tests/forest.spec.ts::key_closes_after_the_same_time_without_movement`
- `web/tests/forest.spec.ts::key_explains_the_three_states_and_what_means_nothing`
- `web/tests/forest.spec.ts::opening_the_key_moves_nothing_on_the_map`
- `web/tests/forest.spec.ts::a_key_opened_by_hand_stays_open`
- `web/tests/forest.spec.ts::the_count_stops_while_the_page_is_hidden`
- `web/tests/forest.spec.ts::the_key_follows_a_change_of_theme`
- `web/tests/forest.spec.ts::closing_the_key_gives_the_keyboard_to_its_button`
- `web/tests/forest.spec.ts::the_key_arrives_at_once_when_the_view_changes_its_size`
- `web/tests/forest.spec.ts::the_card_of_a_leaf_stays_beside_the_open_key`
- `web/tests/forest.spec.ts::the_key_shows_sizes_only_in_a_project_with_sizes`

## State

2027-01-01: built, not yet merged. Decided while building, not by Ryder: the key lies over the lower right corner of the land,
near its button, because in the line below the land it would change the height of the map. It opens by itself once in a
browser, not once for each project, and counts as seen from the first moment it can be seen. The words about sizes follow
[the forest epic](forest-view.md), which asked for them before leaves had sizes.

## Test plan (RC, not automated)

Open the forest in a private window and watch the key fold without touching anything.

## Approval

- 2026-12-31: Ryder approved the drawing ("forrest is good … otherwise ship it") and asked for the epic and its Stories
  ("create the epic and stories").
- 2026-12-31: Ryder confirmed the wording: "Yes, build as written" (`question:forest-stories-approval`).
