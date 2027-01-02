# A key for Peaks that folds into its button

> Status: shipped
> Deps: [peaks-map](peaks-map.md), [forest-key](forest-key.md)
> Release: R3
> Tags: constellation, peaks, accessibility

Part of [read any stone or peak](peaks-read.md), which holds Ryder's words, and of [the peaks epic](peaks-view.md), which holds
the rules that apply here.

## Outcome

Someone who opens Peaks for the first time learns what the marks mean, and which ones mean nothing.

## Acceptance

- The folding key shows finished and unfinished stones, a cairn and a loose stone, and says what means nothing. It opens
  once for this view, whether or not the forest's key has been seen.

## Named tests

- `web/tests/peaks.spec.ts::key_opens_once_for_this_view`
- `web/tests/peaks.spec.ts::key_explains_the_marks_and_what_means_nothing`
- `web/tests/peaks.spec.ts::the_key_fits_over_the_map_and_moves_nothing`
- `web/tests/peaks.spec.ts::the_map_keeps_its_height_when_a_peak_is_chosen`
- `web/tests/peaks.spec.ts::the_card_of_a_stone_stays_beside_the_open_key`

The movement, the nine seconds, the pauses and the keyboard are the shared key's, with their tests in
[the forest's key](forest-key.md).

## Notes from the build, 2027-01-01

- Besides the marks in the acceptance it names a peak, and it says what a trail means, as [trails](peaks-trails.md) asks.
- Its stones are drawn by the code that draws the range, so the key cannot show other marks than the land.
- It says "waiting or not" for a dotted stone, because a waiting Story looks the same there. The stone's card says which it is.
- It does not explain the links of an open Story, the brackets in the list or what a filter does. The text below and the cards
  say that where it happens, and a longer key would fold before it is read.
- When [stones](peaks-stones.md) get sizes with a meaning, the last line has to change with them.

## Owner check

Open Peaks in a private window after the forest, and read the key without touching anything.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).

## Closed 2027-01-02

Every named test passed in the full check round of 2027-01-02, and the work was merged with
[PR #192](https://github.com/rydersd/vizzer/pull/192). Safari itself, an iPad and VoiceOver were not tried. The owner check above
is still open.
