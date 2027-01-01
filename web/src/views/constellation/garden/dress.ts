import { clamp, random, TAU } from "../forest/numbers";
import { coverOf } from "./cover";
import type { Layout, PlacedStone, Point, StoneKind } from "./types";

/** Every stone's outline, colours and marks, worked out once per garden. */

type Mark = "none" | "specks" | "bands" | "ring" | "vein";
export const SORTS: Record<StoneKind, { ink: string; sand: readonly [string, string, string]; mark: Mark }> = {
  basalt: { ink: "#3b3a3a", sand: ["#4b4c4e", "#5a5a5a", "#434548"], mark: "none" },
  granite: { ink: "#9a978f", sand: ["#a09b93", "#8f8c87", "#aaa298"], mark: "specks" },
  banded: { ink: "#c3bfb4", sand: ["#b7ab99", "#a99a87", "#bfb6a8"], mark: "bands" },
  ringed: { ink: "#5d5b58", sand: ["#5f6468", "#6b6a66", "#58606a"], mark: "ring" },
  pale: { ink: "#ece9e0", sand: ["#e2dccf", "#d9d0c0", "#e9e4da"], mark: "none" },
  veined: { ink: "#7b7872", sand: ["#7d6f66", "#86786c", "#6f6a68"], mark: "vein" },
  ochre: { ink: "#aaa598", sand: ["#a88f6c", "#9c8465", "#b39b7a"], mark: "none" },
  schist: { ink: "#86847c", sand: ["#7c857c", "#70796f", "#8a9187"], mark: "bands" },
  flecked: { ink: "#dcd8cc", sand: ["#cfc6b6", "#d8cfbf", "#c4bba9"], mark: "specks" },
};

export interface Dressed {
  placed: PlacedStone;
  /** The part in sight, its edge, and the part that throws a shadow. All the same path for a whole stone. */
  body: Path2D;
  edge: Path2D;
  shade: Path2D;
  /** Where sand lies over a stone without a size: its lip as points, and the way it came from, both on the bed. */
  drift: { lip: Point[]; towards: Point } | null;
  mark: Path2D | null;
  nicks: Path2D | null;
  sand: string;
  ink: string;
  /** How its own light leans, how bright it is from 0 to 1, and how worn, coarse and strongly marked it is. */
  lean: number;
  shine: number;
  wear: number;
  coarse: number;
  vein: number;
}

const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
function blend(from: string, to: string, share: number): string {
  const other = channels(to);
  return `#${channels(from).map((value, i) => Math.round(value + (other[i]! - value) * share).toString(16).padStart(2, "0")).join("")}`;
}

/** A closed line through the middle of each side, bent by each corner, so a stone has no sharp edge. */
export function traceStone(path: Path2D, outline: Point[], x: number, y: number, reach: number, turn: number): void {
  const cos = Math.cos(turn) * reach, sin = Math.sin(turn) * reach;
  const corners = outline.map(([a, b]): Point => [x + a * cos - b * sin, y + a * sin + b * cos]);
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % corners.length]!, [cx, cy] = corners.at(i - 1)!;
    if (!i) path.moveTo((cx + ax) / 2, (cy + ay) / 2);
    path.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
  });
  path.closePath();
}

function addLine(path: Path2D, points: Point[], start = true): void {
  points.forEach(([x, y], i) => { if (i || !start) path.lineTo(x, y); else path.moveTo(x, y); });
}

function dressOne(placed: PlacedStone): Dressed {
  const { x, y, r, turn, outline, breadth, kind, tint, seed, covered } = placed, { ink, sand, mark: sort } = SORTS[kind];
  const cos = Math.cos(turn), sin = Math.sin(turn), at = (a: number, b: number): Point => [x + (a * cos - b * sin) * r, y + (a * sin + b * cos) * r];
  const whole = new Path2D();
  traceStone(whole, outline, x, y, r, turn);
  let body = whole, edge = whole, shade = whole, drift: Dressed["drift"] = null;
  if (covered) {
    const { visible, shade: rest, towards: [dx, dy] } = coverOf(outline, turn, random(seed ^ 0x2f6b));
    const onBed = (points: Point[]) => points.map(([a, b]) => at(a, b));
    if (visible) {
      const sides = onBed(visible.edge), lip = onBed(visible.lip);
      addLine(edge = new Path2D(), sides);
      body = new Path2D(edge);
      addLine(body, lip, false);
      body.closePath();
      drift = { lip, towards: [dx * cos - dy * sin, dx * sin + dy * cos] };
    }
    if (rest) {
      addLine(shade = new Path2D(), onBed(rest.edge));
      addLine(shade, onBed(rest.lip), false);
      shade.closePath();
    }
  }

  const own = random(seed ^ 0x5bd1e995), age = own();
  const dressed: Dressed = {
    placed, body, edge, shade, drift, mark: null, nicks: null,
    sand: blend(blend(sand[tint % 3]!, own() < 0.5 ? "#2a2420" : "#f4ecdc", own() * 0.2), own() < 0.5 ? "#a07a4c" : "#6c7a86", own() * 0.16),
    ink: blend(ink, own() < 0.5 ? "#17171a" : "#f3f0e8", own() * 0.16),
    lean: (own() - 0.5) * 0.5, shine: own(), wear: 0.35 + age * 0.6, coarse: 26 + own() * 34, vein: 0.6 + own() * 0.9,
  };
  if (age > 0.35) {
    const nicks = dressed.nicks = new Path2D();
    for (let i = 2 + Math.floor(own() * 4); i > 0; i -= 1) {
      const angle = own() * TAU, reach = Math.sqrt(own()) * 0.7, way = own() * TAU, long = 0.06 + own() * 0.16;
      const a = Math.cos(angle) * reach, b = Math.sin(angle) * reach * breadth;
      nicks.moveTo(...at(a, b));
      nicks.lineTo(...at(a + Math.cos(way) * long, b + Math.sin(way) * long));
    }
  }
  if (sort === "none") return dressed;
  const next = random(seed), mark = dressed.mark = new Path2D(), half = (along: number) => Math.sqrt(1 - along * along) * breadth;
  if (sort === "specks") {
    for (let i = 0; i < 15; i += 1) {
      const angle = next() * TAU, reach = Math.sqrt(next()) * 0.74, [px, py] = at(Math.cos(angle) * reach, Math.sin(angle) * reach * breadth), size = r * (0.025 + next() * 0.045);
      mark.moveTo(px + size, py);
      mark.arc(px, py, size, 0, TAU);
    }
  } else if (sort === "ring") {
    const along = -0.16 + next() * 0.3, reach = half(along) * 0.93;
    mark.moveTo(...at(along - 0.05, -reach));
    mark.quadraticCurveTo(...at(along + 0.2, 0), ...at(along, reach));
  } else {
    for (let i = 0; i < (sort === "bands" ? 4 : 2); i += 1) {
      const along = sort === "bands" ? -0.55 + i * 0.34 + next() * 0.1 : -0.4 + next() * 0.8, reach = half(along) * 0.9;
      const slant = sort === "vein" ? (next() - 0.5) * 0.9 : 0.1;
      mark.moveTo(...at(along - slant * 0.4, -reach));
      mark.quadraticCurveTo(...at(along + 0.12 + slant, (next() - 0.5) * 0.4), ...at(clamp(along + slant * 0.5, -0.8, 0.8), reach * 0.82));
    }
  }
  return dressed;
}

export function* dress(layout: Layout): Generator<void, Map<number, Dressed>> {
  const all = new Map<number, Dressed>();
  for (const placed of layout.stones.values()) {
    all.set(placed.story.index, dressOne(placed));
    yield;
  }
  return all;
}
