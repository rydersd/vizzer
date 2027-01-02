# See which peaks a peak needs

> Status: shipped
> Deps: [peaks-turn-and-zoom](peaks-turn-and-zoom.md), [forest-what-a-grove-needs](forest-what-a-grove-needs.md)
> Release: R3
> Tags: constellation, peaks, dependencies

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

The owner sees which other capabilities one capability depends on.

## Acceptance

- Selecting a peak draws the forest's bracket beside the list, to each capability it needs.

## Named tests

- `web/tests/peaks.spec.ts::the_chosen_peak_has_a_bracket_to_each_peak_it_needs`

## State

2027-01-01: built, with the forest's bracket, which both views now share.

## Owner check

Choose three peaks in a real project and compare the brackets with the Stories' own dependencies.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
