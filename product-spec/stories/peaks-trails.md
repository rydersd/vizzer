# Hiking trails between the peaks

> Status: backlog
> Deps: [peaks-map](peaks-map.md), [peaks-read](peaks-read.md)
> Release: R3
> Tags: constellation, peaks, dependencies

Part of [the peaks epic](peaks-view.md), which holds the rules that apply here.

## Owner intent

Ryder, 31 Dec 2026: "there should be hiking trails between them. paths' cutting into the topology."

## Acceptance

- Trails join neighbouring peaks, and neighbouring cairns on a peak. Every peak, and every cairn of two or more stones,
  can be reached on them.
- A trail is dug into the land: a level bed with short steep banks. Contours bend at it and stop at its edges. Close up,
  short ticks mark the bank.
- Trails wind to avoid steep ground and join older trails where they can.
- Pointing at a peak colors the way to each capability it needs: solid where the needed Stories are finished, dashed where
  some are not. The way uses the trails that are there, and has one of its own only where that would be a long way round.
- A trail by itself says only that two places are neighbours, and the key says so.
- Trails go round cairns. In the mockup some still pass under a loose stone where stones are crowded; here none does.
- A changed status moves no trail.

## Named tests (planned)

- `web/tests/peaks-trails.test.ts::every_peak_and_cairn_can_be_reached`
- `web/tests/peaks-trails.test.ts::contours_stop_at_the_trail_edges`
- `web/tests/peaks-trails.test.ts::no_trail_passes_under_a_stone`
- `web/tests/peaks-trails.test.ts::every_needed_capability_has_a_way`
- `web/tests/peaks-trails.test.ts::a_status_change_moves_no_trail`
- `web/tests/peaks.spec.ts::the_way_is_solid_when_finished_and_dashed_when_not`

## Owner check

Turn the land to a low angle: do the trails look cut into the slope, not drawn on it?
