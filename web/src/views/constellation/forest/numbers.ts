/** Seeded random numbers and the few vector helpers the forest shares. */

export type Random = () => number;
export type Point = [number, number];
export type Point3 = [number, number, number];

export const TAU = Math.PI * 2;
/** How uneven drawn lines are, from 0 (clean) to 1 (rough), unless the theme says otherwise. */
export const ROUGHNESS = 0.5;

/** The same seed always gives the same numbers from 0 to 1. */
export function random(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(text: string): number {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.codePointAt(0)!, 16777619);
  return value >>> 0;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const mix = (a: Point3, b: Point3, t: number): Point3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const add = (a: Point3, b: Point3, scale = 1): Point3 => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
export const distance = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export function unit(v: Point3): Point3 {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** The same line with points at one distance from each other. */
export function resample(points: Point[], step: number): Point[] {
  const out: Point[] = [points[0]!];
  let carry = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = points[i - 1]!;
    const [c, d] = points[i]!;
    const length = Math.hypot(c - a, d - b);
    if (!length) continue;
    for (let at = step - carry; at < length; at += step) out.push([lerp(a, c, at / length), lerp(b, d, at / length)]);
    carry = (carry + length) % step;
  }
  out.push(points.at(-1)!);
  return out;
}

/** Runs work that comes in pieces to its end, without a pause. */
export function finish<T>(work: Generator<void, T>): T {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}
