/** Keeping and changing how the forest is seen. Story: product-spec/stories/forest-turn.md */
import { expect, test } from "vitest";

import { project, START, type Camera } from "../src/views/constellation/forest/camera";
import { finish, type Point3 } from "../src/views/constellation/forest/numbers";
import { leafPlace, plant } from "../src/views/constellation/forest/plant";
import { createView, type Frame } from "../src/views/constellation/forest/view";
import { ABOVE } from "../src/views/constellation/land-movement";
import { sampleForest } from "./forest-sample";

const forest = sampleForest([30, 12, 5]), planted = finish(plant(forest, { land: "a", trees: "a" }));
const WIDE: Frame = { left: 250, top: 100, width: 1100, height: 700, window: { width: 1400, height: 900 } };
/** The room left beside an open story. */
const BESIDE: Frame = { ...WIDE, width: 600 };
const CENTRE: Point3 = [0, 0, 0];
const story = forest.groves[1]!.trees[0]!.leaves[3]!.index, LEAF = leafPlace(planted, story)!;

/** Where a place is on the page. */
const onPage = (camera: Camera, frame: Frame, [x, y, z]: Point3) => { const view = project(camera, frame); return [frame.left + view.x(x, y), frame.top + view.y(x, y, z)] as const; };
const gap = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const opened = (frame = WIDE) => { const view = createView(); view.show(planted); view.at(frame, 0); return view; };

test("the_place_of_a_story_is_its_leaf_and_not_the_foot_of_its_tree", () => {
  const tree = planted.trees.find(({ grown }) => grown.leaves.some(({ leaf }) => leaf.index === story))!;
  const { at } = tree.grown.leaves.find(({ leaf }) => leaf.index === story)!;
  expect(LEAF).toEqual([tree.x + at[0], tree.y + at[1], tree.z + at[2]]);
  expect(leafPlace(planted, -1)).toBeNull();
});

test("opening_and_closing_a_story_moves_nothing", () => {
  const view = opened(), before = view.at(WIDE, 0)!;
  for (const frame of [BESIDE, WIDE, { ...BESIDE, top: 130, height: 640 }]) {
    const now = view.at(frame, 0)!;
    expect(now.scale).toBe(before.scale);
    for (const place of [LEAF, CENTRE]) expect(gap(onPage(now, frame, place), onPage(before, WIDE, place))).toBeLessThan(1e-6);
  }
});

test("another_window_size_keeps_the_angle_and_fits_what_fitted", () => {
  const view = opened(), small: Frame = { ...WIDE, width: 500, height: 400, window: { width: 800, height: 600 } };
  view.look({ turn: 2, tilt: ABOVE }, null, CENTRE, 0, true);
  const now = view.at(small, 0)!, fresh = opened(small);
  fresh.look({ turn: 2, tilt: ABOVE }, null, CENTRE, 0, true);
  const { shiftX, shiftY, ...rest } = fresh.at(small, 0)!;
  expect(now).toMatchObject({ turn: 2, tilt: ABOVE });
  expect(now.scale).toBeCloseTo(rest.scale, 9);
  expect([now.shiftX, now.shiftY]).toEqual([expect.closeTo(shiftX, 9), expect.closeTo(shiftY, 9)]);
});

test("a_map_without_room_keeps_its_view", () => {
  const view = opened();
  view.turn(CENTRE, 1, 0.2);
  const before = view.at(WIDE, 0);
  view.at({ ...WIDE, width: 0, height: 0 }, 0);
  expect(view.at(WIDE, 0)).toEqual(before);
});

test("a_flight_keeps_the_leaf_in_place_and_ends_at_the_angle", () => {
  const view = opened(), before = onPage(view.at(WIDE, 0)!, WIDE, LEAF);
  view.look({ turn: 0, tilt: ABOVE }, LEAF, CENTRE, 1000, false);
  const turns = [1100, 1250, 1400, 1519].map((now) => {
    const camera = view.at(WIDE, now)!;
    expect(gap(onPage(camera, WIDE, LEAF), before)).toBeLessThan(0.01);
    return camera.turn;
  });
  expect(new Set(turns).size).toBe(4);
  expect(view.flying()).toBe(true);
  expect(view.at(WIDE, 1520)).toMatchObject({ turn: 0, tilt: ABOVE });
  expect(view.flying()).toBe(false);
});

test("opening_a_story_during_a_flight_keeps_its_target_in_place", () => {
  const view = opened(), other = opened();
  for (const one of [view, other]) one.look({ turn: 0, tilt: ABOVE }, null, CENTRE, 0, false);
  view.at(BESIDE, 200);
  expect(gap(onPage(view.at(BESIDE, 600)!, BESIDE, LEAF), onPage(other.at(WIDE, 600)!, WIDE, LEAF))).toBeLessThan(1e-6);
});

test("turning_stops_a_flight", () => {
  const view = opened();
  view.look({ turn: 2, tilt: ABOVE }, null, CENTRE, 0, false);
  const { turn } = view.at(WIDE, 100)!;
  view.turn(CENTRE, 0.1, 0);
  expect(view.at(WIDE, 400)!.turn).toBeCloseTo(turn + 0.1, 9);
});

test("another_land_is_shown_whole_from_the_same_angle_and_other_lines_change_nothing", () => {
  const view = opened();
  view.turn(CENTRE, 1, 0.3);
  const before = view.at(WIDE, 0)!;
  view.show(finish(plant(forest, { land: "a", trees: "a" }, 0)));
  expect(view.at(WIDE, 0)).toEqual(before);
  view.show(finish(plant(forest, { land: "b", trees: "a" })));
  const now = view.at(WIDE, 0)!;
  expect(now).toMatchObject({ turn: START.turn + 1, tilt: START.tilt + 0.3 });
  expect(now).not.toEqual(before);
});
