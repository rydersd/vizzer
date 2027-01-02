# Icons that need the owner twinkle

> Status: shipped
> Deps: []
> Release: R1
> Tags: constellation, owner-decisions, motion

## Origin

Ryder, 2026-12-23, about Claude Code's animation while thinking: "that's the kind of
pulse i want in vizzer on icons which are in need of users" attention. After a first
demo copied the three dots that change size: "there is no glare like there is in the
animation.where i's faded out and goes full bright with a glow behind it." That is
the progress dot beside each step, which fades fully out and back every second.

A second demo faded the marks with a wide glow: "it's too much , and really don't want
the indicator to change size, maybe just the background glow and only 15% the size it
curenly is, but perhaps it could twinkle", as "a circle with high amplitude noise
pushing out from the points". On the third: "for the spike pulse pull them tighter at
the base, and have them be background only. but you got what i was thinking."

## Intent

The owner should see at a glance which stories are waiting for them. Today every
story with an open question has a still × on the map. A ring fades in and out only
when the question blocks current work or sits on a recommended story, and it keeps
the same time as the ring on active work, so the two read alike.

## Acceptance

- On the map, the question mark (× or badge) of every story with an open owner
  question has a thin, steady glow that reaches a third of its radius past its edge.
- At random moments, separately for each mark, a white glint flares behind it: a
  circle with 11 to 16 sharp points of uneven length, mostly short with a few long. The
  points are narrow where they leave the circle, and keep their length on small icons. It flares fast, flickers and dies away
  within 0.8 seconds, then rests 0.9 to 4.7 seconds.
- The mark never changes size, colour or opacity. The glow and glint sit behind every
  icon on the map.
- On a light background, where white cannot show, the points are edged in the question
  colour.
- The mark on the question count at the top of the page glows and glints the same way
  while it counts any open question.
- The ring stays, and still means that the question blocks work or sits on a
  recommended story. Active-work rings do not change.
- An icon stops twinkling when its question is answered or its story is open in the
  panel, and loses its glow.
- Faded, filtered and distant stories do not twinkle.
- The twinkle never changes the clickable area, the layout or the story's own shape.
- With reduced motion the glow stays and nothing glints. The colour and × still
  mark them, so motion is never the only sign.
- An idle map repaints no more often than today (every 125 ms), and a hidden tab
  does no twinkle work. Between glints nothing is drawn.

## Not included

- Twinkling for reviews awaiting a verdict, bugs, conflicts or failed checks.
- Sound, notifications or a changed page title.

## Design note

The map repaints 8 times a second when idle, too slowly for a glint. Draw the
glow and glint on small canvases under the map, so the map repaints no more often. The
[demo code](../../docs/dev/attention-twinkle-reference.js) works this way.

[PR #115](https://github.com/rydersd/vizzer/pull/115) changes the same drawing code
and adds a halo to question stories while questions are in focus. Whichever merges
second checks the halo and glint together.

## Named tests

- `tests/test_attention_pulse.py::test_every_open_question_twinkles_and_nothing_else_does`
- `tests/test_attention_pulse.py::test_the_count_mark_sits_on_its_sign_and_survives_a_new_label`
- `tests/test_attention_pulse.py::test_glow_and_glint_stay_behind_the_icons_and_the_mark_never_changes`
- `tests/test_attention_pulse.py::test_twinkle_stops_when_answered_or_open_in_the_panel`
- `tests/test_attention_pulse.py::test_reduced_motion_keeps_a_still_mark`
- `tests/test_attention_pulse.py::test_click_area_does_not_change_during_a_glint`
- `tests/test_attention_pulse.py::test_idle_repaint_rate_is_unchanged`
- `tests/test_attention_pulse.py::test_points_are_edged_in_the_question_colour_on_a_light_page`

## Test plan (RC, not automated)

Open illdraw, which has six open questions. Judge whether the pulse is noticeable
without being distracting, in each theme and zoomed out.

## Closed 2027-01-01

Every named test ran and passed on 2027-01-01, none skipped. The look itself is the owner's to judge, as the test plan says.
