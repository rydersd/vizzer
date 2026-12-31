/** Fitting and painting the forest. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { fitCamera, project, type Size } from "../src/views/constellation/forest/camera";
import { drawForest, FINISHED_SHARE } from "../src/views/constellation/forest/draw";
import type { LeafState } from "../src/views/constellation/forest/model";
import { finish } from "../src/views/constellation/forest/numbers";
import { plant } from "../src/views/constellation/forest/plant";
import { sampleForest } from "./forest-sample";

// The drawing makes its paths from text; here a path only remembers it.
class TextPath { constructor(readonly text: string) {} }
Object.assign(globalThis, { Path2D: TextPath });

const paint = { paper: "#f7f4ec", ink: "#1b1b1b", labelFont: "sans-serif" };
const SIZE: Size = { width: 1200, height: 700 };

function painted(sizes: number[], state?: LeafState, size = SIZE) {
  const forest = sampleForest(sizes);
  if (state) for (const grove of forest.groves) for (const tree of grove.trees) for (const leaf of tree.leaves) leaf.state = state;
  const planted = finish(plant(forest, { land: "a", trees: "a" })), calls: unknown[][] = [];
  const now: Record<string, unknown> = {};
  const context = new Proxy({}, {
    get: (_, name: string) => (name in now ? now[name] : (...args: unknown[]) => { calls.push([name, ...args, name.startsWith("fill") ? now.globalAlpha : null]); }),
    set: (_, name: string, value) => { now[name] = value; calls.push(["=", name, value]); return true; },
  }) as CanvasRenderingContext2D;
  const discs = drawForest(context, planted, fitCamera(planted, size), size, 2, paint);
  return { planted, calls, discs };
}

test("the_whole_land_fits_the_window", () => {
  const { planted } = painted([30, 12, 5]);
  for (const size of [SIZE, { width: 420, height: 700 }, { width: 700, height: 300 }]) {
    const { x, y } = project(fitCamera(planted, size), size), { width, depth } = planted.land;
    const inside = (px: number, py: number) => {
      expect(px).toBeGreaterThanOrEqual(27.9); expect(px).toBeLessThanOrEqual(size.width - 27.9);
      expect(py).toBeGreaterThanOrEqual(21.9); expect(py).toBeLessThanOrEqual(size.height - 21.9);
    };
    for (const u of [-width / 2, width / 2]) for (const v of [-depth / 2, depth / 2]) inside(x(u, v), y(u, v, 0));
    for (const tree of planted.trees) inside(x(tree.x, tree.y), y(tree.x, tree.y, tree.z + tree.grown.height));
  }
});

test("every_grove_has_one_numbered_disc_inside_the_window", () => {
  const { calls, discs } = painted([30, 12, 5, 20, 8, 3, 14]);
  expect(calls.filter(([name]) => name === "fillText").map(([, text]) => text).sort()).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
  discs.forEach((a, i) => {
    expect(a.x).toBeGreaterThan(a.radius); expect(a.x).toBeLessThan(SIZE.width - a.radius);
    expect(a.y).toBeGreaterThan(a.radius); expect(a.y).toBeLessThan(SIZE.height - a.radius);
    for (const b of discs.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius);
  });
});

test("finished_open_and_waiting_leaves_are_drawn_differently", () => {
  const count = (state: LeafState) => {
    const { calls } = painted([9], state);
    return {
      paths: calls.filter(([name, path]) => name === "fill" && path instanceof TextPath).length,
      tinted: calls.filter(([name, path, alpha]) => name === "fill" && path instanceof TextPath && alpha === FINISHED_SHARE).length,
      dotted: calls.filter(([name, dash]) => name === "setLineDash" && (dash as number[]).length > 0).length,
    };
  };
  expect(count("done")).toEqual({ paths: 18, tinted: 9, dotted: 0 });
  expect(count("open")).toEqual({ paths: 9, tinted: 0, dotted: 0 });
  const waiting = count("waiting");
  expect([waiting.paths, waiting.tinted]).toEqual([9, 0]);
  expect(waiting.dotted).toBeGreaterThan(0);
});

test("drawing_twice_gives_the_same_calls", () => {
  expect(painted([12, 5]).calls).toEqual(painted([12, 5]).calls);
});

test("an_empty_window_draws_nothing_and_does_not_fail", () => {
  expect(painted([5], undefined, { width: 0, height: 0 }).discs).toEqual([]);
});
