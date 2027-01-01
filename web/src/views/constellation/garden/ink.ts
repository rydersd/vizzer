import { lerp, resample, type Point, type Random } from "../forest/numbers";

/** Lines as a pen leaves them: uneven weight, a slight drift and a few breaks. */

/** Anything that takes path commands. */
export type Sink = Pick<Path2D, "moveTo" | "lineTo" | "closePath">;

export interface Hand {
  /** Chance of a break at each step. */
  breaks?: number;
  drift?: number;
  step?: number;
}

/** Adds the outline of an inked line that runs from one width to another. */
export function inkLine(sink: Sink, points: Point[], from: number, to: number, random: Random, { breaks = 0.02, drift = 0.35, step = 5 }: Hand = {}): void {
  const line = resample(points, step), last = line.length - 1;
  if (last < 1) return;
  let left: Point[] = [], right: Point[] = [], off = 0;
  const lift = () => {
    if (left.length > 1) {
      [...left, ...right.reverse()].forEach(([x, y], i) => { if (i) sink.lineTo(x, y); else sink.moveTo(x, y); });
      sink.closePath();
    }
    left = []; right = [];
  };
  line.forEach(([x, y], i) => {
    const before = line[Math.max(0, i - 1)]!, after = line[Math.min(last, i + 1)]!;
    const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1, acrossX = -(after[1] - before[1]) / length, acrossY = (after[0] - before[0]) / length;
    off = off * 0.7 + (random() - 0.5) * drift;
    const half = (lerp(from, to, i / last) * (0.55 + random() * 0.75)) / 2;
    left.push([x + acrossX * (off + half), y + acrossY * (off + half)]);
    right.push([x + acrossX * (off - half), y + acrossY * (off - half)]);
    if (random() < breaks && i > 1 && i < last - 1) lift();
  });
  lift();
}
