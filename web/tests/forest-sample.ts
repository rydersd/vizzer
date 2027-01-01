import type { Forest, Grove, LeafState, Tree } from "../src/views/constellation/forest/model";

/** Six chains of stories, each needed by the one before it, in all three states. */
export function sampleTree(count = 40): Tree {
  return {
    id: "epic:sample", title: "Sample",
    leaves: Array.from({ length: count }, (_, index) => ({
      index, id: `story:${String(index).padStart(3, "0")}`, title: `Story ${index}`,
      state: (["done", "open", "waiting"] as const)[index % 3]!,
      parent: index < 6 ? null : `story:${String(index - 6).padStart(3, "0")}`,
    })),
  };
}

/** A forest with groves of the given sizes, their stories in epics of up to 25. */
export function sampleForest(sizes: number[]): Forest {
  const groves = sizes.map((total, i): Grove => {
    const trees = Array.from({ length: Math.ceil(total / 25) }, (_, k) => {
      const tree = sampleTree(Math.min(25, total - k * 25)), prefix = `g${i}t${k}:`;
      return { id: `${prefix}epic`, title: `Epic ${k}`, leaves: tree.leaves.map((leaf) => ({ ...leaf, id: prefix + leaf.id, parent: leaf.parent && prefix + leaf.parent })) };
    });
    const count = (state: LeafState) => trees.flatMap((tree) => tree.leaves).filter((leaf) => leaf.state === state).length;
    return { no: i + 1, id: `grove-${i}`, title: `Grove ${i + 1}`, trees, total, done: count("done"), waiting: count("waiting"), needs: [], needsElsewhere: [] };
  });
  return { groves, barest: groves[0] ?? null, needs: new Map(), neededBy: new Map() };
}
