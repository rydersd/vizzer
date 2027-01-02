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
  /** How big the story is, from 1 to 5, or null where the project has sizes and this one is missing. */
  size?: number | null;
}

export interface Cairn {
  isEpic: boolean;
  id: string;
  title: string;
  /** In the order they are laid, the lowest first. */
  stones: Stone[];
  /** In a project with sizes: for each story, what it needs among the stories laid before it. */
  needs?: ReadonlyMap<number, readonly number[]>;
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
  /** Whether any story of the project has a size. Without one, no stone says how big its story is. */
  hasSizes: boolean;
  states: ReadonlyMap<number, LeafState>;
  /** The recorded sizes, and null for an unfinished story without one in a project that has sizes. */
  sizes: ReadonlyMap<number, number | null>;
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
  const waiting = new Map(left.map(({ index }) => [index, [] as number[]]));
  for (const [index, needed] of unmet) for (const one of needed) waiting.get(one)!.push(index);
  /** Adds all that can be reached from a story. */
  const reach = (from: number, next: (index: number) => Iterable<number>, seen = new Set<number>()): Set<number> => {
    const open = [from];
    seen.add(from);
    while (open.length) for (const index of next(open.pop()!)) if (!seen.has(index)) { seen.add(index); open.push(index); }
    return seen;
  };
  /** When every story left waits for another, some form a circle. The first story of a circle that waits for nothing else goes next. */
  const fromCircle = (): Stone => {
    const all = reach(left[0]!.index, (index) => unmet.get(index)!), seen = new Set<number>();
    let last = left[0]!.index;
    // Whatever waits for a story is seen with it. So nothing seen earlier is waited for by the last one that was still new.
    for (const index of all) if (!seen.has(index)) { last = index; reach(index, (one) => waiting.get(one)!.filter((other) => all.has(other)), seen); }
    const circle = reach(last, (index) => unmet.get(index)!);
    return left.find(({ index }) => circle.has(index))!;
  };
  while (left.length) {
    const next = left.find(({ index }) => !unmet.get(index)!.size) ?? fromCircle();
    left.splice(left.indexOf(next), 1);
    laid.push(next);
    for (const { index } of left) unmet.get(index)!.delete(next.index);
  }
  return laid;
}

/** In a circle one need has to give way, so only what is laid before a story counts. */
function laidBefore(stones: Stone[], needs: ReadonlyMap<number, readonly number[]>): ReadonlyMap<number, readonly number[]> {
  const place = new Map(stones.map(({ index }, i) => [index, i]));
  return new Map(stones.map(({ index }, i) => [index, (needs.get(index) ?? []).filter((needed) => (place.get(needed) ?? Infinity) < i)]));
}

export function buildPeaks(data: ConstellationData, peakName: (cluster: string) => string): Peaks {
  const { groves, needs, neededBy } = buildForest(data, peakName);
  const hasSizes = !!data.hasSizes, states = new Map(groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves.map(({ index, state }) => [index, state] as const))));
  // The forest divides a project the same way: a grove is a peak, a tree a cairn, and a leaf a stone.
  const peaks = groves.map(({ no, id, title, trees, total, done, needs: peakNeeds, needsElsewhere }): Peak => ({
    no, id, title, total, done, needs: peakNeeds, needsElsewhere,
    cairns: trees.map((tree) => {
      const stones = inLayingOrder(tree.leaves.map(({ index, id, title, state, size }) => ({ index, id, title, done: state === "done", ...(size === undefined ? {} : { size }) })), needs);
      return { id: tree.id, title: tree.title, isEpic: !tree.leaves.some((leaf) => leaf.id === tree.id), stones, ...(hasSizes ? { needs: laidBefore(stones, needs) } : {}) };
    }),
  }));
  let mostLeft: Peak | null = null;
  for (const peak of peaks) if (peak.total - peak.done > (mostLeft ? mostLeft.total - mostLeft.done : 0)) mostLeft = peak;
  const sizes = new Map(groves.flatMap(({ trees }) => trees.flatMap(({ leaves }) => leaves.flatMap(({ index, size }) => (size === undefined ? [] : [[index, size] as const])))));
  return { peaks, mostLeft, needs, neededBy, states, sizes, hasSizes };
}

const built = new WeakMap<ConstellationData, Peaks>();
/** The same peaks each time the view is opened in one visit, so that their drawing can be kept. */
export function peaksOf(data: ConstellationData, peakName: (cluster: string) => string): Peaks {
  const peaks = built.get(data) ?? buildPeaks(data, peakName);
  built.set(data, peaks);
  return peaks;
}
