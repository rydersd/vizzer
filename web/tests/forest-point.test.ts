/** Which leaf is under the pointer. Story: product-spec/stories/forest-point-at-a-leaf.md */
import { expect, test } from "vitest";

import { fitCamera, project } from "../src/views/constellation/forest/camera";
import { finish } from "../src/views/constellation/forest/numbers";
import { leafPlace, plant } from "../src/views/constellation/forest/plant";
import { leafAt } from "../src/views/constellation/forest/point";
import { ABOVE } from "../src/views/constellation/land-movement";
import { sampleForest } from "./forest-sample";

const SIZE = { width: 1100, height: 700 }, forest = sampleForest([30]), planted = finish(plant(forest, { land: "a", trees: "a" }));
const stories = forest.groves[0]!.trees.flatMap((tree) => tree.leaves.map(({ index }) => index));
const seenAt = (story: number, angle = { turn: 0.3, tilt: 0.5 }) => {
  const camera = fitCamera(planted, SIZE, angle), view = project(camera, SIZE), [x, y, z] = leafPlace(planted, story)!;
  return { camera, x: view.x(x, y), y: view.y(x, y, z) };
};

test("the_nearest_leaf_is_found_and_bare_ground_has_none", () => {
  const { camera, x, y } = seenAt(stories[3]!);
  expect(leafAt(planted, camera, SIZE, x, y)).toBe(stories[3]);
  expect(leafAt(planted, camera, SIZE, 2, 2)).toBe(-1);
});

test("a_leaf_behind_a_hill_cannot_be_pointed_at", () => {
  const story = stories[3]!, wall = { ...planted, land: { ...planted.land, heights: planted.land.heights.map((height, i) => {
    // A wall along the edge that faces the viewer.
    const row = Math.floor(i / (planted.land.columns + 1));
    return row < 3 ? 900 : height;
  }) } };
  const front = { turn: 0, tilt: 0.3 }, { camera, x, y } = seenAt(story, front);
  expect(leafAt(planted, camera, SIZE, x, y)).toBeGreaterThanOrEqual(0);
  expect(leafAt(wall, camera, SIZE, x, y)).toBe(-1);
  const above = seenAt(story, { turn: 0, tilt: ABOVE });
  expect(leafAt(wall, above.camera, SIZE, above.x, above.y), "nothing hides it from above").toBeGreaterThanOrEqual(0);
});

test("a_leaf_the_filters_exclude_gives_way_to_the_next", () => {
  const { camera, x, y } = seenAt(stories[3]!);
  expect(leafAt(planted, camera, SIZE, x, y, { excluded: new Set([stories[3]!]) })).not.toBe(stories[3]);
  expect(leafAt(planted, camera, SIZE, x, y, { excluded: new Set(stories) })).toBe(-1);
});

test("in_a_grove_only_its_own_leaves_count", () => {
  const two = sampleForest([12, 12]), land = finish(plant(two, { land: "a", trees: "a" })), camera = fitCamera(land, SIZE), view = project(camera, SIZE);
  for (const tree of land.trees) for (const { at } of tree.grown.leaves) {
    const x = view.x(tree.x + at[0], tree.y + at[1]), y = view.y(tree.x + at[0], tree.y + at[1], tree.z + at[2]);
    if (tree.grove === 1) expect(leafAt(land, camera, SIZE, x, y, { inside: 0 })).toBe(-1);
  }
});
