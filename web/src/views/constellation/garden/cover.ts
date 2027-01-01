import { lerp, TAU, type Random } from "../forest/numbers";
import type { Point } from "./types";

/** Sand drifted over about a third of a stone. All in the stone's own measure: a circle of radius 1, before it is turned. */

/** The part left in sight: its edge, and the lip of the sand from the end of that edge back to its start. */
export interface Visible { edge: Point[]; lip: Point[] }
export interface Cover {
  visible: Visible | null;
  /** A smaller part, which is all that throws a shadow. */
  shade: Visible | null;
  /** The way the sand came from. */
  towards: Point;
}

/** The wind has one direction on the bed, give or take. */
const WIND = 2.5;
const BETWEEN = 6, LIP_STEPS = 14;

/** The rounded outline as it is drawn: through the middle of each side, bent by each corner. */
export function rounded(corners: Point[]): Point[] {
  const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return corners.flatMap((corner, i) => {
    const from = middle(corners.at(i - 1)!, corner), to = middle(corner, corners[(i + 1) % corners.length]!);
    return Array.from({ length: BETWEEN }, (_, k): Point => {
      const t = k / BETWEEN, rest = 1 - t;
      return [0, 1].map((axis) => rest * rest * from[axis]! + 2 * rest * t * corner[axis]! + t * t * to[axis]!) as Point;
    });
  });
}

export function coverOf(corners: Point[], turn: number, random: Random): Cover {
  const angle = WIND + (random() - 0.5) * 0.9 - turn, dx = Math.cos(angle), dy = Math.sin(angle);
  const outline = rounded(corners), far = Math.max(...corners.map(([x, y]) => x * dx + y * dy));
  const first = random() * TAU, second = random() * TAU;
  const lipAt = (across: number) => far * 0.4 - across * across * 0.3 + Math.sin(across * 3 + first) * 0.035 + Math.sin(across * 8 + second) * 0.012;
  const across = ([x, y]: Point) => y * dx - x * dy;
  const cut = (back: number): Visible | null => {
    const isShown = (point: Point) => point[0] * dx + point[1] * dy < lipAt(across(point)) - back;
    const start = outline.findIndex((point, i) => isShown(point) && !isShown(outline.at(i - 1)!));
    if (start < 0) return null;
    const edge: Point[] = [];
    for (let i = start; edge.length < outline.length && isShown(outline[i % outline.length]!); i += 1) edge.push(outline[i % outline.length]!);
    const from = across(edge.at(-1)!), to = across(edge[0]!);
    const lip = Array.from({ length: LIP_STEPS + 1 }, (_, i): Point => {
      const side = lerp(from, to, i / LIP_STEPS), ahead = lipAt(side) - back;
      return [ahead * dx - side * dy, ahead * dy + side * dx];
    });
    return { edge, lip };
  };
  return { visible: cut(0), shade: cut(0.3), towards: [dx, dy] };
}
