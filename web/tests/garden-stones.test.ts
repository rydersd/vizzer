/** The stones of the garden. Stories: garden-islands-and-pebbles.md and garden-look.md */
import { expect, test } from "vitest";

import type { PlacedStone } from "../src/views/constellation/garden/types";
import { dataOf, layoutOf, sampleStories, type SampleStory } from "./garden-sample";

const stonesOf = (stories: SampleStory[], hasSizes?: boolean) => new Map([...layoutOf(dataOf(stories, hasSizes)).stones.values()].map((stone) => [stone.story.id, stone]));

test("unknown_size_is_covered_and_takes_the_room_of_a_three", () => {
  const stories = (size: number | null): SampleStory[] => [{ id: "asked", epic: "e", size }, { id: "other", epic: "e", size: 4 }];
  const unknown = stonesOf(stories(null)), three = stonesOf(stories(3));
  expect(unknown.get("asked")!.covered).toBe(true);
  expect(three.get("asked")!.covered).toBe(false);
  expect(unknown.get("asked")!.r).toBeCloseTo(three.get("asked")!.r, 9);
  // Not yet estimated looks like "nobody could tell".
  expect(stonesOf([{ id: "asked", epic: "e" }, { id: "other", epic: "e", size: 4 }]).get("asked")!.covered).toBe(true);
});

test("a_finished_story_without_a_size_stays_whole", () => {
  expect(stonesOf([{ id: "asked", epic: "e", state: "shipped" }, { id: "other", epic: "e", size: 4 }]).get("asked")!.covered).toBe(false);
});

test("outlines_differ_and_stay_inside_their_place", () => {
  const stones = [...stonesOf(sampleStories([80, 30])).values()];
  expect(new Set(stones.map(({ outline }) => JSON.stringify(outline.map(([x, y]) => [x.toFixed(2), y.toFixed(2)])))).size).toBe(stones.length);
  for (const { outline } of stones) for (const [x, y] of outline) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1 + 1e-9);
  const breadths = stones.map(({ breadth }) => breadth);
  expect(Math.max(...breadths) - Math.min(...breadths)).toBeGreaterThan(0.25);
  expect(new Set(stones.map(({ kind }) => kind)).size).toBeGreaterThan(4);
});

test("look_never_changes_with_status_or_size", () => {
  const look = ({ outline, breadth, kind, tint, seed }: PlacedStone) => JSON.stringify({ outline, breadth, kind, tint, seed });
  const before = stonesOf(sampleStories([30])), after = stonesOf(sampleStories([30], (i) => (i % 5) + 1).map((story) => ({ ...story, state: "shipped" })));
  for (const [id, stone] of before) expect(look(after.get(id)!), id).toBe(look(stone));
});
