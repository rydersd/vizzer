import { distance, hash, lerp, random, TAU, type Point3, type Random } from "../forest/numbers";
import type { Cairn, Stone } from "./model";

/** Cuts stones and stacks them: wide courses at the foot, single stones at the top. */

export interface CutStone {
  corners: Point3[];
  /** The corners around the top, whose near side shows as a line. */
  rim: number[];
  /** Lines from a top corner towards a corner of the belly, and how far down they run. */
  seams: [top: number, belly: number, length: number][];
  /** Half the width, depth and height. */
  wide: number;
  deep: number;
  tall: number;
  /** How thick the outline is at each corner, so a pen seems to have drawn it. */
  nib: number[];
}

export interface LaidStone { stone: Stone; cut: CutStone; /** The middle, from the foot of the cairn. */ at: Point3 }
/** A cairn with the most room and height a cairn of so many stones can take. */
export interface StackedCairn { cairn: Cairn; stones: LaidStone[]; height: number; foot: number }

/** A block from foot to top: corners, reach, height, and how uneven reach and height are. */
const RINGS = [[5, 0.78, -0.92, 0.08, 0.16], [7, 0.98, -0.05, 0.07, 0.5], [5, 0.74, 0.88, 0.1, 0.26]] as const;
const TILT = 0.2, SEAMS = 3;

function cutStone(wide: number, deep: number, tall: number, angle: number, next: Random): CutStone {
  const raw: Point3[] = [], rings = RINGS.map(([count, reach, height, wobble, uneven]) => {
    const first = raw.length, phase = next() * TAU;
    for (let i = 0; i < count; i += 1) {
      const turn = phase + ((i + (next() - 0.5) * 0.55) / count) * TAU, out = reach * (1 - wobble + next() * wobble * 2);
      raw.push([Math.cos(turn) * wide * out, Math.sin(turn) * deep * out, (height + (next() - 0.5) * uneven) * tall]);
    }
    return Array.from({ length: count }, (_, i) => first + i);
  });
  const cos = Math.cos(angle), sin = Math.sin(angle), slope = (TILT * tall) / wide;
  const leanX = (next() < 0.5 ? -1 : 1) * slope * (0.4 + next() * 0.6), leanY = (next() - 0.5) * slope;
  const leaning = raw.map(([x, y, z]) => z + x * leanX + y * leanY), low = Math.min(...leaning), high = Math.max(...leaning);
  // Every stone is exactly as high as it is stacked, so it touches what lies under it and carries what lies on it.
  const corners = raw.map(([x, y], i): Point3 => [x * cos - y * sin, x * sin + y * cos, lerp(-tall, tall, (leaning[i]! - low) / (high - low))]);
  const [, belly, rim] = rings as [number[], number[], number[]];
  const below = (top: number) => belly.reduce((best, i) => (distance(corners[top]!, corners[i]!) < distance(corners[top]!, corners[best]!) ? i : best));
  const start = Math.floor(next() * rim.length);
  const seams = Array.from({ length: SEAMS }, (_, i): CutStone["seams"][number] => {
    const top = rim[(start + i * 2) % rim.length]!;
    return [top, below(top), 0.5 + next() * 0.5];
  });
  return { corners, rim, seams, wide, deep, tall, nib: Array.from({ length: 11 }, () => 0.65 + next() * 0.7) };
}

/** How many stones each course has, from the foot up. */
export function courses(count: number): number[] {
  if (count <= 6) return Array<number>(count).fill(1);
  const rows = [1, 1, 1];
  let sum = 3;
  for (let row = 3; sum + row <= count; row += 1) { rows.push(row); sum += row; }
  for (let i = rows.length - 1; sum < count; i = i > 3 ? i - 1 : rows.length - 1) { rows[i]! += 1; sum += 1; }
  return rows.reverse();
}

const singleWidth = (above: number) => 6.4 + above * 1.75, courseWidth = (above: number) => 7.5 + above * 0.17;
/** Half the height a stone of a course has on average, and by how much it differs. */
const halfHeight = (above: number, single: boolean) => (single ? 4.1 + above * 0.42 : 4.5 + above * 0.1);
const UNEVEN = 0.15, WIDEST = 1.22, SHIFT = 0.25;
/** How much of its own height a stone adds: it settles a little into what it lies on. */
const SETTLED = 0.97;
const ringRadius = (count: number, width: number) => (count * width * 2 * 0.92) / TAU;

/** The room a cairn needs. It follows from the number of stones alone, so other stones change nothing around them. */
export function roomFor(count: number): { foot: number; height: number } {
  const rows = courses(count), above = rows.length - 1, lowest = rows[0]!;
  return {
    foot: lowest === 1 ? singleWidth(above) * (WIDEST + SHIFT / 2) : ringRadius(lowest, courseWidth(above)) * 1.05 + courseWidth(above) * 1.3,
    height: rows.reduce((sum, stones, row) => sum + 2 * halfHeight(above - row, stones === 1) * (1 + UNEVEN), 0),
  };
}

/** The bed is how high the cairn already is, in this many directions around it. */
const AROUND = 24;

export function stack(cairn: Cairn, salt: string): StackedCairn {
  const key = cairn.id + salt, next = random(hash(key)), rows = courses(cairn.stones.length), places: { cut: CutStone; at: Point3 }[] = [];
  // A course lies on the one below and never on its own stones, so the two are kept apart while it is laid.
  let below = Array<number>(AROUND).fill(0), bed = [...below];
  /** Lays a stone on the course below, and returns the height it lies at. */
  const settle = (angle: number, part: number, half: number): number => {
    const wide = Math.max(1, Math.round((part / TAU) * AROUND)), first = Math.round((angle / TAU) * AROUND - wide / 2);
    const under = Array.from({ length: wide }, (_, i) => (((first + i) % AROUND) + AROUND) % AROUND);
    const level = under.reduce((sum, i) => sum + below[i]!, 0) / wide;
    for (const i of under) bed[i] = level + 2 * half * SETTLED;
    return level;
  };
  rows.forEach((count, row) => {
    const above = rows.length - 1 - row, single = count === 1, width = single ? singleWidth(above) : courseWidth(above);
    const radius = single ? 0 : ringRadius(count, width);
    const shares = Array.from({ length: count }, () => 0.82 + next() * 0.4), all = shares.reduce((a, b) => a + b, 0);
    let turn = next() * TAU;
    for (const share of shares) {
      const part = (share / all) * TAU, angle = turn + part / 2, own = random(hash(key + places.length));
      turn += part;
      const wide = single ? width * share : Math.max(4.5, part * radius * 0.55);
      const deep = single ? wide * (0.74 + own() * 0.2) : width * (0.78 + own() * 0.2);
      // Uneven stones make uneven courses, so no two stones of a cairn lie equally high.
      const half = halfHeight(above, single) * (1 + (own() * 2 - 1) * UNEVEN);
      const out = single ? (own() - 0.5) * width * SHIFT : radius * (0.95 + own() * 0.1);
      const cut = cutStone(wide, deep, half, single ? own() * TAU : angle + Math.PI / 2, own);
      places.push({ cut, at: [Math.cos(angle) * out, Math.sin(angle) * out, settle(angle, part, half) + half] });
    }
    // The next course bridges the steps in this one.
    below = bed.map((level, i) => (bed[(i + AROUND - 1) % AROUND]! + 2 * level + bed[(i + 1) % AROUND]!) / 4);
    bed = [...below];
  });
  // Stories take their places from the lowest stone up, so each lies higher than what it needs.
  places.sort((a, b) => a.at[2] - b.at[2]);
  return { cairn, stones: cairn.stones.map((stone, i) => ({ stone, ...places[i]! })), ...roomFor(cairn.stones.length) };
}
