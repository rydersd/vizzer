/** Where the rake goes. Story: product-spec/stories/garden-raked-sand.md */
import { expect, test } from "vitest";

import { finish } from "../src/views/constellation/forest/numbers";
import { ringsOf } from "../src/views/constellation/garden/layout";
import { outside, rake } from "../src/views/constellation/garden/rake";
import type { Layout, Point } from "../src/views/constellation/garden/types";
import { dataOf, gardenOf, LARGE, layoutOf, sampleStories, SEEDS } from "./garden-sample";

const rakeOf = (layout: Layout) => finish(rake(layout, SEEDS));
const lengthOf = (line: Point[]) => line.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - line[i - 1]![0], y - line[i - 1]![1]) : 0), 0);
const total = (lines: Point[][]) => lines.reduce((sum, line) => sum + lengthOf(line), 0);

test("ring_is_raked_for_the_finished_share_at_0_half_and_1", () => {
  for (const done of [0, 5, 10]) {
    const layout = layoutOf(dataOf(Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, epic: "e", state: i < done ? "shipped" : "open" })))), { rings, dotted } = rakeOf(layout);
    const raked = total(rings), rest = total(dotted);
    expect(raked / (raked + rest), `${done} of 10`).toBeCloseTo(done / 10, 3);
    expect([rings.length, dotted.length]).toEqual([done ? 2 : 0, done < 10 ? 2 : 0]);
    if (!done) continue;
    // Clockwise from the top: it starts straight above the middle and sets off to the right.
    const [start, next] = rings[0]!, { x, y } = layout.islands[0]!;
    expect(start![0]).toBeCloseTo(x, 6);
    expect(start![1]).toBeLessThan(y);
    expect(next![0]).toBeGreaterThan(start![0]);
  }
});

test("ring_count_follows_capabilities_that_need_it_and_stops_at_seven", () => {
  const stories = [{ id: "base", cluster: "base" }, ...Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, cluster: `c${i}`, needs: i < 8 ? ["base"] : [] }))];
  const count = (some: number) => gardenOf(dataOf(stories.slice(0, some + 1))).islands.find(({ id }) => id === "base")!;
  expect([0, 1, 3, 5, 8].map((some) => ringsOf(count(some)))).toEqual([2, 3, 5, 7, 7]);
  const layout = layoutOf(dataOf(stories));
  for (const { island, rims } of layout.islands) expect(rims.length - 1).toBe(ringsOf(island));
  // Two stories of one capability count once.
  expect(gardenOf(dataOf([{ id: "base", cluster: "base" }, ...["a", "b"].map((id) => ({ id, cluster: "one", needs: ["base"] }))])).islands.find(({ id }) => id === "base")!.neededBy).toBe(1);
});

/** The steepest furrow near the islands. */
const steepest = (layout: Layout) => Math.max(...rakeOf(layout).furrows.slice(0, -2).flatMap((line) => line.slice(2, -2).map(([x, y], i) => Math.abs(y - line[i + 1]![1]) / Math.max(1, x - line[i + 1]![0]))));

test("sand_is_straight_when_nothing_waits_and_rougher_as_more_waits", () => {
  const waiting = (count: number) => layoutOf(dataOf(Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, epic: "e", needs: i && i <= count ? ["s0"] : [] }))));
  const [none, some, most] = [0, 3, 11].map((count) => steepest(waiting(count))) as [number, number, number];
  expect(none).toBeLessThan(1e-9);
  expect(some).toBeGreaterThan(0.1);
  expect(most).toBeGreaterThan(some * 1.3);
});

test("furrows_never_enter_an_island", () => {
  for (const totals of [[30, 20, 9], LARGE]) {
    const layout = layoutOf(dataOf(sampleStories(totals))), { furrows } = rakeOf(layout);
    for (const line of furrows) for (const [x, y] of line) for (const island of layout.islands) if (outside(island, x, y) < -0.01) throw new Error(`a furrow enters ${island.island.title}`);
    expect(furrows.length).toBeGreaterThan(60);
  }
});
