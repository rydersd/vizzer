/** Keeping and changing how the forest is seen. Story: product-spec/stories/forest-turn.md */
import { expect, test } from "vitest";

import { fitCamera, fitGrove, project, START, type Camera } from "../src/views/constellation/forest/camera";
import { drawForest } from "../src/views/constellation/forest/draw";
import { finish, type Point3 } from "../src/views/constellation/forest/numbers";
import { leafPlace, plant } from "../src/views/constellation/forest/plant";
import { forestTheme } from "../src/views/constellation/forest/theme";
import { createView, type Frame } from "../src/views/constellation/land-view";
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
const opened = (frame = WIDE) => { const view = createView(fitCamera, START); view.show(planted, false); view.at(frame, 0); return view; };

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

test("another_land_or_other_trees_are_shown_whole_and_other_lines_change_nothing", () => {
  const view = opened();
  view.turn(CENTRE, 1, 0.3);
  const before = view.at(WIDE, 0)!, angle = { turn: START.turn + 1, tilt: START.tilt + 0.3 };
  view.show(finish(plant(forest, { land: "a", trees: "a" }, 0)), true);
  expect(view.at(WIDE, 0)).toEqual(before);
  for (const seeds of [{ land: "a", trees: "b" }, { land: "b", trees: "b" }]) {
    const next = finish(plant(forest, seeds));
    view.show(next, false);
    const now = view.at(WIDE, 0)!;
    for (const [part, value] of Object.entries(fitCamera(next, WIDE, angle))) expect(now[part as keyof Camera], part).toBeCloseTo(value, 9);
  }
});

test("another_window_size_while_a_story_is_open_still_fits_the_land_when_it_closes", () => {
  const view = opened(), small: Frame = { ...WIDE, width: 800, height: 600, window: { width: 1100, height: 800 } };
  for (const frame of [BESIDE, { ...small, width: 400 }, small]) view.at(frame, 0);
  const now = view.at(small, 0)!, fitted = fitCamera(planted, small);
  expect(now.scale).toBeCloseTo(fitted.scale, 9);
  expect(gap(onPage(now, small, CENTRE), onPage(fitted, small, CENTRE))).toBeLessThan(1e-6);
});

test("a_map_too_small_to_draw_on_keeps_its_view", () => {
  const view = opened(), before = view.at(WIDE, 0);
  for (const frame of [{ ...WIDE, width: 50, height: 40 }, { ...WIDE, width: 52, height: 40 }]) expect(view.at(frame, 0)).toBeNull();
  expect(view.at(WIDE, 0)).toEqual(before);
  const late = createView(fitCamera, START);
  late.show(planted, false);
  expect(late.at({ ...WIDE, width: 50, height: 40 }, 0)).toBeNull();
  expect(late.at(WIDE, 0)).toEqual(before);
});

test("another_story_during_a_flight_stops_it_where_it_is", () => {
  const view = opened();
  view.look({ turn: 2, tilt: ABOVE }, LEAF, CENTRE, 0, false);
  const on = view.at(WIDE, 200)!;
  view.stop();
  expect(view.at(WIDE, 400)).toEqual(on);
  expect(view.flying()).toBe(false);
});

test("another_window_size_during_a_flight_still_keeps_the_leaf_in_place", () => {
  const view = opened(), small: Frame = { ...WIDE, width: 500, height: 600, window: { width: 800, height: 800 } };
  view.look({ turn: 2, tilt: ABOVE }, LEAF, CENTRE, 0, false);
  view.at(WIDE, 100);
  const first = onPage(view.at(small, 100)!, small, LEAF);
  for (const now of [200, 350, 520]) expect(gap(onPage(view.at(small, now)!, small, LEAF), first)).toBeLessThan(0.01);
  expect(view.at(small, 530)).toMatchObject({ turn: 2, tilt: ABOVE });
});

test("the_painted_leaf_of_the_story_is_the_one_that_stays", () => {
  // Only this story is finished, so only its leaf is tinted.
  const own = sampleForest([30, 12, 5]), target = own.groves[1]!.trees[0]!.leaves[3]!;
  let index = 0;
  for (const grove of own.groves) for (const tree of grove.trees) for (const leaf of tree.leaves) { leaf.index = index++; leaf.state = leaf === target ? "done" : "open"; }
  const land = finish(plant(own, { land: "a", trees: "a" })), view = createView(fitCamera, START), place = leafPlace(land, target.index)!;
  Object.assign(globalThis, { Path2D: class {} });
  const middle = (camera: Camera): [number, number] => {
    const now: Record<string, unknown> = {}, tinted: [number, number][] = [];
    let at: number[] = [];
    const context = new Proxy({}, {
      get: (_, name: string) => (name in now ? now[name] : (...args: unknown[]) => {
        if (name === "setTransform") at = args as number[];
        if (name === "fill" && args.length && (now.globalAlpha as number) < 1) tinted.push([at[4]!, at[5]!]);
      }),
      set: (_, name: string, value) => { now[name] = value; return true; },
    }) as CanvasRenderingContext2D;
    drawForest(context, land, camera, WIDE, 1, { theme: forestTheme(() => ""), labelFont: "x" });
    expect(tinted).toHaveLength(1);
    // The stalk starts a little under the middle of the blade, along the leaf.
    const leaf = land.trees.flatMap(({ grown }) => grown.leaves).find((one) => one.leaf === target)!, { x, y } = project(camera, WIDE);
    const [dx, dy, dz] = [0, 1, 2].map((axis) => leaf.at[axis]! - leaf.base[axis]!) as Point3;
    return [tinted[0]![0] + x(dx, dy) - x(0, 0), tinted[0]![1] + y(dx, dy, dz) - y(0, 0, 0)];
  };
  view.show(land, false);
  const before = middle(view.at(WIDE, 0)!);
  for (const [turn, tilt] of [[0.7, 0], [0, 0.6], [2.5, -0.9]] as const) {
    view.turn(place, turn, tilt);
    expect(gap(middle(view.at(WIDE, 0)!), before)).toBeLessThan(0.01);
  }
});

// Story: product-spec/stories/forest-zoom.md
test("zooming_keeps_what_is_under_the_pointer_also_beside_an_open_story", () => {
  for (const frame of [WIDE, BESIDE]) {
    const view = opened();
    view.turn(CENTRE, 0.4, 0.1);
    const before = view.at(frame, 0)!, [x, y] = onPage(before, frame, LEAF);
    view.zoom(x - frame.left, y - frame.top, 2);
    const now = view.at(frame, 0)!;
    expect(now.scale).toBeCloseTo(before.scale * 2, 9);
    expect(gap(onPage(now, frame, LEAF), [x, y])).toBeLessThan(1e-6);
  }
});

test("zooming_ends_at_the_whole_land_and_at_a_single_tree", () => {
  const view = opened(), whole = view.at(WIDE, 0)!.scale;
  view.zoom(300, 200, 1000);
  expect(view.at(WIDE, 0)!.scale).toBe(9);
  view.zoom(300, 200, 0.0001);
  expect(view.at(WIDE, 0)!.scale).toBeCloseTo(whole, 9);
});

test("turning_when_zoomed_in_keeps_the_leaf_its_place_and_its_size", () => {
  const view = opened();
  view.zoom(300, 200, 4);
  const before = view.at(WIDE, 0)!;
  for (const go of [() => view.turn(LEAF, 1.3, 0.3), () => view.look({ turn: 0.2, tilt: 0.16 }, LEAF, CENTRE, 0, true)]) {
    const { turn } = view.angle();
    go();
    const now = view.at(WIDE, 0)!;
    expect(Math.abs(now.turn - turn)).toBeGreaterThan(0.1);
    expect(now.scale).toBeCloseTo(before.scale, 9);
    expect(gap(onPage(now, WIDE, LEAF), onPage(before, WIDE, LEAF))).toBeLessThan(0.01);
  }
});

test("the_whole_land_comes_back_from_any_view", () => {
  const view = opened(), start = view.at(WIDE, 0)!;
  view.zoom(100, 50, 4);
  view.turn(LEAF, 2, 0.4);
  view.at(BESIDE, 0);
  view.at(WIDE, 0);
  view.look(START, null, CENTRE, 0, true);
  for (const [part, value] of Object.entries(start)) expect(view.at(WIDE, 0)![part as keyof Camera], part).toBeCloseTo(value, 9);
});

test("a_story_or_another_window_size_keeps_the_zoom", () => {
  const view = opened(), whole = view.at(WIDE, 0)!.scale, small: Frame = { ...WIDE, width: 800, height: 600, window: { width: 1100, height: 800 } };
  view.zoom(300, 200, 3);
  expect(view.at(BESIDE, 0)!.scale).toBeCloseTo(whole * 3, 9);
  view.at(WIDE, 0);
  expect(view.at(small, 0)!.scale).toBeCloseTo(fitCamera(planted, small).scale * 3, 9);
});

// Story: product-spec/stories/forest-enter-a-grove.md
test("a_grove_fills_the_map_and_lies_wholly_in_it", () => {
  for (const [index, grove] of planted.groves.entries()) for (const tilt of [0.2, 0.56, ABOVE]) for (const turn of [-0.5, 2]) {
    const camera = fitGrove(planted, index, WIDE, { turn, tilt }), view = project(camera, WIDE);
    const points = planted.trees.filter((tree) => tree.grove === index).map(({ x, y, z, grown }) => [view.x(x, y), view.y(x, y, z + grown.height)]);
    points.push([view.x(grove.x, grove.y), view.y(grove.x, grove.y, grove.z)]);
    for (const [x, y] of points) expect(x! > 0 && x! < WIDE.width && y! > 0 && y! < WIDE.height).toBe(true);
    expect(camera.scale).toBeGreaterThan(fitCamera(planted, WIDE, { turn, tilt }).scale);
  }
  // A phone held sideways, and next to nothing.
  for (const size of [{ width: 844, height: 171 }, { width: 100, height: 80 }]) expect(fitGrove(planted, 2, size, START).scale).toBeGreaterThan(fitCamera(planted, size).scale);
});

test("another_window_size_during_the_flight_into_a_grove_ends_at_the_whole_grove", () => {
  const view = opened(), grove = planted.groves[2]!, small: Frame = { ...WIDE, width: 420, height: 620, window: { width: 720, height: 820 } };
  const fit = (size: { width: number; height: number }, angle: { turn: number; tilt: number }) => fitGrove(planted, 2, size, angle);
  view.look(START, null, [grove.x, grove.y, grove.z], 0, false, fit);
  view.at(WIDE, 200);
  view.at(small, 300);
  const there = view.at(small, 2000)!, wanted = fit(small, START);
  for (const part of ["scale", "turn", "tilt", "shiftX", "shiftY"] as const) expect(there[part], part).toBeCloseTo(wanted[part], 6);
});

test("a_grove_still_fits_when_the_screen_is_turned_sideways", () => {
  const upright: Frame = { left: 0, top: 170, width: 390, height: 330, window: { width: 390, height: 844 } };
  const sideways: Frame = { left: 0, top: 130, width: 844, height: 171, window: { width: 844, height: 390 } };
  const view = opened(upright), grove = planted.groves[2]!;
  view.look(START, null, [grove.x, grove.y, grove.z], 0, true, (size, angle) => fitGrove(planted, 2, size, angle));
  const there = view.at(sideways, 0)!, wanted = fitGrove(planted, 2, sideways, START);
  for (const part of ["scale", "shiftX", "shiftY"] as const) expect(there[part], part).toBeCloseTo(wanted[part], 6);
  // Out again, the land is what has to fit.
  view.look(START, null, CENTRE, 0, true);
  expect(view.at(upright, 0)!.scale).toBeCloseTo(fitCamera(planted, upright).scale, 9);
});
