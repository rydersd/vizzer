import { clamp, hash, random, TAU, type Point } from "../forest/numbers";
import type { Range } from "./land";

/** Where mist is between the peaks. It means nothing, so it stays thin enough to read a stone through. Painting is elsewhere. */

/** The land is seen in layers from far to near, with a bank of mist between each two. */
export const BANKS = 5;
/** What is left of mist over a cairn, at most. */
export const OVER_CAIRN = 0.28;

export interface Cloud {
  /** Between which two layers it drifts, from the farthest. */
  bank: number;
  /** Where it starts on its way to the right, and how much of the way it makes in a second. */
  start: number;
  speed: number;
  /** Its height above the lowest ground and its width, in the land's measure. */
  z: number;
  width: number;
  shape: number;
}

/** Every land has its own weather. */
export function gather(seed: string, { width, heights }: Pick<Range, "width" | "heights">, peaks: number, shapes: number): Cloud[] {
  const next = random(hash(`weather ${seed}`)), count = clamp(Math.round(peaks / 2) + 6, 7, 16);
  const rise = heights.reduce((high, z) => Math.max(high, z), 0);
  return Array.from({ length: count }, (_, i) => ({
    bank: Math.floor(((i + 0.5) / count) * BANKS),
    start: (i * 0.618 + next() * 0.2) % 1,
    speed: 0.004 + next() * 0.005,
    z: rise * (0.2 + next() * 0.3),
    width: width * (0.2 + next() * 0.2),
    shape: i % shapes,
  }));
}

/** The strip of ground, counted from far to near, before which a bank lies. */
export const bankStrip = (bank: number, strips: number) => Math.round(((bank + 1) / (BANKS + 1)) * strips);

export interface Facing { /** Whether the strips from far to near are the land's rows or its columns, and whether the last of them is the farthest. */ byRow: boolean; down: boolean }

/** Where a cloud is now and how strong. It fades out at one side of the land and comes back at the other. */
export function whereabouts(cloud: Cloud, seconds: number, { width, depth, rows, columns }: Pick<Range, "width" | "depth" | "rows" | "columns">, { byRow, down }: Facing): { x: number; y: number; strength: number } {
  const across = (cloud.start + cloud.speed * seconds) % 1, strips = byRow ? rows : columns;
  const nearer = bankStrip(cloud.bank, strips) / strips, along = (down ? 1 - nearer : nearer) - 0.5;
  const strength = clamp(Math.min(across, 1 - across) / 0.14, 0, 1);
  // To the right of the view, whichever way the land is turned.
  return byRow
    ? { x: (across - 0.5) * (down ? 1 : -1) * width, y: along * depth, strength }
    : { x: along * width, y: (across - 0.5) * (down ? -1 : 1) * depth, strength };
}

/** From straight above there is nothing to look through. */
export const tiltStrength = (tilt: number) => clamp((1.35 - tilt) / 0.4, 0, 1);

/** How many of the banks may show: none is before the peak one is in, or over its top. */
export function banksBehind(peak: { x: number; y: number; top: number } | undefined, { width, depth, rows, columns }: Pick<Range, "width" | "depth" | "rows" | "columns">, { byRow, down }: Facing): number {
  if (!peak) return BANKS;
  const along = byRow ? peak.y / depth : peak.x / width, strips = byRow ? rows : columns;
  const far = (down ? 0.5 - along : 0.5 + along) - peak.top / (byRow ? depth : width);
  let banks = 0;
  while (banks < BANKS && bankStrip(banks, strips) / strips <= far) banks += 1;
  return banks;
}

/** A soft-edged ellipse. Mist is thin in its core and has its full strength at its rim. */
export interface Spot { x: number; y: number; wide: number; tall: number }
const CORE = 0.66;
/** The spot whose core holds all these points, with so much room around each. */
export function spotOver(points: readonly Point[], room = 0): Spot {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const [x, y] of points) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const x = (left + right) / 2, y = (top + bottom) / 2, wide = Math.max(1, (right - left) / 2), tall = Math.max(1, (bottom - top) / 2);
  const reach = points.reduce((far, [px, py]) => Math.max(far, Math.hypot((Math.abs(px - x) + room) / wide, (Math.abs(py - y) + room) / tall)), 1) / CORE;
  return { x, y, wide: wide * reach, tall: tall * reach };
}
/** How much of the mist a spot takes away: at the middle, at the end of the core, at the rim. */
export const THINNING: readonly (readonly [at: number, taken: number])[] = [[0, 1 - OVER_CAIRN], [CORE, 1 - OVER_CAIRN], [1, 0]];

/* ---- the shape of a cloud ---- */

/** The measure of a cloud's picture. */
export const PICTURE = { width: 512, height: 190 };
export interface Puff { x: number; y: number; radius: number; flat: number; thick: number }
export interface Stroke { points: Point[]; }
export interface CloudShape { puffs: Puff[]; strokes: Stroke[] }

/** A long flat foot with billows on it, and a few long strokes that give the mist an edge on bare paper. */
export function shapeCloud(which: number): CloudShape {
  const next = random(hash(`mist ${which}`)), phase = next() * TAU, { width, height } = PICTURE;
  const middle = (u: number) => height * (0.52 + Math.sin(u * 5 + phase) * 0.07), full = (u: number) => Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.7;
  const puffs = Array.from({ length: 110 }, (_, k): Puff => {
    const foot = k < 60, u = foot ? 0.1 + 0.8 * (k + next()) / 60 : 0.2 + 0.6 * next(), here = full(u);
    const radius = ((foot ? 12 + next() * 20 : 17 + next() * 22) * here) + 3;
    return { x: u * width, y: middle(u) + height * (foot ? 0.12 + (next() - 0.5) * 0.14 : -0.02 - next() * 0.2) * here, radius, flat: foot ? 2.6 : 1.35, thick: foot ? 0.62 : 0.92 };
  });
  const strokes = Array.from({ length: 7 }, (_, k): Stroke => {
    const from = 0.1 + next() * 0.45, to = Math.min(0.92, from + 0.16 + next() * 0.34), lift = ((k + 0.5) / 7 - 0.35) * height * 0.42, wave = next() * TAU;
    return { points: Array.from({ length: 41 }, (_, j): Point => { const u = from + (to - from) * j / 40; return [u * width, middle(u) + lift * full(u) + Math.sin(u * 11 + wave) * 2.5]; }) };
  });
  return { puffs, strokes };
}
