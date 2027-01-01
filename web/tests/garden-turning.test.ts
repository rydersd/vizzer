/** Turning, moving and zooming. Story: product-spec/stories/garden-turning.md */
import { expect, test } from "vitest";

import { fit, moveBy, pivot, sunShift, toBed, toScreen, turnAbout, zoomAbout } from "../src/views/constellation/garden/camera";
import type { Camera, Point } from "../src/views/constellation/garden/types";

const SIZE = { width: 900, height: 600 }, BED = { width: 1236, height: 726 };
const close = (a: Point, b: Point) => { expect(a[0]).toBeCloseTo(b[0], 6); expect(a[1]).toBeCloseTo(b[1], 6); };
const camera: Camera = { x: 500, y: 300, zoom: 2.3, turn: 0.7 };

test("a_turn_keeps_the_chosen_pebble_in_place", () => {
  const pebble: Point = [431, 377], before = toScreen(camera, SIZE, ...pebble);
  let turned = camera;
  for (let i = 0; i < 40; i += 1) turned = turnAbout(turned, SIZE, ...pebble, 0.17);
  close(toScreen(turned, SIZE, ...pebble), before);
  expect(turned.zoom).toBe(camera.zoom);
  expect(turned.turn).toBeCloseTo(camera.turn + 6.8, 9);
});

test("without_a_choice_the_garden_turns_about_its_middle", () => {
  const whole = fit(BED, SIZE), middle: Point = [BED.width / 2, BED.height / 2];
  expect(pivot(whole, SIZE, null, middle)).toEqual(middle);
  expect(pivot(whole, SIZE, [10, 20], middle)).toEqual([10, 20]);
  // Far from a middle that is out of sight, it turns about the middle of the view.
  expect(pivot({ x: 90, y: 90, zoom: 6, turn: 0 }, SIZE, null, middle)).toEqual([90, 90]);
});

test("light_keeps_its_direction_on_screen_at_every_angle", () => {
  for (let turn = 0; turn < 6.3; turn += 0.35) {
    const at = { ...camera, turn }, [dx, dy] = sunShift(at, 3, 5), a = toScreen(at, SIZE, 400, 300), b = toScreen(at, SIZE, 400 + dx, 300 + dy);
    expect((b[0] - a[0]) / at.zoom).toBeCloseTo(3, 9);
    expect((b[1] - a[1]) / at.zoom).toBeCloseTo(5, 9);
  }
});

test("screen_and_bed_agree_and_zooming_keeps_the_point_under_the_hand", () => {
  close(toBed(camera, SIZE, ...toScreen(camera, SIZE, 123, 456)), [123, 456]);
  const under = toBed(camera, SIZE, 700, 80), zoomed = zoomAbout(camera, SIZE, 700, 80, 1.4);
  close(toScreen(zoomed, SIZE, ...under), [700, 80]);
  expect(zoomAbout(camera, SIZE, 0, 0, 1000).zoom).toBe(9);
});

test("moving_stops_at_the_edge_of_the_bed", () => {
  const far = moveBy({ ...camera, turn: 0 }, BED, 1e6, -1e6);
  expect([far.x, far.y]).toEqual([0, BED.height]);
  const past = { ...camera, turn: 0, x: -40 };
  expect(moveBy(past, BED, 5, 0).x).toBe(-40);
});
