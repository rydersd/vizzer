# Point at a stone to see what it waits for

> Status: shipped
> Deps: [peaks-map](peaks-map.md), [forest-point-at-a-leaf](forest-point-at-a-leaf.md)
> Release: R3
> Tags: constellation, peaks, navigation

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

The owner learns what holds a Story up without opening it.

## Acceptance

- Pointing at a stone names the Story, its status, and each unfinished Story it needs, with that Story's peak when it is
  another one. The rest fades, and lines join the stone to the Stories it needs.

## Named tests

- `web/tests/peaks.spec.ts::pointing_at_a_stone_names_what_it_needs`
- `web/tests/peaks.spec.ts::pointing_draws_lines_and_moving_away_restores_the_range`
- `web/tests/peaks.spec.ts::in_a_peak_only_its_own_stones_answer`
- `web/tests/peaks-point.test.ts::the_stone_drawn_last_under_the_pointer_is_found`
- `web/tests/peaks-point.test.ts::its_own_peak_never_hides_a_stone_and_another_one_does`
- `web/tests/peaks-point.test.ts::the_found_outline_is_the_painted_one`

## State

2027-01-01: built. The card and the lines are the forest's own, in files both views use. Decided while building, not by Ryder: a
peak's number comes before a stone beneath it; the part of a stone that still shows behind other ground can be pointed at; the
card of a finished Story says "It needs, still unfinished" and not "Needs first", in the forest too.

## Owner check

Point at ten waiting stones in a real project and compare what is named with the Stories themselves.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
