/** The land the forest stands on. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { KIND_ORDER } from "../src/views/constellation/forest/kinds";
import { addDryLine, heightAt, isWet, makeLand, waterPieces, type Post, type Site } from "../src/views/constellation/forest/land";
import { finish, type Point3 } from "../src/views/constellation/forest/numbers";
import type { Forest } from "../src/views/constellation/forest/model";
import { inPieces, plant, type Planted } from "../src/views/constellation/forest/plant";
import { growTree } from "../src/views/constellation/forest/tree";
import { sampleForest, sampleTree } from "./forest-sample";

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
  let sides = 0;
  for (const seed of ["a", "b", "c", "d"]) {
    const made = land(seed);
    expect(made.rivers.length, seed).toBeGreaterThan(0);
    for (const post of POSTS) expect(isWet(made, post.x, post.y), seed).toBe(false);
    for (const { points, joins } of made.rivers) {
      points.forEach((point, i) => { if (i) expect(point.z, `${seed} ${i}`).toBeLessThanOrEqual(points[i - 1]!.z + 1e-9); });
      if (!joins) continue;
      sides += 1;
      const end = points.at(-1)!, meets = made.rivers[joins.river]!.points[joins.point]!;
      expect(Math.hypot(end.x - meets.x, end.y - meets.y), seed).toBeLessThan(0.01);
    }
  }
  expect(sides, "side rivers that were looked at").toBeGreaterThan(0);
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

test("a_line_from_bank_to_bank_leaves_the_water_free", () => {
  const made = land("a"), river = made.rivers[0]!.points[Math.floor(made.rivers[0]!.points.length / 2)]!;
  made.byRow.forEach((row) => row.splice(0));
  const side = (k: number): Point3 => [river.x + river.nx * k, river.y + river.ny * k, river.z];
  expect([isWet(made, ...between(side(-1), side(1), 0.5)), isWet(made, side(-river.width)[0], side(-river.width)[1])]).toEqual([true, false]);
  addDryLine(made, side(-river.width), side(river.width), 5);
  const lines = made.byRow.flat();
  expect(lines).toHaveLength(2);
  for (const [x1, y1, z1, x2, y2, z2] of lines) {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(isWet(made, ...between([x1, y1, z1], [x2, y2, z2], t), 0.48)).toBe(false);
  }
});

test("a_long_line_and_a_bank_stop_at_every_river_they_cross", () => {
  const made = land("a"), nothing = { nx: 0, ny: 1, z: 0 };
  // A wide river with far apart points, crossed near its start by a narrow one.
  const crossing = Array.from({ length: 41 }, (_, k) => ({ x: 8, y: k - 20, nx: 1, ny: 0, z: 0, width: 2 }));
  const rivers = [
    { ...made.rivers[0]!, points: [{ ...nothing, x: 0, y: 0, width: 10 }, { ...nothing, x: 100, y: 0, width: 10 }] },
    { ...made.rivers[0]!, points: crossing },
  ];
  const crossed = { ...made, rivers, riverWidth: 10 };
  crossed.byRow = made.byRow.map(() => []);
  addDryLine(crossed, [-20, 15, 0], [80, 15, 0], 5);
  const pieces = crossed.byRow.flat().map(([x1, , , x2]) => [x1, x2].map(Math.round));
  expect(pieces).toEqual([[-20, 7], [9, 80]]);
  const bank = waterPieces(crossed).rowLow.flat().find((piece) => piece.banks.length && piece.corners[1][0] === 100 && !piece.side)!;
  expect(bank.banks.map(([from, to]) => [from[0], to[0]].map(Math.round))).toEqual([[0, 7], [9, 100]]);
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

const grown = (sizes: number[], seeds = { land: "a", trees: "a" }) => finish(plant(sampleForest(sizes), seeds));

test("a_status_change_moves_nothing", () => {
  const before = sampleForest([30, 12, 5]), after = structuredClone(before);
  after.groves[0]!.trees[0]!.leaves[1]!.state = "done";
  after.groves[0]!.waiting = 0;
  const places = (made: Planted) => ({
    land: made.land, groves: made.groves.map(({ grove, ...place }) => place),
    trees: made.trees.map(({ grown: { tree, leaves, ...wood }, ...place }) => ({ place, wood, leaves: leaves.map(({ leaf, art, ...spot }) => spot) })),
  });
  const seeds = { land: "a", trees: "a" };
  expect(places(finish(plant(after, seeds)))).toEqual(places(finish(plant(before, seeds))));
});

test("new_land_and_new_trees_change_only_their_own", () => {
  const first = grown([30, 12, 5]), land = grown([30, 12, 5], { land: "b", trees: "a" }), trees = grown([30, 12, 5], { land: "a", trees: "b" });
  const shapes = (made: Planted) => made.trees.map(({ grown: tree }) => tree);
  const inGrove = (made: Planted) => made.trees.map(({ grove, x, y }) => [x - made.groves[grove]!.x, y - made.groves[grove]!.y].map((v) => v.toFixed(6)));
  expect(shapes(land)).toEqual(shapes(first));
  expect(inGrove(land)).toEqual(inGrove(first));
  expect(land.land.heights).not.toEqual(first.land.heights);
  expect(shapes(trees)).not.toEqual(shapes(first));
  expect(trees.land).toEqual(first.land);
  expect(trees.trees.map(({ x, y, z }) => [x, y, z])).toEqual(first.trees.map(({ x, y, z }) => [x, y, z]));
});

test("groves_do_not_overlap", () => {
  for (const sizes of [[400], Array.from({ length: 40 }, (_, i) => 1 + ((i * 17) % 60))]) {
    const { groves, trees, land: ground } = grown(sizes);
    groves.forEach((a, i) => {
      expect(Math.abs(a.x) + a.radius).toBeLessThanOrEqual(ground.width / 2);
      expect(Math.abs(a.y) + a.radius).toBeLessThanOrEqual(ground.depth / 2);
      for (const b of groves.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius);
    });
    for (const tree of trees) {
      const grove = groves[tree.grove]!;
      expect(Math.hypot(tree.x - grove.x, tree.y - grove.y)).toBeLessThan(grove.radius);
      expect(isWet(ground, tree.x, tree.y)).toBe(false);
    }
  }
}, 20_000);

test("a_large_tree_and_a_large_grove_grow_in_small_pieces", () => {
  // Before the work was cut up, the grove of single trees took one piece of four seconds.
  const longest = (forest: Forest) => {
    let most = 0;
    for (const work = plant(forest, { land: "a", trees: "a" }); ;) {
      const started = performance.now(), { done } = work.next();
      most = Math.max(most, performance.now() - started);
      if (done) return most;
    }
  };
  const one = sampleForest([1000]), many = sampleForest([1000]);
  one.groves[0]!.trees = [sampleTree(1000)];
  many.groves[0]!.trees = sampleTree(1000).leaves.map((leaf) => ({ id: leaf.id, title: leaf.title, leaves: [{ ...leaf, parent: null }] }));
  // Far above what a piece takes on a quiet computer, and far below one uncut step.
  for (const forest of [one, many]) expect(longest(forest)).toBeLessThan(250);
}, 20_000);

test("work_in_pieces_gives_the_same_forest_and_can_be_stopped", async () => {
  const seeds = { land: "a", trees: "a" }, forest = sampleForest([30, 12, 5]);
  expect(await inPieces(plant(forest, seeds), new AbortController().signal, 1)).toEqual(finish(plant(forest, seeds)));

  const stop = new AbortController();
  let steps = 0;
  function* counted(): Generator<void, void> { for (;;) { steps += 1; if (steps === 3) stop.abort(new Error("newer choice")); yield; } }
  await expect(inPieces(counted(), stop.signal, 1)).rejects.toThrow("newer choice");
  const after = steps;
  await new Promise((done) => setTimeout(done, 30));
  expect(steps).toBe(after);
});
