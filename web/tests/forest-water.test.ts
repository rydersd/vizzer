import { expect, test } from "vitest";
import { fitCamera, project, type Camera } from "../src/views/constellation/forest/camera";
import { finish, lerp } from "../src/views/constellation/forest/numbers";
import { plant } from "../src/views/constellation/forest/plant";
import { current, dotsOf, flow, waterOf } from "../src/views/constellation/forest/water";
import { sampleForest } from "./forest-sample";

const SIZE = { width: 1200, height: 700 };
const planted = (seed: string, large = false) => {
  const forest = finish(plant(sampleForest(large ? Array(25).fill(60) : [30, 12, 5, 20]), { land: seed, trees: seed }));
  expect(forest.land.rivers.length).toBeGreaterThan(0);
  return forest;
};

test("dots_stay_in_the_water_apart_and_out_of_rows", () => {
  for (const seed of ["a", "b", "c"]) {
    const forest = planted(seed), water = waterOf(forest.land), camera = fitCamera(forest, SIZE);
    flow(water, camera, SIZE, 0);
    for (let i = 0; i < 30; i += 1) flow(water, camera, SIZE, 1 / 30);
    const dots = dotsOf(water);
    const view = project(camera, SIZE), { land } = forest;
    expect(dots.length).toBeGreaterThan(10);
    let close = 0;
    for (const dot of dots) {
      expect(Math.abs(dot.across)).toBeLessThanOrEqual(1);
      expect(dot.along).toBeGreaterThanOrEqual(0);
      const river = water.rivers[dot.river]!;
      expect(dot.along).toBeLessThanOrEqual(river.length);
      const next = Math.max(1, river.points.findIndex((point) => point.along >= dot.along));
      const points = land.rivers[dot.river]!.points;
      const bank = (point: typeof points[number], side: number) => {
        const x = Math.max(-land.width / 2, Math.min(land.width / 2, point.x + point.nx * point.width * side / 2));
        const y = Math.max(-land.depth / 2, Math.min(land.depth / 2, point.y + point.ny * point.width * side / 2));
        return [view.x(x, y), view.y(x, y, point.z)] as const;
      };
      const polygon = [bank(points[next - 1]!, -1), bank(points[next - 1]!, 1), bank(points[next]!, 1), bank(points[next]!, -1)];
      let inside = false, edge = Infinity;
      for (let i = 0; i < polygon.length; i += 1) {
        const [x, y] = polygon[i]!, [nextX, nextY] = polygon[(i + 1) % polygon.length]!;
        if ((y > dot.y) !== (nextY > dot.y) && dot.x < (nextX - x) * (dot.y - y) / (nextY - y) + x) inside = !inside;
        const dx = nextX - x, dy = nextY - y, share = Math.max(0, Math.min(1, ((dot.x - x) * dx + (dot.y - y) * dy) / (dx * dx + dy * dy || 1)));
        edge = Math.min(edge, Math.hypot(dot.x - x - dx * share, dot.y - y - dy * share));
      }
      expect(inside || edge < 0.1, "the projected banks contain the dot").toBe(true);
      const near = dots.some((other) => other !== dot && Math.hypot(dot.x - other.x, dot.y - other.y) < water.gap * 0.35);
      if (near) close += 1;
    }
    expect(close / dots.length).toBeLessThan(0.2);
    expect(new Set(dots.map(({ across }) => Math.round(across * 100))).size).toBeGreaterThan(8);
    for (const axis of ["x", "y"] as const) expect(new Set(dots.map((dot) => Math.floor((dot[axis] % water.gap) / water.gap * 10))).size).toBeGreaterThan(7);
  }
}, 30_000);

function covered(forest: ReturnType<typeof planted>, camera: Camera, water: ReturnType<typeof waterOf>, size = SIZE) {
  const view = project(camera, size), dots = dotsOf(water), { land } = forest;
  expect(dots.length).toBeGreaterThan(0);
  let furthest = 0;
  const bank = (point: typeof land.rivers[number]["points"][number], across: number) => {
    const x = Math.max(-land.width / 2, Math.min(land.width / 2, point.x + point.nx * point.width * across));
    const y = Math.max(-land.depth / 2, Math.min(land.depth / 2, point.y + point.ny * point.width * across));
    return { x: view.x(x, y), y: view.y(x, y, point.z) };
  };
  for (const { points } of land.rivers) for (let i = 1; i < points.length; i += 1) {
    const left = bank(points[i - 1]!, -0.5), right = bank(points[i - 1]!, 0.5);
    const nextLeft = bank(points[i]!, -0.5), nextRight = bank(points[i]!, 0.5);
    const steps = Math.max(1, Math.ceil(Math.max(Math.hypot(nextLeft.x - left.x, nextLeft.y - left.y), Math.hypot(nextRight.x - right.x, nextRight.y - right.y)) / (water.gap * 0.5)));
    for (let along = 0; along <= steps; along += 1) {
      const fraction = along / steps;
      const lx = lerp(left.x, nextLeft.x, fraction), ly = lerp(left.y, nextLeft.y, fraction);
      const rx = lerp(right.x, nextRight.x, fraction), ry = lerp(right.y, nextRight.y, fraction);
      const acrossSteps = Math.max(1, Math.ceil(Math.hypot(rx - lx, ry - ly) / (water.gap * 0.5)));
      for (let across = 0; across <= acrossSteps; across += 1) {
        const px = lerp(lx, rx, across / acrossSteps), py = lerp(ly, ry, across / acrossSteps);
        // At the edge of the sheet a corner of water can be too small for a dot.
        if (px < water.gap || px > size.width - water.gap || py < water.gap || py > size.height - water.gap) continue;
        let closest = Infinity;
        for (const dot of dots) closest = Math.min(closest, (px - dot.x) ** 2 + (py - dot.y) ** 2);
        furthest = Math.max(furthest, Math.sqrt(closest));
      }
    }
  }
  expect(furthest).toBeLessThanOrEqual(water.gap * 2.5);
}

test("no_stretch_of_water_is_empty_after_a_minute_or_a_turn", () => {
  for (const seed of ["a", "b"]) {
    const forest = planted(seed, seed === "b"), water = waterOf(forest.land), camera = fitCamera(forest, SIZE);
    flow(water, camera, SIZE, 0);
    for (let i = 0; i < 600; i += 1) flow(water, camera, SIZE, 0.1);
    covered(forest, camera, water);
    const points = forest.land.rivers[0]!.points, middle = points[points.length >> 1]!;
    for (const scale of [camera.scale, camera.scale * 3, camera.scale * 7]) {
      const turned = { ...camera, turn: camera.turn + 1.9, tilt: 1.1, scale,
        x: middle.x, y: middle.y, z: middle.z, shiftX: 0, shiftY: 0 };
      flow(water, turned, SIZE, 0);
      covered(forest, turned, water);
    }
  }
}, 60_000);

test("current_is_fastest_in_mid_river_and_in_the_narrows", () => {
  const forest = planted("a"), water = waterOf(forest.land);
  flow(water, fitCamera(forest, SIZE), SIZE, 0);
  expect(dotsOf(water).length).toBeGreaterThan(0);
  const river = water.rivers[0]!;
  const width = river.mean;
  const middle = current(river, 0, 0, 0, width).along;
  expect(middle).toBeGreaterThan(current(river, 0, width * 0.45, 0, width).along);
  expect(current(river, 0, 0, 0, width / 2).along).toBeGreaterThan(middle);
});

test("zooming_out_leaves_no_water_empty", () => {
  const size = { width: 1400, height: 820 }, forest = planted("c"), water = waterOf(forest.land), whole = fitCamera(forest, size);
  const { points } = forest.land.rivers[0]!, { x, y, z } = points[points.length >> 1]!;
  let most = 0;
  for (let zoom = 8; zoom > 1; zoom /= 1.05) {
    const camera = { ...whole, x, y, z, shiftX: 0, shiftY: 0, scale: whole.scale * zoom };
    flow(water, camera, size, 0);
    most = Math.max(most, water.rivers.reduce((sum, { dots }) => sum + dots.length, 0));
    covered(forest, camera, water, size);
    expect(water.gap, "the dots do not simply stand further apart").toBeLessThan(15);
  }
  expect(most, "near the limit on the way").toBeGreaterThan(1300);
  expect(most).toBeLessThanOrEqual(1500);
}, 60_000);

test("dots_are_still_spread_after_twenty_minutes", () => {
  const forest = planted("a"), water = waterOf(forest.land), camera = fitCamera(forest, SIZE);
  const now = () => {
    const dots = dotsOf(water), crowded = dots.filter((dot) => dots.some((other) => other !== dot && other.river === dot.river && Math.hypot(dot.x - other.x, dot.y - other.y) < water.gap * 0.45));
    return { count: dots.length, crowded: crowded.length / dots.length };
  };
  flow(water, camera, SIZE, 0);
  const start = now();
  for (let i = 0; i < 20 * 60 * 15; i += 1) flow(water, camera, SIZE, 1 / 15);
  const end = now();
  expect(end.count).toBeGreaterThan(start.count * 0.7);
  expect(end.count).toBeLessThan(start.count * 1.5);
  expect(end.crowded, "share of dots nearly on top of each other").toBeLessThan(0.15);
  covered(forest, camera, water);
}, 60_000);

test("some_dots_turn_back_in_eddies", () => {
  const forest = planted("b"), water = waterOf(forest.land);
  flow(water, fitCamera(forest, SIZE), SIZE, 0);
  expect(dotsOf(water).length).toBeGreaterThan(0);
  const { rivers } = water;
  expect(rivers.some((river) => river.eddies.some((eddy) =>
    current(river, eddy.along, eddy.across + Math.sign(eddy.force) * eddy.width, 0, eddy.riverWidth).along < 0,
  ))).toBe(true);
});

test("the_number_of_dots_has_a_limit_at_every_zoom", () => {
  for (const seed of ["b", "c", "d", "e", "f"]) {
    const forest = planted(seed, true), water = waterOf(forest.land), camera = fitCamera(forest, SIZE);
    const point = forest.land.rivers[0]!.points[Math.floor(forest.land.rivers[0]!.points.length / 2)]!;
    for (const scale of [camera.scale, 1, 5, 20, 80]) {
      flow(water, { ...camera, x: point.x, y: point.y, z: point.z, shiftX: 0, shiftY: 0, scale }, SIZE, 0);
      expect(dotsOf(water).length).toBeGreaterThan(0);
      expect(water.rivers.reduce((sum, river) => sum + river.dots.length, 0)).toBeLessThanOrEqual(1500);
      expect(water.gap).toBeGreaterThanOrEqual(12);
    }
  }
}, 60_000);

test("dots_go_with_the_river_when_the_land_turns", () => {
  const size = { width: 1400, height: 820 };
  for (const zoom of [1, 4]) for (const still of [false, true]) {
    const forest = planted("b", true), water = waterOf(forest.land), camera = fitCamera(forest, size);
    camera.scale *= zoom;
    flow(water, camera, size, 0, still);
    const churn: number[] = [];
    for (let i = 0; i < 90; i += 1) {
      const before = new Set(dotsOf(water));
      expect(before.size).toBeGreaterThan(0);
      camera.turn += 0.01;
      flow(water, camera, size, 0, still);
      const after = dotsOf(water);
      expect(after.length).toBeGreaterThan(0);
      churn.push(after.filter((dot) => !before.has(dot)).length / after.length);
    }
    churn.sort((a, b) => a - b);
    expect(churn[churn.length >> 1]).toBeLessThan(zoom === 1 ? 0.03 : 0.06);
    if (still) {
      const before = dotsOf(water).map(({ x, y, radius }) => ({ x, y, radius }));
      flow(water, camera, size, 1 / 30, still);
      expect(dotsOf(water).map(({ x, y, radius }) => ({ x, y, radius }))).toEqual(before);
    }
  }
}, 60_000);
