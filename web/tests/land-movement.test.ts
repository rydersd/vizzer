/** Turning, tilting and zooming a drawn land. Stories: product-spec/stories/forest-turn.md, forest-zoom.md */
import { expect, test } from "vitest";

import { project, type Camera, type Size } from "../src/views/constellation/forest/camera";
import { ABOVE, between, carry, SIDE, turnBy, turnTo, zoomAt, type Place } from "../src/views/constellation/land-movement";

const SIZE: Size = { width: 1180, height: 760 };
const START: Camera = { turn: -0.5, tilt: 0.56, scale: 0.8, x: 0, y: 0, z: 0, shiftX: 12, shiftY: -31 };
const CLOSE: Camera = { ...START, turn: 2.1, tilt: 1.1, scale: 9, shiftX: -240, shiftY: 90 };
const LEAF: Place = [310, -140, 62], FAR: Place = [-5200, 4100, 30], CENTRE: Place = [0, 0, 0];
const LIMITS = { least: 0.8, most: 12 };

const seen = (camera: Camera, [x, y, z]: Place, size = SIZE) => { const view = project(camera, size); return [view.x(x, y), view.y(x, y, z)] as const; };
const gap = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("a_turn_keeps_the_place_and_size_of_any_point_at_any_zoom", () => {
  for (const camera of [START, CLOSE]) for (const place of [LEAF, FAR, CENTRE]) {
    const before = seen(camera, place);
    let now = camera;
    for (let step = 0; step < 2000; step++) now = turnBy(now, place, 0.037, step % 90 < 45 ? 0.03 : -0.03);
    expect(gap(seen(now, place), before)).toBeLessThan(0.01);
    expect(now.scale).toBe(camera.scale);
    expect(Math.abs(now.turn - camera.turn)).toBeGreaterThan(70);
  }
});

test("a_turn_really_turns_and_tilts_the_rest", () => {
  expect(gap(seen(turnBy(START, LEAF, 0.2, 0), CENTRE), seen(START, CENTRE))).toBeGreaterThan(10);
  expect(gap(seen(turnBy(START, LEAF, 0, 0.2), CENTRE), seen(START, CENTRE))).toBeGreaterThan(10);
});

test("another_point_to_turn_about_does_not_make_the_first_turn_jump", () => {
  const turned = turnBy(turnBy(START, CENTRE, 0.8, 0.2), LEAF, 0, 0);
  for (const place of [LEAF, FAR, CENTRE]) expect(gap(seen(turned, place), seen(turnBy(START, CENTRE, 0.8, 0.2), place))).toBeLessThan(1e-6);
  const nudged = turnBy(turned, LEAF, 1e-4, 0);
  for (const place of [LEAF, CENTRE]) expect(gap(seen(nudged, place), seen(turned, place))).toBeLessThan(0.1);
});

test("tilt_stops_at_the_side_and_straight_above_and_turn_does_not", () => {
  expect(turnBy(START, LEAF, 0, 9).tilt).toBe(ABOVE);
  expect(turnBy(START, LEAF, 0, -9).tilt).toBe(SIDE);
  expect(turnBy(START, LEAF, 40, 0).turn).toBeCloseTo(39.5, 9);
});

test("zoom_keeps_what_is_under_the_pointer", () => {
  for (const camera of [START, { ...CLOSE, scale: 3 }]) for (const factor of [1.3, 0.7, 50, 0.001]) {
    const pointer = seen(camera, LEAF), closer = zoomAt(camera, SIZE, pointer[0], pointer[1], factor, LIMITS);
    expect(gap(seen(closer, LEAF), pointer)).toBeLessThan(0.01);
    expect(closer.scale).toBeCloseTo(Math.min(12, Math.max(0.8, camera.scale * factor)), 9);
  }
});

test("a_view_outside_the_limits_does_not_jump_to_them", () => {
  const small = { ...START, scale: 0.5 }, large = { ...START, scale: 20 };
  expect(zoomAt(small, SIZE, 100, 100, 1, LIMITS)).toEqual(small);
  expect(zoomAt(small, SIZE, 100, 100, 0.5, LIMITS).scale).toBe(0.5);
  expect(zoomAt(small, SIZE, 100, 100, 1.2, LIMITS).scale).toBeCloseTo(0.6, 9);
  expect(zoomAt(large, SIZE, 100, 100, 2, LIMITS).scale).toBe(20);
  expect(zoomAt(large, SIZE, 100, 100, 0.9, LIMITS).scale).toBeCloseTo(18, 9);
});

test("above_and_side_keep_the_chosen_point_in_place_on_the_whole_way", () => {
  for (const camera of [START, CLOSE]) for (const tilt of [ABOVE, SIDE]) for (const place of [LEAF, FAR]) {
    const target = turnTo(camera, place, camera.turn, tilt), before = seen(camera, place);
    expect(target.tilt).toBe(tilt);
    for (let share = 0; share <= 1; share += 0.05) {
      const now = between(camera, target, share, place);
      expect(gap(seen(now, place), before)).toBeLessThan(0.01);
      expect(now.scale).toBeCloseTo(camera.scale, 9);
    }
  }
});

test("a_flight_starts_and_ends_exactly_and_moves_evenly", () => {
  expect(between(CLOSE, START, 0, LEAF)).toEqual(CLOSE);
  expect(between(CLOSE, START, 1, LEAF)).toEqual(START);
  const from = seen(CLOSE, LEAF), to = seen(START, LEAF), half = between(CLOSE, START, 0.5, LEAF), middle = seen(half, LEAF);
  expect(gap(middle, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2])).toBeLessThan(0.01);
  expect(half.scale).toBeCloseTo(Math.sqrt(CLOSE.scale * START.scale), 9);
  for (const place of [LEAF, CENTRE]) {
    expect(gap(seen(between(CLOSE, START, 1e-9, place), place), seen(CLOSE, place))).toBeLessThan(0.01);
    expect(gap(seen(between(CLOSE, START, 1 - 1e-9, place), CENTRE), seen(START, CENTRE))).toBeLessThan(0.01);
  }
});

test("a_flight_takes_the_shorter_way_round", () => {
  const many = turnBy(START, CENTRE, 6 * Math.PI + 0.4, 0);
  for (const share of [0.01, 0.5, 0.99]) {
    const left = between(many, START, share, CENTRE).turn - START.turn;
    expect(Math.abs(Math.atan2(Math.sin(left), Math.cos(left)))).toBeLessThanOrEqual(0.4);
  }
});

test("a_new_window_size_keeps_angle_and_zoom", () => {
  const before = START, after = { ...START, scale: 0.5 };
  expect(carry(before, before, after)).toEqual(after);
  const view = turnBy(zoomAt(before, SIZE, 300, 200, 4, LIMITS), LEAF, 1, 0.2), carried = carry(view, before, after);
  expect([carried.turn, carried.tilt]).toEqual([view.turn, view.tilt]);
  expect(carried.scale / after.scale).toBeCloseTo(view.scale / before.scale, 9);
  const small: Size = { width: 700, height: 500 }, [x, y] = seen(view, LEAF), [u, v] = seen(carried, LEAF, small), by = after.scale / before.scale;
  expect(u - small.width / 2).toBeCloseTo((x - SIZE.width / 2) * by, 6);
  expect(v - small.height / 2).toBeCloseTo((y - SIZE.height / 2) * by, 6);
});

test("a_map_without_room_never_makes_a_broken_view", () => {
  const none = { ...START, scale: 0 };
  expect(carry(CLOSE, START, none)).toEqual(CLOSE);
  expect(carry(none, none, START).scale).toBe(START.scale);
  expect(zoomAt(START, SIZE, 590, 380, 0, { least: 0, most: 12 })).toEqual(START);
  const views = [turnBy(none, LEAF, 1, 1), zoomAt(none, SIZE, 10, 10, 2, LIMITS), between(none, START, 0.5, LEAF), between(START, none, 0.5, LEAF)];
  for (const view of views) for (const value of Object.values(view)) expect(Number.isFinite(value)).toBe(true);
});
