/** How one tree grows from its stories. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { KIND_ORDER } from "../src/views/constellation/forest/kinds";
import type { Tree } from "../src/views/constellation/forest/model";
import { growthOf, growTree } from "../src/views/constellation/forest/tree";
import { finish } from "../src/views/constellation/forest/numbers";
import { plant } from "../src/views/constellation/forest/plant";
import { sampleForest, sampleTree } from "./forest-sample";

const KINDS = [...new Set(KIND_ORDER)];
test("the_same_tree_grows_twice", () => {
  for (const kind of KINDS) expect(growTree(sampleTree(), kind, "a")).toEqual(growTree(sampleTree(), kind, "a"));
});

test("another_salt_gives_another_shape", () => {
  const [one, two] = ["a", "b"].map((salt) => growTree(sampleTree(), "oak", salt));
  expect(one!.leaves.some((leaf, i) => Math.hypot(...leaf.at.map((v, m) => v - two!.leaves[i]!.at[m]!)) > 1)).toBe(true);
});

test("every_leaf_is_drawn_once_inside_the_crown", () => {
  for (const kind of KINDS) {
    const tree = growTree(sampleTree(), kind, "a");
    expect(new Set(tree.leaves.map(({ leaf }) => leaf.id)).size, kind).toBe(40);
    expect(tree.leaves, kind).toHaveLength(40);
    for (const { at } of tree.leaves) {
      expect(Math.hypot(at[0], at[1]), kind).toBeLessThan(tree.half * 1.6 + 20);
      expect(at[2], kind).toBeGreaterThan(0);
      expect(at[2], kind).toBeLessThan(tree.height);
    }
  }
});

test("a_needed_story_hangs_from_the_story_that_needs_it", () => {
  for (const kind of KINDS) {
    const tree = growTree(sampleTree(), kind, "a"), base = new Map(tree.leaves.map((drawn) => [drawn.leaf.id, drawn.base]));
    for (const drawn of tree.leaves) if (drawn.leaf.parent) expect(drawn.from, kind).toEqual(base.get(drawn.leaf.parent));
  }
});

test("a_small_tree_is_a_young_one", () => {
  for (const kind of KINDS) {
    for (const count of [1, 2, 3]) {
      const tree = growTree(sampleTree(count), kind, "a");
      expect(tree.limbs.length, `${kind} ${count}`).toBeGreaterThan(0);
      expect(JSON.stringify(tree), `${kind} ${count}`).not.toMatch(/null,null|NaN/);
      for (const { at, base } of tree.leaves) expect([...at, ...base].every(Number.isFinite), `${kind} ${count}`).toBe(true);
    }
  }
});

test("a_status_changes_only_how_the_leaf_is_drawn", () => {
  const finished = sampleTree();
  finished.leaves = finished.leaves.map((leaf) => ({ ...leaf, state: "done" as const }));
  const plain = (tree: Tree) => {
    const { leaves, tree: _, ...wood } = growTree(tree, "ash", "a");
    return { wood, leaves: leaves.map(({ leaf, art, ...place }) => place) };
  };
  expect(plain(finished)).toEqual(plain(sampleTree()));
});

test("only_finished_leaves_are_filled", () => {
  for (const kind of KINDS) {
    for (const { leaf, art } of growTree(sampleTree(), kind, "a").leaves) {
      expect(Boolean(art.fill), `${kind} ${leaf.state}`).toBe(leaf.state === "done");
      expect(art.line, kind).not.toContain("NaN");
      if (leaf.state === "waiting") expect(art.line.match(/a/g)!.length, kind).toBeGreaterThan(8);
      else expect(art.line, kind).not.toContain("a");
    }
  }
});

// Story: product-spec/stories/forest-leaf-sizes.md
const sized = (size: (index: number) => number | null, count = 40): Tree => { const tree = sampleTree(count); return { ...tree, leaves: tree.leaves.map((leaf) => ({ ...leaf, size: size(leaf.index) })) }; };

test("a_leaf_grows_by_area_in_five_steps_and_size_3_is_as_before", () => {
  const areas = [1, 2, 3, 4, 5].map((size) => growthOf({ size } as Parameters<typeof growthOf>[0]) ** 2);
  expect(areas[2]).toBe(1);
  for (let i = 1; i < 5; i += 1) expect(areas[i]! / areas[i - 1]!).toBeCloseTo(8 ** 0.25, 9);
  for (const kind of KINDS) {
    const plain = growTree(sampleTree(), kind, "a"), threes = growTree(sized(() => 3), kind, "a");
    expect(threes.limbs, kind).toEqual(plain.limbs);
    expect(threes.leaves.map(({ at }) => at), kind).toEqual(plain.leaves.map(({ at }) => at));
    // Without sizes, leaves differ a little by nature. Size 3 is the middle of that.
    const own = new Set(threes.leaves.map(({ size }) => size)), average = plain.leaves.reduce((sum, { size }) => sum + size, 0) / plain.leaves.length;
    expect(own.size, kind).toBe(1);
    expect(Math.abs([...own][0]! / average - 1), kind).toBeLessThan(0.08);
  }
});

test("big_leaves_have_room_and_stay_in_their_tree", () => {
  const crowding = (tree: ReturnType<typeof growTree>) => {
    const near = tree.leaves.map((one) => Math.min(...tree.leaves.filter((other) => other !== one).map((other) => Math.hypot(...one.at.map((v, m) => v - other.at[m]!)) / (one.size + other.size))));
    return near.reduce((sum, one) => sum + one, 0) / near.length;
  };
  for (const kind of KINDS) {
    const before = crowding(growTree(sampleTree(), kind, "a"));
    for (const size of [() => 5, (i: number) => 1 + (i * 7) % 5, (i: number) => (i % 10 ? 1 : 5)]) {
      const tree = growTree(sized(size), kind, "a");
      expect(crowding(tree), kind).toBeGreaterThan(before * 0.85);
      for (const { at } of tree.leaves) { expect(at[2], kind).toBeGreaterThan(0); expect(at[2], kind).toBeLessThan(tree.height); }
    }
  }
});

test("a_missing_size_breaks_the_outline_and_moves_nothing", () => {
  for (const kind of KINDS) {
    const plain = growTree(sized(() => 3), kind, "a"), missing = growTree(sized(() => null), kind, "a");
    plain.leaves.forEach((one, i) => {
      const other = missing.leaves[i]!;
      expect(other.at, kind).toEqual(one.at);
      expect(other.size, kind).toBe(one.size);
      expect(other.art.line, `${kind} ${one.leaf.state}`).not.toBe(one.art.line);
      if (one.leaf.state !== "waiting") expect(other.art.line.match(/M/g)!.length, kind).toBeGreaterThan(one.art.line.match(/M/g)!.length + 3);
    });
  }
});

test("a_new_size_moves_no_tree_and_no_land", () => {
  const made = (size: (index: number) => number | null | undefined) => {
    const forest = sampleForest([60, 25, 12, 7]);
    for (const grove of forest.groves) for (const tree of grove.trees) tree.leaves = tree.leaves.map((leaf) => ({ ...leaf, size: size(leaf.index) }));
    const { land, groves, trees } = finish(plant(forest, { land: "a", trees: "a" }, 0.5));
    return { heights: land.heights, rivers: land.rivers, groves: groves.map(({ grove, ...place }) => place), trees: trees.map(({ grown, ...place }) => place) };
  };
  const before = made(() => undefined);
  for (const size of [() => 5, () => 1, () => null, (index: number) => (index === 3 ? 5 : 3)]) expect(made(size)).toEqual(before);
});
