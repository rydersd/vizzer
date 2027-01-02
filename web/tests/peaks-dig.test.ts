/** Hiking trails: how they are cut into the land. Story: product-spec/stories/peaks-trails.md */
import { expect, test } from "vitest";

import { heightAt, STYLE, type Contour, type Ground } from "../src/views/constellation/forest/land";
import { finish, type Point } from "../src/views/constellation/forest/numbers";
import { digTrails, TRACK } from "../src/views/constellation/peaks/dig";
import { buildPeaks } from "../src/views/constellation/peaks/model";
import { raise } from "../src/views/constellation/peaks/raise";
import { TRAIL } from "../src/views/constellation/peaks/trails";

/** How far a place is from the middle of the nearest trail, up to 40. */
function measure(runs: Point[][]) {
  const cells = new Map<string, [Point, Point][]>(), key = (x: number, y: number) => `${Math.floor(x / 40)} ${Math.floor(y / 40)}`;
  for (const run of runs) run.slice(1).forEach((b, i) => { const a = run[i]!, at = key(a[0], a[1]); cells.set(at, [...(cells.get(at) ?? []), [a, b]]); });
  return ([x, y]: Point) => {
    let least = 40;
    for (const u of [-40, 0, 40]) for (const v of [-40, 0, 40]) for (const [a, b] of cells.get(key(x + u, y + v)) ?? []) {
      const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
    }
    return least;
  };
}
const along = ([x1, y1, , x2, y2]: Contour, parts = 6) => Array.from({ length: parts + 1 }, (_, i): Point => [x1 + ((x2 - x1) * i) / parts, y1 + ((y2 - y1) * i) / parts]);
const isHeight = ([, , , , , , style]: Contour) => style >= STYLE.major && style < STYLE.minor + 4;

/** An even slope that rises to the north, with cells of five. */
function slope(): Ground {
  const ground: Ground = { width: 400, depth: 300, columns: 80, rows: 60, heights: [] };
  for (let j = 0; j <= 60; j += 1) for (let i = 0; i <= 80; i += 1) ground.heights.push(100 + (j * 5 - 150) * 0.5);
  return ground;
}
const across: Point[] = Array.from({ length: 61 }, (_, i) => [-120 + i * 4, 0]);

const nodes = [30, 12, 45, 5, 9].flatMap((count, peak) => Array.from({ length: count }, (_, i) => ({
  id: `s${peak}-${i}`, t: "", g: i % 2 ? "shipped" : "ready", c: `p${peak}`, ek: `epic:${peak}-${Math.floor(i / 8)}`, e: "Epic",
})));
const ranges = ["one", "two", "three"].map((land) => finish(raise(buildPeaks({ nodes, edges: [] }, (id) => id), { land, stones: "one" })));

test("a_trail_is_a_level_bed_with_short_steep_banks", () => {
  const ground = slope(), before = slope();
  finish(digTrails(ground, [across], [], 4));
  for (const x of [-60, 0, 61]) {
    const at = (y: number) => heightAt(ground, x, y), old = (y: number) => heightAt(before, x, y);
    expect(Math.abs(at(2.4) - at(-2.4)), "level across").toBeLessThan(0.35 * (old(2.4) - old(-2.4)));
    expect(at(0), "below the old ground").toBeLessThan(old(0) - 1.5);
    const climbs = Array.from({ length: 30 }, (_, i) => at(i + 1) - at(i));
    expect(Math.max(...climbs), "the bank is steeper than the slope").toBeGreaterThan(0.8);
    expect(Math.max(...climbs)).toBeLessThan(1.6);
    for (const y of [-40, 40, 100]) expect(at(y), "further away nothing changed").toBe(old(y));
  }
});

test("the_ground_under_a_cairn_is_not_dug", () => {
  const ground = slope(), before = slope();
  finish(digTrails(ground, [across], [{ x: 133, y: 0, foot: 12, isGoal: true }], 4));
  for (const [x, y] of [[133, 0], [129, 4], [138, -5]] as const) expect(heightAt(ground, x, y)).toBe(heightAt(before, x, y));
});

test("contours_stop_at_the_trail_edges", () => {
  for (const { land, trails: { runs } } of ranges) {
    const heights = land.byRow.flat().filter(isHeight), gap = measure(runs);
    expect(heights.length).toBeGreaterThan(2_000);
    let atEdge = 0;
    for (const one of heights) {
      const gaps = along(one).map(gap);
      expect(Math.min(...gaps), "no height line on a trail").toBeGreaterThan(TRAIL / 2 + 0.5);
      if (Math.min(gaps[0]!, gaps.at(-1)!) < TRAIL / 2 + 1.6) atEdge += 1;
    }
    expect(atEdge, "and many reach its edge").toBeGreaterThan(50);
  }
});

test("the_edges_of_a_trail_open_where_trails_meet", () => {
  for (const { land, trails: { runs } } of ranges) {
    const edges = land.byRow.flat().filter(([, , , , , , style]) => style === TRACK.edge || style === TRACK.edge + 1), from = measure(runs);
    expect(edges.length).toBeGreaterThan(200);
    for (const edge of edges) for (const point of along(edge, 2)) {
      const gap = from(point);
      expect(gap, "no edge runs over a trail").toBeGreaterThan(TRAIL * 0.38);
      expect(gap, "it runs along one").toBeLessThan(TRAIL * 0.62);
    }
  }
});

test("ticks_mark_the_bank_on_the_higher_side", () => {
  const ground = slope(), dug = finish(digTrails(ground, [across], [], 4)), ticks = [...dug.marks()].filter(([, , , , , , style]) => style === TRACK.tick);
  expect(ticks.length).toBeGreaterThan(20);
  for (const [, y1, z1, , y2, z2] of ticks) {
    expect(Math.min(y1, y2), "uphill of the bed").toBeGreaterThan(TRAIL / 2);
    expect(Math.max(y1, y2)).toBeLessThan(TRAIL / 2 + 9);
    expect(z2).toBeGreaterThan(z1);
  }
});

test("every_mark_lies_in_the_strips_of_its_place", () => {
  for (const { land } of ranges) {
    expect(land.byRow.flat().length).toBe(land.byColumn.flat().length);
    // At the edge of the land a line can run a little beyond the last strip.
    land.byRow.slice(1, -1).forEach((lines, i) => { const row = i + 1; for (const [, y1, , , y2] of lines) expect(Math.abs(((y1 + y2) / 2 + land.depth / 2) / (land.depth / land.rows) - row - 0.5)).toBeLessThanOrEqual(0.51); });
  }
});
