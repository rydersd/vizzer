# A bigger story has a bigger leaf

> Status: backlog
> Deps: [forest-map](forest-map.md), [forest-zoom](forest-zoom.md), [story-sizes](story-sizes.md)
> Release: R2
> Tags: constellation, forest

Part of [the forest epic](forest-view.md), which holds the rulings that apply here.

## Owner intent

Ryder, 31 Dec 2026: "scale objects by the complexity / risk / effort, things that are ginormous probably need to be broken
down further. (also for all views)". Asked on 1 Jan 2027 whether leaves may be built this way: "After turning and zooming"
(`question:forest-leaf-sizes`).

## Outcome

The owner sees in the forest which stories are big, and which have no size yet.

## Acceptance

- A leaf's area grows with its story's size in five equal steps. Size 3 is as big as a leaf without sizes. How much larger
  size 5 is than size 1 is open: `question:forest-leaf-size-strength`.
- In a project with sizes, an unfinished story without one has a leaf of size 3 with a broken outline. A waiting one has its
  dots in groups. A finished story without a size gets no mark.
- Leaves with a size do not differ by nature as well.
- Big leaves get more room in their crown. A new or changed size moves leaves of that tree only, never a tree or the land.
- A project without any size is drawn exactly as before.

## Named tests (planned)

- `web/tests/forest-tree.test.ts::a_leaf_grows_by_area_in_five_steps_and_size_3_is_as_before`
- `web/tests/forest-tree.test.ts::big_leaves_have_room_and_stay_in_their_tree`
- `web/tests/forest-tree.test.ts::a_missing_size_breaks_the_outline_and_moves_nothing`
- `web/tests/forest-tree.test.ts::a_new_size_moves_no_tree_and_no_land`
- `web/tests/forest-model.test.ts::sizes_come_from_the_shared_value`

## Test plan (RC, not automated)

On a real project with sizes, find the three largest unfinished stories in the forest and compare them with the map.

## Approval

Wording not confirmed yet. The code on this branch is a trial for the picture.
