/** The land the forest stands on. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { KIND_ORDER } from "../src/views/constellation/forest/kinds";
import { growTree } from "../src/views/constellation/forest/tree";
import { sampleTree } from "./forest-sample";

test("the_seven_kinds_branch_differently", () => {
  const habits = [...new Set(KIND_ORDER)].map((kind) => {
    const { limbs, top, height } = growTree(sampleTree(), kind, "a");
    const rise = limbs.reduce((sum, { path }) => sum + path.at(-1)![2] - path[0]![2], 0) / limbs.length;
    return `${limbs.length} ${(rise / height).toFixed(2)} ${(top / height).toFixed(2)}`;
  });
  expect(new Set(habits).size).toBe(7);
});
