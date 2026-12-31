/** How one tree grows from its stories. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { KIND_ORDER } from "../src/views/constellation/forest/kinds";
import type { Tree } from "../src/views/constellation/forest/model";
import { growTree } from "../src/views/constellation/forest/tree";
import { sampleTree } from "./forest-sample";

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
