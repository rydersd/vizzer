/** The land of Peaks and the stones on it. Story: product-spec/stories/peaks-map.md */
import { expect, test } from "vitest";

import { heightAt } from "../src/views/constellation/forest/land";
import { finish } from "../src/views/constellation/forest/numbers";
import type { ConstellationData } from "../src/views/constellation/model";
import { fitPeaks, START } from "../src/views/constellation/peaks/camera";
import { roomFor, stack, type LaidStone } from "../src/views/constellation/peaks/cairn";
import { buildPeaks, type Cairn } from "../src/views/constellation/peaks/model";
import { raise, type Raised, type Seeds } from "../src/views/constellation/peaks/raise";

/** One capability for each count, with its stories in epics of up to nine, in chains of three. */
function project(counts: number[], done: (id: string) => boolean = () => false): ConstellationData {
  const nodes: ConstellationData["nodes"] = [], edges: [number, number][] = [];
  counts.forEach((count, place) => {
    for (let i = 0; i < count; i += 1) {
      const id = `s${place}-${String(i).padStart(3, "0")}`;
      if (i % 3) edges.push([nodes.length - 1, nodes.length]);
      nodes.push({ id, t: id, g: done(id) ? "shipped" : "ready", c: `c${place}`, ek: `epic:${place}-${Math.floor(i / 9)}`, e: "Epic" });
    }
  });
  return { nodes, edges };
}
const make = (data: ConstellationData, seeds: Seeds = { land: "one", stones: "one" }) => finish(raise(buildPeaks(data, (cluster) => cluster), seeds));
const COUNTS = [60, 4, 25, 1, 12, 130, 8];
const places = ({ cairns }: Raised) => cairns.map(({ x, y, z, cairn }) => [cairn.id, x, y, z]);

test("more_stories_make_a_higher_peak", () => {
  for (const land of ["one", "two", "three", "four", "five", "six"]) {
    const { peaks, land: ground } = make(project(COUNTS), { land, stones: "one" });
    const byCount = [...peaks].sort((a, b) => a.peak.total - b.peak.total);
    for (const at of [(peak: typeof peaks[number]) => peak.height, (peak: typeof peaks[number]) => heightAt(ground, peak.x, peak.y)]) {
      byCount.slice(1).forEach((peak, i) => expect(at(peak), `${peak.peak.total} against ${byCount[i]!.peak.total} on land ${land}`).toBeGreaterThan(at(byCount[i]!)));
    }
  }
});

const world = ({ at, cut }: LaidStone) => cut.corners.map(([x, y, z]) => [at[0] + x, at[1] + y, at[2] + z] as const);

test("every_stone_rests_and_cairns_stand_clear", () => {
  for (let count = 1; count <= 220; count += count < 30 ? 1 : 19) {
    for (const salt of ["a", "b", "c"]) {
      const cairn: Cairn = { isEpic: true, id: `cairn ${count}`, title: "", stones: Array.from({ length: count }, (_, index) => ({ index, id: `${index}`, title: "", done: false })) };
      const made = stack(cairn, salt), room = roomFor(count);
      expect(made.stones).toHaveLength(count);
      const solid = made.stones.map((laid) => {
        const corners = world(laid), heights = corners.map(([, , z]) => z);
        return { ...laid, low: Math.min(...heights), high: Math.max(...heights), out: Math.max(...corners.map(([x, y]) => Math.hypot(x, y))) };
      });
      for (const one of solid) {
        // The corners themselves touch the ground, or reach the top of a stone that lies under them.
        const below = solid.filter((other) => other.at[2] < one.at[2] - one.cut.tall * 0.5 && Math.hypot(other.at[0] - one.at[0], other.at[1] - one.at[1]) < one.cut.wide + other.cut.wide);
        const gap = one.low - Math.max(0, ...below.map(({ high }) => high));
        expect(gap, `a stone of ${count} floats`).toBeLessThan(one.cut.tall * 0.5);
        expect(one.low, `a stone of ${count} is in the ground`).toBeGreaterThanOrEqual(0);
        // And none is swallowed by what it lies on: its top stands out of every stone under its middle.
        const under = below.filter((other) => Math.hypot(other.at[0] - one.at[0], other.at[1] - one.at[1]) < Math.min(one.cut.deep, other.cut.deep) * 0.8);
        for (const { high } of under) expect(one.high - high, `a stone of ${count} is swallowed`).toBeGreaterThan(one.cut.tall * 0.9);
      }
      expect(Math.max(...solid.map(({ out }) => out)), `the room for ${count}`).toBeLessThanOrEqual(room.foot);
      expect(Math.max(...solid.map(({ high }) => high)), `the height of ${count}`).toBeLessThanOrEqual(room.height);
    }
  }
  const { cairns } = make(project(COUNTS));
  cairns.forEach((one, i) => cairns.slice(i + 1).forEach((other) => expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(one.foot + other.foot)));
});

test("a_story_lies_higher_than_every_story_it_needs", () => {
  const chain = (count: number): ConstellationData => ({
    nodes: Array.from({ length: count }, (_, i) => ({ id: `n${String(i).padStart(3, "0")}`, t: "", g: i % 2 ? "shipped" : "ready", c: "a", ek: "epic:e", e: "E" })),
    edges: Array.from({ length: count - 1 }, (_, i): [number, number] => [i, i + 1]),
  });
  for (const data of [chain(7), chain(40), chain(200), project(COUNTS, (id) => id.endsWith("2"))]) {
    for (const stones of ["one", "two", "three"]) {
      const at = new Map(make(data, { land: "one", stones }).cairns.flatMap((cairn) => cairn.stones.map((laid) => [laid.stone.index, { cairn, z: laid.at[2] }] as const)));
      let pairs = 0;
      for (const [needed, dependent] of data.edges!) {
        const low = at.get(needed)!, high = at.get(dependent)!;
        if (low.cairn !== high.cairn) continue;
        pairs += 1;
        expect(high.z).toBeGreaterThan(low.z);
      }
      expect(pairs).toBeGreaterThan(0);
    }
  }
});

test("a_status_change_moves_no_other_stone", () => {
  const before = make(project(COUNTS)), after = make(project(COUNTS, (id) => id === "s0-007"));
  expect(after.land.heights).toEqual(before.land.heights);
  expect(places(after)).toEqual(places(before));
  const changed = after.cairns.filter((cairn, i) => JSON.stringify(cairn.stones.map(({ stone }) => stone.id)) !== JSON.stringify(before.cairns[i]!.stones.map(({ stone }) => stone.id)));
  expect(changed.every(({ cairn }) => cairn.stones.some((stone) => stone.id === "s0-007"))).toBe(true);
  after.cairns.forEach((cairn, i) => expect(cairn.stones.map(({ at, cut }) => [at, cut])).toEqual(before.cairns[i]!.stones.map(({ at, cut }) => [at, cut])));
});

test("new_land_and_new_stones_change_only_their_own", () => {
  const data = project(COUNTS), first = make(data), cuts = (made: Raised) => made.cairns.map((cairn) => cairn.stones.map(({ at, cut }) => [at, cut]));
  expect(make(data).land).toEqual(first.land);
  const land = make(data, { land: "two", stones: "one" }), stones = make(data, { land: "one", stones: "two" });
  expect(land.land.heights).not.toEqual(first.land.heights);
  expect(cuts(land)).toEqual(cuts(first));
  expect(stones.land).toEqual(first.land);
  const standing = (made: Raised) => made.cairns.map(({ x, y, z, foot, height }) => [x, y, z, foot, height]);
  expect(standing(stones)).toEqual(standing(first));
  const size = { width: 1200, height: 800 };
  expect(fitPeaks(stones, size), "the land stays where it is on the screen").toEqual(fitPeaks(first, size));
  expect(cuts(stones)).not.toEqual(cuts(first));
});

test("sizes_move_neither_land_nor_trails", () => {
  const plain = project(COUNTS), sized = (shift: number): ConstellationData => ({
    ...plain, hasSizes: true, nodes: plain.nodes.map((node, i) => ((i + shift) % 6 ? { ...node, size: { state: "known", size: 1 + ((i * 7 + shift) % 5) } as ConstellationData["nodes"][number]["size"] } : node)),
  });
  const bare = make(plain), one = make(sized(0)), other = make(sized(1)), standing = (made: Raised) => made.cairns.map(({ cairn, x, y, z, foot }) => [cairn.id, x, y, z, foot]);
  for (const made of [one, other]) {
    expect(made.land, "not even the first size moves the land").toEqual(bare.land);
    expect(standing(made)).toEqual(standing(bare));
    expect(made.trails).toEqual(bare.trails);
    for (const angle of [START, { turn: 1, tilt: 0.05 }]) expect(fitPeaks(made, { width: 1200, height: 800 }, angle), "the land stays where it is on the screen").toEqual(fitPeaks(bare, { width: 1200, height: 800 }, angle));
  }
  const widths = (made: Raised) => made.cairns.map(({ stones }) => stones.map(({ cut }) => cut.wide));
  expect(widths(one), "the stones do change").not.toEqual(widths(other));
  expect(one.cairns.flatMap(({ stones }) => stones.map(({ stone }) => stone.size)).filter((size) => size === null).length, "an unfinished story without a size is known as such").toBeGreaterThan(10);
});
