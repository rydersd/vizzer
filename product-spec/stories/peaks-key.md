# A key for Peaks that folds into its button

> Status: backlog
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

## Named tests (planned)

- `web/tests/peaks.spec.ts::key_opens_once_for_this_view`
- `web/tests/peaks.spec.ts::key_explains_the_marks_and_what_means_nothing`

## State

Not built. It waits for [the forest's key](forest-key.md), whose movement and button it uses.

## Owner check

Open Peaks in a private window after the forest, and read the key without touching anything.

## Approval

- 2026-12-31: approved as part of [read any stone or peak](peaks-read.md) (`question:peaks-view-first-build`), and moved here,
  with its wording unchanged, when that Story was split (`question:peaks-read-split`).
