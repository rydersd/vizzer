# Icons that need the owner pulse

> Status: idea
> Deps: []
> Release: R1
> Tags: constellation, owner-decisions, motion

## Origin

Ryder, 2026-12-23, about the three dots Claude Code shows while thinking: "that's
the kind of pulse i want in vizzer on icons which are in need of users" attention.

## Intent

The owner should see at a glance which stories are waiting for them. Today every
story with an open question has a still × on the map. A ring fades in and out only
when the question blocks current work or sits on a recommended story, and it keeps
the same time as the ring on active work, so the two read alike.

## Acceptance

- On the map, the × of every story with an open owner question grows and shrinks
  smoothly. Nothing else on the map pulses this way.
- The motion follows the reference: size follows a cosine wave from two thirds to
  four thirds of the normal size, over 1.44 seconds. Colour and opacity stay constant.
- Neighbouring icons are a quarter cycle apart from left to right, so the pulse
  travels instead of flashing all at once.
- The × on the question count at the top of the page pulses the same way while any
  question is open.
- The ring stays, and still means that the question blocks work or sits on a
  recommended story. Active-work rings do not change.
- An icon stops pulsing when its question is answered or its story is open in the
  panel, and rests at its normal size.
- Faded, filtered and distant stories do not pulse.
- The pulse never changes the clickable area, the layout or the story's own shape.
- With reduced motion the icons stay still at normal size. The colour and × still
  mark them, so motion is never the only sign.
- An idle map repaints no more often than today (every 125 ms), and a hidden tab
  does no pulse work.

## Not included

- Pulsing for reviews awaiting a verdict, bugs, conflicts or failed checks.
- Sound, notifications or a changed page title.

## Design note

[PR #115](https://github.com/rydersd/vizzer/pull/115) changes the same drawing code
and adds a halo to question stories while questions are in focus. Build this after it
merges, and check the halo and pulse together.

## Named tests

- (planned) `tests/test_attention_pulse.py::test_every_open_question_pulses_and_nothing_else_does`
- (planned) `tests/test_attention_pulse.py::test_size_follows_the_reference_wave_and_neighbours_are_offset`
- (planned) `tests/test_attention_pulse.py::test_pulse_stops_when_answered_or_open_in_the_panel`
- (planned) `tests/test_attention_pulse.py::test_reduced_motion_keeps_a_still_mark`
- (planned) `tests/test_attention_pulse.py::test_click_area_does_not_change_during_the_pulse`
- (planned) `tests/test_attention_pulse.py::test_idle_repaint_rate_is_unchanged`

## Test plan (RC, not automated)

Open illdraw, which has six open questions. Judge whether the pulse is noticeable
without being distracting, in each theme and zoomed out.
