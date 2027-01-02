import { finish } from "../src/views/constellation/forest/numbers";
import { layOut } from "../src/views/constellation/garden/layout";
import { buildGarden } from "../src/views/constellation/garden/model";
import type { Layout, Seeds } from "../src/views/constellation/garden/types";
import type { ConstellationData, Node } from "../src/views/constellation/model";

export interface SampleStory { id: string; cluster?: string; epic?: string; state?: "shipped" | "open"; size?: number | null; needs?: string[] }

/** The page's data for a list of stories. A size of null is a story nobody could size. */
export function dataOf(stories: SampleStory[], hasSizes = stories.some((story) => typeof story.size === "number")): ConstellationData {
  const place = new Map(stories.map((story, index) => [story.id, index]));
  const nodes = stories.map(({ id, cluster = "", epic, state = "open", size }): Node => ({
    id, t: `Title of ${id}`, g: state, c: cluster, ...(epic ? { e: epic, ek: epic } : {}),
    ...(size === undefined ? {} : { size: { state: size === null ? "cannot-tell" as const : "known" as const, size } }),
  }));
  const edges = stories.flatMap((story, dependent) => (story.needs ?? []).map((id): [number, number] => [place.get(id)!, dependent]));
  return { nodes, edges, projectId: "sample", ...(hasSizes ? { hasSizes } : {}) };
}

/** Islands of the given sizes: a third finished, chains of needs inside epics of up to 22, and some between islands. */
export function sampleStories(totals: number[], sizeOf: (index: number) => number | null | undefined = () => undefined): SampleStory[] {
  let index = 0;
  return totals.flatMap((total, island) => Array.from({ length: total }, (_, k): SampleStory => {
    const epic = Math.floor(k / 22), needs = [...(k % 22 > 3 ? [`i${island}s${k - 3}`] : []), ...(k % 9 === 1 && island ? [`i${(island * 7) % island}s0`] : [])];
    return { id: `i${island}s${k}`, cluster: `island-${String(island).padStart(3, "0")}`, ...(k % 7 === 6 ? {} : { epic: `i${island}e${epic}` }), state: k % 3 ? "open" : "shipped", size: sizeOf(index++), needs };
  }));
}

export const SEEDS: Seeds = { garden: "a", formations: "a" };
export const gardenOf = (data: ConstellationData) => buildGarden(data, (cluster) => cluster || "Everything");
export const layoutOf = (data: ConstellationData, seeds = SEEDS): Layout => finish(layOut(gardenOf(data), seeds));

/** 1,327 stories on 14 islands, as in the largest project. */
export const LARGE = [310, 220, 180, 140, 110, 90, 75, 60, 45, 35, 25, 18, 12, 7];
