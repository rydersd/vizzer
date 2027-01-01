/** Stepping stones between islands. Story: product-spec/stories/garden-reading.md */
import { expect, test } from "vitest";

import { walksFrom } from "../src/views/constellation/garden/links";
import { outside } from "../src/views/constellation/garden/rake";
import { dataOf, layoutOf, type SampleStory } from "./garden-sample";

test("stepping_stones_avoid_other_islands", () => {
  const stories = Array.from({ length: 9 }, (_, c) => Array.from({ length: 4 + c * 2 }, (_, k): SampleStory => ({ id: `c${c}s${k}`, cluster: `c${c}`, epic: `e${c}`, needs: k < 3 && c ? [`c${(c * 5 + k) % c}s0`] : [] }))).flat();
  let steps = 0;
  for (const seed of ["a", "b", "c", "d", "e"]) {
    const layout = layoutOf(dataOf(stories), { garden: seed, formations: seed });
    layout.islands.forEach((from, place) => {
      const walks = walksFrom(layout, place), laid = [...walks.values()].flat();
      expect([...walks.keys()].sort()).toEqual([...from.island.needs.keys()].sort());
      for (const [to, walk] of walks) {
        for (const step of walk) {
          steps += 1;
          for (const other of layout.islands) if (other !== from && other !== layout.islands[to]) expect(outside(other, step.x, step.y), `${seed}: ${from.island.title} to ${to}`).toBeGreaterThan(0);
        }
      }
      // Where two walks meet, neither lays its stones on the other's.
      laid.forEach((a, i) => { for (const b of laid.slice(i + 1)) if (![...walks.values()].some((walk) => walk.includes(a) && walk.includes(b))) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.reach + b.reach - 1.001); });
    });
  }
  expect(steps).toBeGreaterThan(200);
});
