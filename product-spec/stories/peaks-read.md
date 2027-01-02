# Read any stone or peak

> Status: shipped
> Deps: [peaks-turn-and-zoom](peaks-turn-and-zoom.md), [peaks-point-at-a-stone](peaks-point-at-a-stone.md), [peaks-select-a-story](peaks-select-a-story.md), [peaks-list-of-stories](peaks-list-of-stories.md), [peaks-what-a-peak-needs](peaks-what-a-peak-needs.md), [peaks-filters](peaks-filters.md), [peaks-key](peaks-key.md)
> Release: R3
> Tags: constellation, peaks, navigation, accessibility

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here. Split into the Stories below, which hold the
acceptance and the tests. This one keeps what they share, and ships when all of them have.

## Owner intent

Ryder, 31 Dec 2026, about the list in the line-drawn garden: "all the items in the list (capabilities would be expandable
yes?" Taken here to hold for this list too.

For all new views: "all the new views need to orbit around selected when user clicks a story", and "when i click on a story,
keep the relationships visible ... (also for all views)".

## Children, in the order they are built

| Story | What the owner can do when it ships |
| --- | --- |
| [peaks-turn-and-zoom](peaks-turn-and-zoom.md) | look from any side, and go into one peak |
| [peaks-point-at-a-stone](peaks-point-at-a-stone.md) | see what a Story waits for by pointing at its stone |
| [peaks-select-a-story](peaks-select-a-story.md) | open a Story and keep its relationships in view |
| [peaks-list-of-stories](peaks-list-of-stories.md) | reach and open every Story by keyboard |
| [peaks-what-a-peak-needs](peaks-what-a-peak-needs.md) | see which peaks a peak needs |
| [peaks-filters](peaks-filters.md) | filter and search without losing stones |
| [peaks-key](peaks-key.md) | learn what the marks mean |

## Owner check

On an iPad, go into a peak and open three small stones with a finger. The mockup's list does not open yet; the line-drawn
garden shows how it would work.

## Approval

- 2026-12-31: Ryder approved all seven Stories of Peaks, this one among them (`question:peaks-view-first-build`).
- 2027-01-01: Ryder chose to split it: "Split it into seven" (`question:peaks-read-split`). No acceptance wording changed. Where the
  parts are cut follows an independent assessment. Added here, not by Ryder: one planned test for what the key says, a short
  outcome and an owner check for each part, and the forest's own Stories as dependencies in place of their parents.

## Closed 2027-01-02

All seven children have shipped; [the key](peaks-key.md) was the last. The owner check above is still open.
