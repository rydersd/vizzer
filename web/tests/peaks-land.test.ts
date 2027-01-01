/** The land of Peaks and the stones on it. Story: product-spec/stories/peaks-map.md */
import { expect, test } from "vitest";

import { heightAt } from "../src/views/constellation/forest/land";
import { finish } from "../src/views/constellation/forest/numbers";
import type { ConstellationData } from "../src/views/constellation/model";
import { roomFor, stack } from "../src/views/constellation/peaks/cairn";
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

test("every_stone_rests_and_cairns_stand_clear", () => {
  for (let count = 1; count <= 220; count += count < 30 ? 1 : 19) {
    for (const salt of ["a", "b", "c"]) {
      const cairn: Cairn = { id: `cairn ${count}`, title: "", stones: Array.from({ length: count }, (_, index) => ({ index, id: `${index}`, title: "", done: false })) };
      const made = stack(cairn, salt), levels = [...new Set(made.stones.map(({ cut, at }) => at[2] - cut.tall))];
      expect(made.stones).toHaveLength(count);
      expect(levels[0], "the lowest course lies on the ground").toBe(0);
      for (const [row, level] of levels.entries()) {
        if (!row) continue;
        // A course starts where the one below ends, or sinks a little into it, and it is no wider.
        const below = made.stones.filter(({ cut, at }) => at[2] - cut.tall === levels[row - 1]), here = made.stones.filter(({ cut, at }) => at[2] - cut.tall === level);
        for (const { cut, at } of below) {
          expect(at[2] + cut.tall - level).toBeGreaterThanOrEqual(0);
          expect(at[2] + cut.tall - level).toBeLessThan(cut.tall * 0.1);
        }
        const reach = (stones: typeof here) => Math.max(...stones.map(({ cut, at }) => Math.hypot(at[0], at[1]) + cut.wide));
        for (const { at } of here) expect(Math.hypot(at[0], at[1]), `course ${row} of ${count}`).toBeLessThan(reach(below));
      }
      expect(made.foot, `the room for ${count}`).toBeLessThanOrEqual(roomFor(count));
    }
  }
  const { cairns } = make(project(COUNTS));
  cairns.forEach((one, i) => cairns.slice(i + 1).forEach((other) => expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(one.foot + other.foot)));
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
  expect(stones.cairns.map(({ x, y }) => [x, y])).toEqual(first.cairns.map(({ x, y }) => [x, y]));
  expect(cuts(stones)).not.toEqual(cuts(first));
});
