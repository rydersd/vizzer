# Icons that need the owner pulse

> Status: idea
> Deps: []
> Release: R1
> Tags: constellation, owner-decisions, motion

## Origin

Ryder, 2026-12-23, about Claude Code's animation while thinking: "that's the kind of
pulse i want in vizzer on icons which are in need of users" attention. After a first
demo copied the three dots that change size: "there is no glare like there is in the
animation.where i's faded out and goes full bright with a glow behind it." That is
the progress dot beside each step, which fades fully out and back every second.

## Intent

The owner should see at a glance which stories are waiting for them. Today every
story with an open question has a still × on the map. A ring fades in and out only
when the question blocks current work or sits on a recommended story, and it keeps
the same time as the ring on active work, so the two read alike.

## Acceptance

- On the map, the question mark (× or badge) of every story with an open owner
  question fades to 20% and returns to full brightness over 1.4 seconds, with a soft
  glow behind it that is strongest at full brightness and gone when faded.
- At its brightest the mark is fully opaque, however far away its story is.
- The glow sits behind the map's icons, so it never hides a neighbouring story.
- All marks brighten together. Nothing else on the map pulses this way.
- The mark on the question count at the top of the page fades and glows the same way
  while any question is open.
- The ring stays, and still means that the question blocks work or sits on a
  recommended story. Active-work rings do not change.
- An icon stops pulsing when its question is answered or its story is open in the
  panel, and rests at full brightness without the glow.
- Faded, filtered and distant stories do not pulse.
- The pulse never changes the clickable area, the layout or the story's own shape.
- With reduced motion the marks stay still at full brightness. The colour and × still
  mark them, so motion is never the only sign.
- An idle map repaints no more often than today (every 125 ms), and a hidden tab
  does no pulse work.

## Not included

- Pulsing for reviews awaiting a verdict, bugs, conflicts or failed checks.
- Sound, notifications or a changed page title.

## Design note

The map repaints 8 times a second when idle, too slowly for a smooth fade. Draw the
marks as page elements over and under the map, so the browser animates them and the
map repaints no more often. A demo on illdraw's map worked this way.

[PR #115](https://github.com/rydersd/vizzer/pull/115) changes the same drawing code
and adds a halo to question stories while questions are in focus. Build this after it
merges, and check the halo and pulse together.

## Named tests

- (planned) `tests/test_attention_pulse.py::test_every_open_question_pulses_and_nothing_else_does`
- (planned) `tests/test_attention_pulse.py::test_mark_fades_and_reaches_full_brightness_with_the_glow_behind_the_icons`
- (planned) `tests/test_attention_pulse.py::test_pulse_stops_when_answered_or_open_in_the_panel`
- (planned) `tests/test_attention_pulse.py::test_reduced_motion_keeps_a_still_mark`
- (planned) `tests/test_attention_pulse.py::test_click_area_does_not_change_during_the_pulse`
- (planned) `tests/test_attention_pulse.py::test_idle_repaint_rate_is_unchanged`

## Test plan (RC, not automated)

Open illdraw, which has six open questions. Judge whether the pulse is noticeable
without being distracting, in each theme and zoomed out.
