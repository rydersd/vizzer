import { buildForest, type Leaf, type Tree } from "../forest/model";
import type { ConstellationData } from "../model";
import type { Formation, GardenModel, Island, Stone } from "./types";

/** A project as a garden: clusters are islands, epics are formations, stories are stones. Counts and states are the forest's. */

/** A tree without an epic is named after one of its own stories. */
const isEpic = (tree: Tree) => !tree.leaves.some((leaf) => leaf.id === tree.id);

const wholeSize = (size: number | null | undefined) =>
  typeof size === "number" && size >= 1 && size <= 5 ? Math.round(size) : null;

export function buildGarden(data: ConstellationData, islandName: (cluster: string) => string): GardenModel {
  const { groves } = buildForest(data, islandName);
  const islandOf = new Map<number, number>();
  const leafOf = new Map<number, Leaf>();
  groves.forEach((grove, place) => grove.trees.forEach((tree) => tree.leaves.forEach((leaf) => {
    islandOf.set(leaf.index, place);
    leafOf.set(leaf.index, leaf);
  })));

  const needs = new Map<number, Set<number>>();
  const neededBy = new Map<number, number[]>();
  const others = new Map<number, Set<string>>();
  for (const [needed, dependent] of data.edges ?? []) {
    if (needed === dependent || !leafOf.has(dependent)) continue;
    if (!leafOf.has(needed)) {
      // It makes the story wait all the same, so the story can name it.
      const node = data.nodes[needed];
      if (node && node.g !== "shipped") others.set(dependent, (others.get(dependent) ?? new Set()).add(node.t ?? node.id));
      continue;
    }
    const known = needs.get(dependent) ?? new Set<number>();
    if (known.has(needed)) continue;
    needs.set(dependent, known.add(needed));
    neededBy.set(needed, [...(neededBy.get(needed) ?? []), dependent]);
  }

  const sized = data.hasSizes === true;
  const toStone = ({ index, id, title, state }: Leaf): Stone =>
    ({ index, id, title, state, needs: [...(needs.get(index) ?? [])], others: [...(others.get(index) ?? [])], size: sized ? wholeSize(data.nodes[index]!.size?.size) : null });

  const islands = groves.map((grove): Island => {
    const formations: Formation[] = [], single: Stone[] = [];
    for (const tree of grove.trees) {
      const epic = isEpic(tree), stones = tree.leaves.map(toStone);
      if (!epic && stones.length === 1) single.push(stones[0]!);
      else formations.push({ id: tree.id, title: epic ? tree.title : null, loose: false, stones });
    }
    if (single.length) formations.push({ id: `${grove.id} loose`, title: null, loose: true, stones: single });
    return { no: grove.no, id: grove.id, title: grove.title, formations, total: grove.total, done: grove.done, waiting: grove.waiting, needs: new Map(), neededBy: 0 };
  });

  const counted = new Set<string>();
  for (const [dependent, all] of needs) {
    const from = islandOf.get(dependent)!;
    for (const needed of all) {
      const to = islandOf.get(needed)!;
      if (to === from) continue;
      // Two stories of one island that need the same story count it once.
      const pair = `${from} ${needed}`;
      if (counted.has(pair)) continue;
      counted.add(pair);
      const links = islands[from]!.needs, seen = links.get(to);
      links.set(to, { all: (seen?.all ?? 0) + 1, unfinished: (seen?.unfinished ?? 0) + Number(leafOf.get(needed)!.state !== "done") });
      if (!seen) islands[to]!.neededBy += 1;
    }
  }
  return { project: data.projectId ?? "", islands, sized, neededBy };
}
