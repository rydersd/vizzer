import { cellX, cellY, STYLE, type Contour, type Ground } from "../forest/land";
import { clamp, hash, lerp, random, ROUGHNESS, type Point } from "../forest/numbers";
import { digTrails } from "./dig";
import type { Stop } from "./trails";

/** Mountain land from a seed: a summit for each site, with spurs and gullies below its rounded top. */

export interface Summit {
  x: number;
  y: number;
  /** How far the top reaches that carries the cairns, and how far the whole peak does. */
  top: number;
  reach: number;
  height: number;
}

export interface Range extends Ground {
  /** Contours by the strip of ground they lie in, so they can be drawn from far to near from any side. */
  byRow: Contour[][];
  byColumn: Contour[][];
}

type Noise = (x: number, y: number) => number;

function makeNoise(next: () => number): Noise {
  const table = Float32Array.from({ length: 4096 }, () => next());
  const at = (i: number, j: number) => table[(((i * 73856093) ^ (j * 19349663)) >>> 0) % 4096]!;
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j);
    return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
}

const smooth = (t: number) => { const s = clamp(t, 0, 1); return s * s * (3 - 2 * s); };
/** 1 on a ridge and 0 in a gully. */
const ridge = (value: number) => 1 - Math.abs(2 * value - 1);

/** The height of the land at any place. Each summit is exactly as high as it was asked to be. */
function shape(width: number, depth: number, summits: Summit[], noise: Noise, next: () => number): (x: number, y: number) => number {
  const scale = 5.2 / Math.hypot(width, depth), low = Math.hypot(width, depth) * 0.016, shiftX = next() * 50 + 99, shiftY = next() * 50 + 99;
  const swell = (x: number, y: number) => {
    const a = x * scale + shiftX, b = y * scale + shiftY;
    return low * (noise(a, b) + noise(a * 2.3 + 7, b * 2.3) * 0.45 + noise(a * 6, b * 6 + 3) * 0.12);
  };
  const made = summits.map((summit, i) => ({ ...summit, share: summit.top / summit.reach, turn: i * 7.3 + next() * 40, swell: swell(summit.x, summit.y) }));
  // The land settles towards its edge, but never on a top that carries cairns.
  const room = Math.min(...summits.map(({ x, y, top }) => Math.min(width / 2 - Math.abs(x), depth / 2 - Math.abs(y)) - top));
  const rim = Math.max(1, Math.min(Math.min(width, depth) * 0.075, room));
  return (x, y) => {
    let own = 0, others = 0, open = 1, ground = swell(x, y);
    for (const { x: sx, y: sy, top, reach, height, share, turn, swell: under } of made) {
      const dx = x - sx, dy = y - sy, away = Math.hypot(dx, dy);
      if (away > reach * 1.5) continue;
      // On and around a top only its own peak counts, so no neighbour's ridge lifts it. These places never overlap.
      const outside = smooth((away - top) / (reach * 0.74 - top)), here = outside < 1;
      if (here) { open = outside; ground -= under * (1 - outside); }
      const east = away ? dx / away : 1, north = away ? dy / away : 0, far = away / reach;
      const spur = ridge(noise(east * 1.5 + turn + 60 + far * 0.5, north * 1.5 + 60)) * 0.74 + ridge(noise(east * 3.6 + turn, north * 3.6 + far * 1.8 + 20)) * 0.26;
      const at = far * (1 + (0.62 - spur) * 1.15 * Math.pow(clamp((far - share * 0.3) / (1 - share * 0.3), 0, 1), 0.7));
      if (at >= 1) continue;
      const lift = height * (at < share ? 1 - 0.4 * Math.pow(at / share, 1.02) : 0.6 * Math.pow((1 - at) / (1 - share), 1.75));
      if (here) own = lift;
      else others = Math.max(others, lift);
    }
    const settled = smooth(Math.min(width / 2 - Math.abs(x), depth / 2 - Math.abs(y)) / rim);
    return Math.max(own, others * open) * settled + ground;
  };
}

/** The land as it was before there were trails. `finish` digs them and draws the contours. */
export interface Terrain { ground: Ground; finish(runs: readonly Point[][], stops: readonly Stop[]): Generator<void, Range> }

export function* makeTerrain(width: number, depth: number, seed: string, summits: Summit[]): Generator<void, Terrain> {
  const next = random(hash(`land${seed}`)), noise = makeNoise(next), heightOf = shape(width, depth, summits, noise, next);
  const columns = clamp(Math.round(width / 10), 96, 150), rows = Math.round((columns * depth) / width);
  const heights: number[] = [], sx = width / columns, sy = depth / rows;
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= columns; i += 1) heights.push(heightOf(i * sx - width / 2, j * sy - depth / 2));
    if (j % 4 === 3) yield;
  }
  const ground: Ground = { width, depth, columns, rows, heights };
  return { ground, *finish(runs, stops) {
    const lists = (length: number) => Array.from({ length }, (): Contour[] => []), range: Range = { ...ground, byRow: lists(rows), byColumn: lists(columns) };
    let highest = 0;
    for (const height of heights) highest = Math.max(highest, height);
    const gap = highest / 38, dug = yield* digTrails(range, runs, stops, gap), add = adding(range);
    yield* addContours(range, gap, noise, next, add, dug.beside);
    let count = 0;
    for (const mark of dug.marks()) { add(mark); if ((count += 1) % 500 === 0) yield; }
    return range;
  } };
}

/** Keeps a line with the strips of ground that it lies in. */
const adding = (range: Range) => (one: Contour) => {
  const row = clamp(Math.floor(((one[1] + one[4]) / 2 + range.depth / 2) / cellY(range)), 0, range.rows - 1), column = clamp(Math.floor(((one[0] + one[3]) / 2 + range.width / 2) / cellX(range)), 0, range.columns - 1);
  range.byRow[row]!.push(one);
  range.byColumn[column]!.push(one);
};

/** Contours in uneven ink. Pressure changes slowly along a line and fray quickly; both come from the place, so neighbours meet. */
function* addContours(range: Range, gap: number, noise: Noise, next: () => number, add: (one: Contour) => void, beside: (from: Point, to: Point) => [Point, Point][]): Generator<void, void> {
  const { width, depth, columns, rows, heights: z } = range, sx = cellX(range), sy = cellY(range), line = columns + 1;
  const slow = 2.2 / Math.hypot(sx, sy) / 9, fast = 0.9 / sx;
  const fray = ([x, y]: Point): Point => [
    x + (noise(x * fast + 11, y * fast + 5) - 0.5) * sx * 0.5 * ROUGHNESS, y + (noise(x * fast + 3, y * fast + 17) - 0.5) * sy * 0.5 * ROUGHNESS];
  const pen = (from: Point, to: Point, h: number, major: boolean) => {
    const points = [fray(from), fray([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), fray(to)] as const, least = major ? 0.09 : 0.2;
    for (const [[x, y], end] of [[points[0], points[1]], [points[1], points[2]]] as const) {
      const press = noise(x * slow + h * 0.7 + 20, y * slow + 20) * 0.78 + noise(x * fast * 1.9 + 2, y * fast * 1.9 + h) * 0.3 - 0.04;
      if (press < least || next() < (major ? 0.006 : 0.012)) continue;
      const style = (major ? STYLE.major : STYLE.minor) + clamp(Math.floor((press - least) * (major ? 5.6 : 6.4)), 0, 3);
      for (const [a, b] of beside([x, y], end)) add([...a, h, ...b, h, style]);
    }
  };
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const corners = [z[j * line + i]!, z[j * line + i + 1]!, z[(j + 1) * line + i + 1]!, z[(j + 1) * line + i]!];
      const xs = [i, i + 1, i + 1, i], ys = [j, j, j + 1, j + 1], top = Math.max(...corners);
      for (let level = Math.ceil(Math.min(...corners) / gap + 0.001); level * gap < top; level += 1) {
        const h = level * gap, hits: Point[] = [];
        for (let e = 0; e < 4; e += 1) {
          const g = (e + 1) % 4, a = corners[e]!, b = corners[g]!;
          if (a < h === b < h) continue;
          const t = (h - a) / (b - a);
          hits.push([lerp(xs[e]!, xs[g]!, t) * sx - width / 2, lerp(ys[e]!, ys[g]!, t) * sy - depth / 2]);
        }
        for (let k = 0; k + 1 < hits.length; k += 2) pen(hits[k]!, hits[k + 1]!, h, level % 5 === 0);
      }
    }
    if (j % 4 === 3) yield;
  }
}
