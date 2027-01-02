import { heightAt } from "../forest/land";
import { add, clamp, hash, random, TAU, type Point3, type Random } from "../forest/numbers";
import { laySized, stack, type LaidStone, type StackedCairn } from "./cairn";
import { makeTerrain, type Range } from "./land";
import type { Peak, Peaks } from "./model";
import { CLEAR, findTrails, type Trails } from "./trails";

/** Stacks a project's cairns, gives each peak its place, and raises the land under them. */

export interface Seeds { land: string; stones: string }
export interface StandingCairn extends StackedCairn { /** The peak's place in the list. */ peak: number; x: number; y: number; z: number }
export interface RaisedPeak { peak: Peak; x: number; y: number; z: number; /** How far its top reaches. */ top: number; height: number }
export interface Raised { land: Range; peaks: RaisedPeak[]; cairns: StandingCairn[]; trails: Trails; /** Each story's stone, by the story's place in the page's list. */ stones: ReadonlyMap<number, { cairn: StandingCairn; laid: LaidStone }> }

/** The land is this much wider than deep. */
const SHAPE = 1.2;
/** How close two peaks stand, as a share of both their reaches. */
const CLOSE = 0.74;

/** Between two cairns a trail fits, with a little room to find it. */
const PASS = 2 * CLEAR + 2;

export const heightFor = (stories: number) => 46 + 27 * Math.sqrt(stories);

interface Site { peak: Peak; cairns: { stacked: StackedCairn; x: number; y: number }[]; top: number; reach: number; x: number; y: number }

/** The largest cairn on the summit, the others around it, each as near as its room allows. */
function* settle(peak: Peak, stacked: StackedCairn[]): Generator<void, Site> {
  const next = random(hash(`${peak.id}cairns`)), cairns: Site["cairns"] = [];
  const bySize = [...stacked].sort((a, b) => b.stones.length - a.stones.length || (a.cairn.id < b.cairn.id ? -1 : 1));
  for (const one of bySize) {
    const start = next() * TAU;
    let x = 0, y = 0;
    for (let step = 0; cairns.some((other) => Math.hypot(other.x - x, other.y - y) <= (other.stacked.foot + one.foot) * 1.15 + PASS); step += 1) {
      x = Math.cos(start + step * 0.55) * step * 1.5;
      y = Math.sin(start + step * 0.55) * step * 1.5;
    }
    cairns.push({ stacked: one, x, y });
    yield;
  }
  const top = Math.max(...cairns.map(({ x, y, stacked: { foot } }) => Math.hypot(x, y) + foot)) + 9;
  return { peak, cairns, top, reach: top * 1.55 + 30 + heightFor(peak.total) * 0.3, x: 0, y: 0 };
}

/** Finds a place for every peak, on land that grows until all of them fit. */
function* placePeaks(sites: Site[], next: Random): Generator<void, { width: number; depth: number }> {
  const area = sites.reduce((sum, { reach }) => sum + Math.PI * reach ** 2, 0);
  for (let depth = Math.sqrt(area / 1.12 / SHAPE); ; depth *= 1.04) {
    const width = depth * SHAPE;
    for (const site of sites) {
      site.x = (next() - 0.5) * (width - 2 * site.reach);
      site.y = (next() - 0.5) * (depth - 2 * site.reach);
    }
    for (let round = 0; round < 700; round += 1) {
      let fits = true;
      for (let i = 0; i < sites.length; i += 1) {
        for (let j = i + 1; j < sites.length; j += 1) {
          const a = sites[i]!, b = sites[j]!, dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1;
          const away = Math.hypot(dx, dy), wanted = (a.reach + b.reach) * CLOSE;
          if (away >= wanted) continue;
          if (wanted - away >= 1) fits = false;
          const push = ((wanted - away) / away) * 0.5;
          a.x -= dx * push; a.y -= dy * push;
          b.x += dx * push; b.y += dy * push;
        }
      }
      for (const site of sites) {
        const edge = site.reach * 0.86, x = Math.max(0, width / 2 - edge), y = Math.max(0, depth / 2 - edge);
        // Too large for the land as it is, or pushed over its edge: the land has to grow.
        if (edge > depth / 2 || Math.abs(site.x) > x + 1 || Math.abs(site.y) > y + 1) fits = false;
        site.x = clamp(site.x, -x, x);
        site.y = clamp(site.y, -y, y);
      }
      if (fits) return { width, depth };
      if (round % 10 === 9) yield;
    }
  }
}

export function* raise({ peaks }: Peaks, seeds: Seeds): Generator<void, Raised> {
  const sites: Site[] = [];
  for (const peak of peaks) {
    const stacked: StackedCairn[] = [];
    for (const cairn of peak.cairns) {
      stacked.push(cairn.needs ? yield* laySized(cairn, peak.id + seeds.stones) : stack(cairn, peak.id + seeds.stones));
      yield;
    }
    sites.push(yield* settle(peak, stacked));
  }
  const { width, depth } = yield* placePeaks(sites, random(hash(`sites${seeds.land}`)));
  const terrain = yield* makeTerrain(width, depth, seeds.land, sites.map(({ x, y, top, reach, peak }) => ({ x, y, top, reach, height: heightFor(peak.total) })));
  const stops = sites.map((site) => site.cairns.map(({ stacked: { foot, stones }, x, y }, i) => ({ x: site.x + x, y: site.y + y, foot, isGoal: !i || stones.length > 1 })));
  const trails = yield* findTrails(terrain.ground, stops, peaks.flatMap(({ needs }, from) => needs.map(({ grove }) => [from, grove] as const)));
  const land = yield* terrain.finish(trails.runs, stops.flat());
  const cairns = sites.flatMap((site, peak) => site.cairns.map(({ stacked, x: dx, y: dy }): StandingCairn => {
    const x = site.x + dx, y = site.y + dy, middle = heightAt(land, x, y);
    // On a slope the foot sinks in a little on the high side, so that it does not hang on the low one.
    const lowest = Math.min(middle, ...Array.from({ length: 8 }, (_, i) => heightAt(land, x + Math.cos((i * TAU) / 8) * stacked.foot * 0.7, y + Math.sin((i * TAU) / 8) * stacked.foot * 0.7)));
    return { ...stacked, peak, x, y, z: middle * 0.65 + lowest * 0.35 };
  }));
  return {
    land, cairns, trails,
    stones: new Map(cairns.flatMap((cairn) => cairn.stones.map((laid) => [laid.stone.index, { cairn, laid }] as const))),
    peaks: sites.map(({ peak, x, y, top }) => ({ peak, x, y, top, z: heightAt(land, x, y), height: heightFor(peak.total) })),
  };
}

/** The middle of a laid stone, in the same coordinates as its drawn corners. */
export const stoneMiddle = (cairn: StandingCairn, laid: LaidStone): Point3 => add([cairn.x, cairn.y, cairn.z], laid.at);

/** Where a story lies on the land, if it has a stone. */
export function stonePlace({ stones }: Raised, story: number): Point3 | null {
  const found = stones.get(story);
  return found ? stoneMiddle(found.cairn, found.laid) : null;
}
