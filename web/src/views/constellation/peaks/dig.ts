import { cellX, cellY, heightAt, type Contour, type Ground } from "../forest/land";
import { clamp, hash, random, resample, type Point, type Point3 } from "../forest/numbers";
import { TRAIL, type Stop } from "./trails";

/** Digs trails into the land: a level bed a little below the old ground, with short steep banks, and the marks that show its edges. */

/** Styles of the marks along a trail: two weights of edge, and the ticks on a bank. They follow those of the contours. */
export const TRACK = { edge: 14, tick: 16 } as const;

export interface Dug {
  /** The parts of a level line beside the trails. A line stops at their edges. */
  beside(from: Point, to: Point): [Point, Point][];
  /** The worn edges of the trails, open where trails meet, and ticks up the banks they were dug from. */
  marks(): Generator<Contour, void>;
}

/** How steep a bank is, and how far below the old ground the bed lies, as a share of the step between two contours. */
const BANK = 1.25, DEPTH = 0.75;
/** How finely a trail's height is followed, and how often it is evened out. */
const STEP = 3.5, EVENED = 12;
/** Contours end this far from the middle of a trail. */
const STOPS_AT = TRAIL / 2 + 1.2;
/** Marks lie a little above the ground, so that it does not hide them. */
const LIFT = 0.3;
const CELL = 20;

/** The stretches of trail near a place, by squares of the land. */
function stretches(lines: readonly Point3[][]) {
  const cells = new Map<number, [Point3, Point3][]>(), key = (i: number, j: number) => (i + 5_000) * 10_000 + j + 5_000;
  for (const line of lines) for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1]!, b = line[i]!, at = key(Math.floor((a[0] + b[0]) / 2 / CELL), Math.floor((a[1] + b[1]) / 2 / CELL)), cell = cells.get(at);
    if (cell) cell.push([a, b]);
    else cells.set(at, [[a, b]]);
  }
  /** Whether a trail's middle is nearer than this, up to half a square. */
  return (x: number, y: number, reach: number): boolean => {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    for (let u = i - 1; u <= i + 1; u += 1) for (let v = j - 1; v <= j + 1; v += 1) {
      for (const [a, b] of cells.get(key(u, v)) ?? []) {
        const dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), ex = x - a[0] - dx * t, ey = y - a[1] - dy * t;
        if (ex * ex + ey * ey < reach * reach) return true;
      }
    }
    return false;
  };
}

/** Changes the heights of the ground. `gap` is the step between two contours. */
export function* digTrails(ground: Ground, runs: readonly Point[][], stops: readonly Stop[], gap: number): Generator<void, Dug> {
  const { width, depth, columns, rows, heights } = ground, sx = cellX(ground), sy = cellY(ground), line = columns + 1;
  const lines: Point3[][] = [];
  for (const run of runs) {
    const points = resample(run, STEP);
    let level = points.map(([x, y]) => heightAt(ground, x, y));
    for (let round = 0; round < EVENED; round += 1) level = level.map((z, i) => (i && i < level.length - 1 ? (level[i - 1]! + 2 * z + level[i + 1]!) / 4 : z));
    lines.push(points.map(([x, y], i) => [x, y, level[i]!]));
    yield;
  }

  // Each point of the grid near a trail takes the height of the nearest stretch, or of the bank beside it.
  const nearest = new Float32Array(heights.length).fill(Infinity), bed = new Float32Array(heights.length), cell = Math.max(sx, sy), reach = TRAIL / 2 + 2.6 * cell;
  for (const points of lines) {
    for (const [x, y, z] of points) {
      for (let j = Math.max(0, Math.ceil((y - reach + depth / 2) / sy)); j <= Math.min(rows, (y + reach + depth / 2) / sy); j += 1) {
        for (let i = Math.max(0, Math.ceil((x - reach + width / 2) / sx)); i <= Math.min(columns, (x + reach + width / 2) / sx); i += 1) {
          const at = j * line + i, away = Math.hypot(i * sx - width / 2 - x, j * sy - depth / 2 - y);
          if (away < nearest[at]!) { nearest[at] = away; bed[at] = z - gap * DEPTH; }
        }
      }
    }
    yield;
  }
  // Stones stand on the ground as it was.
  for (const { x, y, foot } of stops) {
    for (let j = Math.max(0, Math.ceil((y - foot - sy + depth / 2) / sy)); j <= Math.min(rows, (y + foot + sy + depth / 2) / sy); j += 1) {
      for (let i = Math.max(0, Math.ceil((x - foot - sx + width / 2) / sx)); i <= Math.min(columns, (x + foot + sx + width / 2) / sx); i += 1) {
        if (Math.hypot(i * sx - width / 2 - x, j * sy - depth / 2 - y) <= foot + 0.5 * cell) nearest[j * line + i] = Infinity;
      }
    }
  }
  nearest.forEach((away, at) => {
    if (away === Infinity) return;
    const up = Math.max(0, away - TRAIL / 2 - cell * 0.3) * BANK;
    heights[at] = clamp(heights[at]!, bed[at]! - up, bed[at]! + up);
  });
  yield;

  const isOn = stretches(lines), height = (x: number, y: number) => heightAt(ground, x, y) + LIFT;
  return {
    beside(from, to) {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]), at = (t: number): Point => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      const isOut = (t: number) => !isOn(...at(t), STOPS_AT), parts = Math.max(1, Math.ceil(length / 2)), kept: [Point, Point][] = [];
      let start = isOut(0) ? 0 : -1;
      for (let part = 1; part <= parts; part += 1) {
        const out = isOut(part / parts);
        if (out === start >= 0) continue;
        // The edge lies between this place and the last one.
        let low = (part - 1) / parts, high = part / parts;
        for (let round = 0; round < 5; round += 1) { const middle = (low + high) / 2; if (isOut(middle) === out) high = middle; else low = middle; }
        if (out) start = high;
        else { if (low > start) kept.push([at(start), at(low)]); start = -1; }
      }
      if (start >= 0 && start < 1) kept.push([at(start), at(1)]);
      return kept;
    },
    *marks() {
      for (const points of lines) {
        const next = random(hash(points[0]!.map((value) => value.toFixed(2)).join(" "))), count = points.length;
        /** The direction across the trail at one of its points. */
        const across = (i: number): Point => {
          const a = points[Math.max(0, i - 2)]!, b = points[Math.min(count - 1, i + 2)]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return [-(b[1] - a[1]) / long, (b[0] - a[0]) / long];
        };
        for (const side of [-1, 1]) {
          let before: Point3 | null = null, pause = 0, weight = 0;
          for (let i = 0; i < count; i += 1) {
            // The pen lifts now and then, and changes its weight slowly.
            if (pause) pause -= 1;
            else if (next() < 0.03) pause = 1 + Math.floor(next() * 2);
            if (next() < 0.06) weight = 1 - weight;
            const [nx, ny] = across(i), x = points[i]![0] + nx * side * TRAIL / 2, y = points[i]![1] + ny * side * TRAIL / 2;
            const now: Point3 | null = pause || isOn(x, y, TRAIL * 0.43) ? null : [x, y, height(x, y)];
            if (before && now && !isOn((before[0] + x) / 2, (before[1] + y) / 2, TRAIL * 0.43)) yield [...before, ...now, TRACK.edge + weight];
            before = now;
          }
        }
        for (let i = 2; i < count - 2; i += 2) {
          const [nx, ny] = across(i), [x, y] = points[i]!, off = TRAIL / 2 + cell, rise = heightAt(ground, x + nx * off, y + ny * off) - heightAt(ground, x - nx * off, y - ny * off);
          const side = rise > 0 ? 1 : -1, steep = Math.abs(rise) / (2 * off), from = TRAIL / 2 + 0.6, to = from + clamp(steep * 5, 2, 6) * (0.7 + next() * 0.6);
          if (steep < 0.28 || next() < 0.12) continue;
          const a: Point = [x + nx * from * side, y + ny * from * side], b: Point = [x + nx * to * side, y + ny * to * side];
          if (!isOn(...a, TRAIL * 0.43) && !isOn(...b, TRAIL * 0.6)) yield [...a, height(...a), ...b, height(...b), TRACK.tick];
        }
      }
    },
  };
}
