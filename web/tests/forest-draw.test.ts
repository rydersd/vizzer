/** Fitting and painting the forest. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { fitCamera, project, type Size } from "../src/views/constellation/forest/camera";
import { drawForest, TINT } from "../src/views/constellation/forest/draw";
import type { LeafState } from "../src/views/constellation/forest/model";
import { finish } from "../src/views/constellation/forest/numbers";
import { plant } from "../src/views/constellation/forest/plant";
import { css, fade, forestTheme } from "../src/views/constellation/forest/theme";
import { sampleForest } from "./forest-sample";

// The drawing makes its paths from text; here a path only remembers it.
class TextPath { constructor(readonly text: string) {} }
Object.assign(globalThis, { Path2D: TextPath });

const COLORS: Record<string, string> = { "--bg": "#f7f4ec", "--ink": "#1b1b1b", "--owner-override": "#b3260f", "--active": "#1f6fa8", "--ready": "#3f7d3a", "--shipped": "#a8741a" };
const PLAIN: Record<string, string> = { "--bg": "#f7f4ec", "--ink": "#1b1b1b", "--owner-override": "#b3260f" };
const themeOf = (colors: Record<string, string>) => forestTheme((name) => colors[name] ?? "");
const SIZE: Size = { width: 1200, height: 700 };

function painted(sizes: number[], state?: LeafState, size = SIZE, colors = COLORS, roughness = 0.5) {
  const forest = sampleForest(sizes);
  if (state) for (const grove of forest.groves) for (const tree of grove.trees) for (const leaf of tree.leaves) leaf.state = state;
  const planted = finish(plant(forest, { land: "a", trees: "a" }, roughness)), calls: unknown[][] = [];
  const now: Record<string, unknown> = {};
  const context = new Proxy({}, {
    get: (_, name: string) => (name in now ? now[name] : (...args: unknown[]) => { calls.push([name, ...args, name.startsWith("fill") ? now.globalAlpha : null]); }),
    set: (_, name: string, value) => { now[name] = value; calls.push(["=", name, value]); return true; },
  }) as CanvasRenderingContext2D;
  const discs = drawForest(context, planted, fitCamera(planted, size), size, 2, { theme: themeOf(colors), labelFont: "sans-serif" });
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
  // In a theme without usable colours too, so colour is never the only sign.
  const count = (state: LeafState, colors: Record<string, string>, strength: number) => {
    const { calls } = painted([9], state, SIZE, colors);
    return {
      paths: calls.filter(([name, path]) => name === "fill" && path instanceof TextPath).length,
      tinted: calls.filter(([name, path, alpha]) => name === "fill" && path instanceof TextPath && (alpha as number) > strength * 0.6 && (alpha as number) <= strength).length,
      dotted: calls.filter(([name, dash]) => name === "setLineDash" && (dash as number[]).length > 0).length,
    };
  };
  for (const [colors, strength] of [[COLORS, TINT.color], [PLAIN, TINT.ink]] as const) {
    expect(count("done", colors, strength)).toEqual({ paths: 18, tinted: 9, dotted: 0 });
    expect(count("open", colors, strength)).toEqual({ paths: 9, tinted: 0, dotted: 0 });
    const waiting = count("waiting", colors, strength);
    expect([waiting.paths, waiting.tinted]).toEqual([9, 0]);
    expect(waiting.dotted).toBeGreaterThan(0);
  }
});

test("leaves_and_banks_take_their_colors_and_nothing_takes_the_attention_color", () => {
  const { calls } = painted([30, 12, 5], "done"), theme = themeOf(COLORS);
  const used = new Set(calls.filter(([name, what]) => name === "=" && (what === "fillStyle" || what === "strokeStyle")).map(([, , color]) => color));
  for (const shade of theme.leaves.oak) expect(used).toContain(css(shade));
  const banks = Array.from({ length: 101 }, (_, i) => css(fade(theme, "water", i / 100)));
  expect(banks.some((color) => used.has(color))).toBe(true);
  expect(used).not.toContain(css(theme.attention));
});

test("roughness_changes_the_lines_and_moves_nothing", () => {
  const [clean, rough] = [0, 1].map((roughness) => painted([30, 12, 5], undefined, SIZE, COLORS, roughness).planted);
  const places = ({ land, groves, trees }: typeof clean & object) => ({
    heights: land.heights, rivers: land.rivers, groves,
    trees: trees.map(({ grown, ...at }) => ({ ...at, trunk: grown.trunk, limbs: grown.limbs, leaves: grown.leaves.map(({ art, ...leaf }) => leaf) })),
  });
  expect(places(rough!)).toEqual(places(clean!));
  expect(rough!.trees[0]!.grown.leaves[0]!.art).not.toEqual(clean!.trees[0]!.grown.leaves[0]!.art);
  expect(rough!.land.byRow).not.toEqual(clean!.land.byRow);
});

test("drawing_twice_gives_the_same_calls", () => {
  expect(painted([12, 5]).calls).toEqual(painted([12, 5]).calls);
});

test("an_empty_window_draws_nothing_and_does_not_fail", () => {
  expect(painted([5], undefined, { width: 0, height: 0 }).discs).toEqual([]);
});
