/** What lies where in the garden. Story: product-spec/stories/garden-islands-and-pebbles.md */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { buildingOrder, rimAt } from "../src/views/constellation/garden/layout";
import type { Layout, PlacedStone } from "../src/views/constellation/garden/types";
import { dataOf, gardenOf, LARGE, layoutOf, sampleStories } from "./garden-sample";

const areaOf = ({ outline, r }: PlacedStone) => Math.abs(outline.reduce((sum, [x, y], i) => {
  const [nextX, nextY] = outline[(i + 1) % outline.length]!;
  return sum + x * nextY - nextX * y;
}, 0) / 2) * r * r;

function expectSound(layout: Layout, count: number, name: string): void {
  expect(layout.stones.size, name).toBe(count);
  for (const island of layout.islands) {
    const { x, y, rims, stones } = island;
    for (let i = 0; i < stones.length; i += 1) {
      const a = stones[i]!;
      const angle = Math.atan2(a.y - y, a.x - x);
      expect(Math.hypot(a.x - x, a.y - y) + a.r * 0.5, `${name}: a stone past its shore`).toBeLessThan(rimAt(island, angle, 0));
      for (let j = i + 1; j < stones.length; j += 1) {
        const b = stones[j]!;
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.999) throw new Error(`${name}: ${a.story.id} lies on ${b.story.id}`);
      }
    }
    const edge = rims.length - 1;
    for (let step = 0; step < 144; step += 1) {
      const angle = (step / 144) * Math.PI * 2, reach = rimAt(island, angle, edge), px = x + Math.cos(angle) * reach, py = y + Math.sin(angle) * reach;
      if (px < 0 || py < 0 || px > layout.width || py > layout.height) throw new Error(`${name}: an island leaves the bed`);
      for (const other of layout.islands) {
        if (other === island) continue;
        if (Math.hypot(px - other.x, py - other.y) < rimAt(other, Math.atan2(py - other.y, px - other.x), other.rims.length - 1)) throw new Error(`${name}: islands touch`);
      }
    }
  }
}

test("formation_order_puts_needed_then_finished_first", () => {
  const data = dataOf([
    { id: "late", epic: "e", needs: ["base"] }, { id: "waits", epic: "e", needs: ["late"] },
    { id: "done", epic: "e", state: "shipped" }, { id: "base", epic: "e" }, { id: "circle-a", epic: "e", needs: ["circle-b"] }, { id: "circle-b", epic: "e", needs: ["circle-a"] },
  ]);
  const { islands, neededBy } = gardenOf(data);
  const order = buildingOrder(islands[0]!.formations[0]!.stones, (stone) => neededBy.get(stone.index)?.length ?? 0).map((stone) => stone.id);
  expect(order.slice(0, 2)).toEqual(["done", "base"]);
  expect(order.indexOf("base")).toBeLessThan(order.indexOf("late"));
  expect(order.indexOf("late")).toBeLessThan(order.indexOf("waits"));
  expect([...order].sort()).toEqual(["base", "circle-a", "circle-b", "done", "late", "waits"]);
});

test("pebble_size_follows_the_shared_story_size", () => {
  const sizes = [1, 2, 3, 4, 5] as const;
  const layout = layoutOf(dataOf(Array.from({ length: 50 }, (_, i) => ({ id: `s${i}`, epic: "e", size: sizes[i % 5]! }))));
  const areas = sizes.map((size) => [...layout.stones.values()].filter((stone) => stone.story.size === size).map(areaOf));
  areas.forEach((same, i) => {
    expect(Math.max(...same) / Math.min(...same), `size ${i + 1}`).toBeCloseTo(1, 6);
    if (i) expect(same[0]! / areas[i - 1]![0]!).toBeGreaterThan(1.5);
  });
});

test("without_any_size_all_pebbles_are_whole_and_equal", () => {
  const layout = layoutOf(dataOf(sampleStories([40, 12])));
  const areas = [...layout.stones.values()].map(areaOf);
  expect(Math.max(...areas) / Math.min(...areas)).toBeCloseTo(1, 6);
  expect([...layout.stones.values()].some((stone) => stone.covered)).toBe(false);
});

test("layout_needs_no_drawing_code", () => {
  for (const file of ["layout", "model", "forms", "stones"]) {
    const source = readFileSync(new URL(`../src/views/constellation/garden/${file}.ts`, import.meta.url), "utf8");
    expect(source, file).not.toMatch(/document|canvas|Path2D|react|from "\.\/(paint|sand|rake|camera)"/i);
  }
});

test("nothing_overlaps_or_leaves_the_bed_across_many_seeds", () => {
  const some = (i: number) => (i % 4 ? ((i * 7) % 5) + 1 : null);
  for (const [name, totals, seeds] of [["one", [1], 5], ["few", [1, 2, 6, 7, 13], 12], ["middling", [60, 34, 20, 12, 8, 5], 8], ["large", LARGE, 2], ["many islands", Array.from({ length: 60 }, (_, i) => 1 + (i % 9)), 1], ["very many", Array.from({ length: 200 }, () => 2), 1]] as const) {
    for (let seed = 0; seed < seeds; seed += 1) {
      const count = totals.reduce((sum, total) => sum + total, 0);
      expectSound(layoutOf(dataOf(sampleStories([...totals], seed % 2 ? some : undefined)), { garden: `g${seed}`, formations: `f${seed}` }), count, `${name} ${seed}`);
    }
  }
}, 60_000);
