# A bigger story has a bigger leaf

> Status: building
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

- A leaf's area grows with its story's size in five steps, each about 1.7 times the one before. Size 3 is as
  big as a leaf without sizes. Size 5 has eight times the area of size 1.
- In a project with sizes, an unfinished story without one has a leaf of size 3 with a broken outline. A waiting one has its
  dots in groups. A finished story without a size gets no mark.
- Leaves with a size do not differ by nature as well.
- Big leaves get more room in their crown, so that tree grows taller and wider. A new or changed size changes that tree
  only. It never moves a tree or the land.
- In a project with sizes, pointing at a leaf says its story's size. For an unfinished story without one it says "Size not
  recorded".
- A project without any size is drawn exactly as before.

## Named tests

- `web/tests/forest-tree.test.ts::a_leaf_grows_by_area_in_five_steps_and_size_3_is_as_before`
- `web/tests/forest-tree.test.ts::big_leaves_have_room_and_stay_in_their_tree`
- `web/tests/forest-tree.test.ts::a_missing_size_breaks_the_outline_and_moves_nothing`
- `web/tests/forest-tree.test.ts::a_new_size_moves_no_tree_and_no_land`
- `web/tests/forest-model.test.ts::sizes_come_from_the_shared_value`
- `web/tests/forest.spec.ts::the_size_of_a_story_shows_on_its_leaf_and_in_its_text`

## State

2027-01-01: built. Looked at on a project with 376 stories, 202 of them with a size: the steps are easy to tell apart on
broad leaves. A willow's leaves are slim, so there the sizes show from inside the grove rather than from far away. Decided
while building, not by Ryder: a tree with big leaves grows taller and wider, but takes no more ground, so its crown can
reach over a neighbour. The list of stories does not say the sizes.

## Test plan (RC, not automated)

On a real project with sizes, find the three largest unfinished stories in the forest and compare them with the map.

## Approval

- 2027-01-01: Ryder chose "Strong: size 5 has 8 times the area of size 1" (`question:forest-leaf-size-strength`, revision 54). The
  question said that the choice also approves this Story: "leaves grow in five steps, size 3 is today's leaf, a story without
  a size has a broken outline, and a new size never moves a tree or the land".
- Pointing at a leaf and reading its size was added from the rules [all views share](story-sizes.md).
