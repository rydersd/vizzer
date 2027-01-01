import { TAU, type Random } from "../forest/numbers";
import type { Point, Stone, StoneKind } from "./types";

/** Water-worn stones, seen from above. Their look is chance and says nothing about a story. */

export const KINDS: readonly StoneKind[] = ["basalt", "granite", "banded", "ringed", "pale", "veined", "ochre", "schist", "flecked"];

const CORNERS = 15;

/**
 * No two alike: long or chunky, one end heavier, dented and swollen at random, and about half have sides worn flat.
 * The corners lie in a circle of radius 1.
 */
export function wear(random: Random): { outline: Point[]; breadth: number } {
  const phase = random() * TAU, long = random();
  const breadth = long < 0.2 ? 0.56 + random() * 0.1 : long < 0.75 ? 0.68 + random() * 0.16 : 0.84 + random() * 0.13;
  const egg = (random() - 0.5) * 0.34;
  const swells = [2, 3, 4, 5].map((times) => ({ times, at: random() * TAU, by: ((random() - 0.35) * 0.2) / times }));
  const flats = Array.from({ length: random() < 0.5 ? 0 : random() < 0.6 ? 1 : 2 }, () => ({ at: random() * TAU, reach: 0.74 + random() * 0.14 }));
  const raw = Array.from({ length: CORNERS }, (_, i): Point => {
    const angle = ((i + (random() - 0.5) * 0.45) / CORNERS) * TAU;
    let reach = 1 + egg * Math.cos(angle) + (random() - 0.5) * 0.055;
    for (const { times, at, by } of swells) reach += Math.cos(times * angle + at) * by;
    for (const flat of flats) {
      const facing = Math.cos(angle - flat.at);
      if (facing > 0) reach = Math.min(reach, flat.reach / facing);
    }
    return [Math.cos(angle) * reach, Math.sin(angle) * reach * breadth];
  });
  const lean = { cos: Math.cos(phase * 0.04), sin: Math.sin(phase * 0.04) };
  const farthest = Math.max(...raw.map(([x, y]) => Math.hypot(x, y)));
  return {
    outline: raw.map(([x, y]) => [(x * lean.cos - y * lean.sin) / farthest, (x * lean.sin + y * lean.cos) / farthest]),
    breadth: Math.max(...raw.map(([, y]) => Math.abs(y))) / farthest,
  };
}

/** The five sizes every view shares, as a reach. A missing one takes the room of a 3. */
const STEPS = [0.64, 0.84, 1.06, 1.42, 2.02] as const;

const areaOf = (outline: Point[]) => Math.abs(outline.reduce((sum, [x, y], i) => {
  const [nextX, nextY] = outline[(i + 1) % outline.length]!;
  return sum + x * nextY - nextX * y;
}, 0)) / 2;
/** About what a stone of middling shape covers in a circle of radius 1. */
const USUAL_AREA = 2.05;

/** How far a stone reaches, so that equal sizes cover equal areas however long or round the stone is. */
export const reachOf = (size: number | null, outline: Point[]) => STEPS[(size ?? 3) - 1]! * Math.sqrt(USUAL_AREA / areaOf(outline));

/** The square of a usual stone's reach: how much room a size takes, whatever the stone looks like. */
export const roomOf = (size: number | null) => STEPS[(size ?? 3) - 1]! ** 2;

/** Sand lies over part of a stone whose size nobody can know yet. Finished stories are not estimated, so they stay whole. */
export const isCovered = (stone: Stone, sized: boolean) => sized && stone.size === null && stone.state !== "done";
