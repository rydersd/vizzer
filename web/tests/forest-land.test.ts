/** The land the forest stands on. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { KIND_ORDER } from "../src/views/constellation/forest/kinds";
import { addDryLine, heightAt, isWet, makeLand, type Post, type Site } from "../src/views/constellation/forest/land";
import { finish, type Point3 } from "../src/views/constellation/forest/numbers";
import { growTree } from "../src/views/constellation/forest/tree";
import { sampleTree } from "./forest-sample";

test("the_seven_kinds_branch_differently", () => {
  const habits = [...new Set(KIND_ORDER)].map((kind) => {
    const { limbs, top, height } = growTree(sampleTree(), kind, "a");
    const rise = limbs.reduce((sum, { path }) => sum + path.at(-1)![2] - path[0]![2], 0) / limbs.length;
    return `${limbs.length} ${(rise / height).toFixed(2)} ${(top / height).toFixed(2)}`;
  });
  expect(new Set(habits).size).toBe(7);
});

const SITES: Site[] = Array.from({ length: 8 }, (_, i) => ({ x: (i % 4) * 300 - 450, y: i < 4 ? -170 : 170, radius: 120, wet: i === 1 || i === 6 }));
const POSTS: Post[] = SITES.flatMap(({ x, y }, i) => Array.from({ length: 4 }, (_, k) => ({ x: x + Math.cos(k * 1.7 + i) * 60, y: y + Math.sin(k * 1.7 + i) * 60, clear: 14 })));
const land = (seed: string, sites = SITES, posts = POSTS) => finish(makeLand(1240, 800, seed, sites, posts));
const between = (a: Point3, b: Point3, t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;

test("no_tree_stands_in_water_and_rivers_run_downhill", () => {
  for (const seed of ["a", "b", "c", "d"]) {
    const made = land(seed);
    expect(made.rivers.length, seed).toBeGreaterThan(0);
    for (const post of POSTS) expect(isWet(made, post.x, post.y), seed).toBe(false);
    for (const { points, joins } of made.rivers) {
      points.forEach((point, i) => { if (i) expect(point.z, `${seed} ${i}`).toBeLessThanOrEqual(points[i - 1]!.z + 1e-9); });
      if (!joins) continue;
      const end = points.at(-1)!, meets = made.rivers[joins.river]!.points[joins.point]!;
      expect(Math.hypot(end.x - meets.x, end.y - meets.y), seed).toBeLessThan(0.01);
    }
  }
});

test("contours_and_grove_edges_stop_at_the_banks", () => {
  const made = land("a"), river = made.rivers[0]!.points[Math.floor(made.rivers[0]!.points.length / 2)]!;
  const before = made.byRow.flat().length;
  const reach = made.riverWidth * 2, side = (k: number): Point3 => [river.x + river.nx * k, river.y + river.ny * k, river.z];
  for (let k = -reach; k < reach; k += 3) addDryLine(made, side(k), side(k + 3), 5);
  expect(made.byRow.flat().length).toBeGreaterThan(before);
  expect(made.byRow.flat().length).toBe(made.byColumn.flat().length);
  for (const [x1, y1, z1, x2, y2, z2] of made.byRow.flat()) {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(isWet(made, ...between([x1, y1, z1], [x2, y2, z2], t), 0.45)).toBe(false);
  }
});

test("the_same_seed_gives_the_same_land", () => {
  expect(land("a")).toEqual(land("a"));
  expect(land("b").heights).not.toEqual(land("a").heights);
});

test("land_for_one_grove_works", () => {
  const made = land("a", [{ x: 0, y: 0, radius: 60, wet: false }], []);
  expect(made.heights.every(Number.isFinite)).toBe(true);
  expect(Number.isFinite(heightAt(made, 1e6, -1e6))).toBe(true);
});
