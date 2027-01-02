import { buildForest, type GroveNeed, type LeafState } from "../forest/model";
import type { StoryLinks } from "../land-links";
import type { ConstellationData } from "../model";

/** A project as mountains: clusters are peaks, epics are cairns, stories are stones. */

export interface Stone {
  /** The story's place in the page's node list. */
  index: number;
  id: string;
  title: string;
  done: boolean;
}

export interface Cairn {
  isEpic: boolean;
  id: string;
  title: string;
  /** In the order they are laid, the lowest first. */
  stones: Stone[];
}

export interface Peak {
  no: number;
  id: string;
  title: string;
  cairns: Cairn[];
  needs: GroveNeed[];
  needsElsewhere: string[];
  total: number;
  done: number;
}

export interface Peaks extends StoryLinks {
  states: ReadonlyMap<number, LeafState>;
  peaks: Peak[];
  /** The peak with the most unfinished stories, or null when everything is finished. */
  mostLeft: Peak | null;
}

const goesBefore = (a: Stone, b: Stone) => Number(b.done) - Number(a.done) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Lays what a story needs before the story; where that leaves a choice, finished stories first and then by id. */
function inLayingOrder(stones: Stone[], needs: ReadonlyMap<number, readonly number[]>): Stone[] {
  const left = [...stones].sort(goesBefore), here = new Map(left.map((stone) => [stone.index, stone]));
  const unmet = new Map(left.map(({ index }) => [index, new Set((needs.get(index) ?? []).filter((needed) => needed !== index && here.has(needed)))]));
  const laid: Stone[] = [];
  /** When every story left waits for another, some form a circle. The first of those goes next. */
  const fromCircle = (): Stone => {
    const path: Stone[] = [];
    let at = left[0]!;
    while (!path.includes(at)) {
      path.push(at);
      at = [...unmet.get(at.index)!].map((index) => here.get(index)!).sort(goesBefore)[0]!;
    }
    return path.slice(path.indexOf(at)).sort(goesBefore)[0]!;
  };
  while (left.length) {
    const next = left.find(({ index }) => !unmet.get(index)!.size) ?? fromCircle();
    left.splice(left.indexOf(next), 1);
    laid.push(next);
    for (const { index } of left) unmet.get(index)!.delete(next.index);
  }
  return laid;
}

export function buildPeaks(data: ConstellationData, peakName: (cluster: string) => string): Peaks {
  const { groves, needs, neededBy } = buildForest(data, peakName);
  const states = new Map(groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves.map(({ index, state }) => [index, state] as const))));
  // The forest divides a project the same way: a grove is a peak, a tree a cairn, and a leaf a stone.
  const peaks = groves.map(({ no, id, title, trees, total, done, needs: peakNeeds, needsElsewhere }): Peak => ({
    no, id, title, total, done, needs: peakNeeds, needsElsewhere,
    cairns: trees.map((tree) => ({
      id: tree.id, title: tree.title, isEpic: !tree.leaves.some((leaf) => leaf.id === tree.id),
      stones: inLayingOrder(tree.leaves.map((leaf) => ({ index: leaf.index, id: leaf.id, title: leaf.title, done: leaf.state === "done" })), needs),
    })),
  }));
  let mostLeft: Peak | null = null;
  for (const peak of peaks) if (peak.total - peak.done > (mostLeft ? mostLeft.total - mostLeft.done : 0)) mostLeft = peak;
  return { peaks, mostLeft, needs, neededBy, states };
}

const built = new WeakMap<ConstellationData, Peaks>();
/** The same peaks each time the view is opened in one visit, so that their drawing can be kept. */
export function peaksOf(data: ConstellationData, peakName: (cluster: string) => string): Peaks {
  const peaks = built.get(data) ?? buildPeaks(data, peakName);
  built.set(data, peaks);
  return peaks;
}
