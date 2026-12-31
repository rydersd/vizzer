import type { Tree } from "../src/views/constellation/forest/model";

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
