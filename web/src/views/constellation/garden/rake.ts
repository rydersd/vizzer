import { clamp, hash, lerp, random, TAU } from "../forest/numbers";
import { rimAt } from "./layout";
import type { Layout, PlacedIsland, Point, Seeds } from "./types";

/** Where the rake went: straight and still, rougher near stories that wait on others, and round every island. */

/** Lines of the rake, each a row of points in the bed's units. */
export interface Raked {
  furrows: Point[][];
  /** The part of each ring that stands for finished stories, clockwise from the island's number. */
  rings: Point[][];
  /** The rest of each ring, drawn as dots. */
  dotted: Point[][];
}

const EDGE = 23, STEP = 6, CELL = 34, RING_STEPS = 180;

/** Distance from a point to an island's outer ring, less than nothing inside it. */
export function outside(island: PlacedIsland, x: number, y: number): number {
  const dx = x - island.x, dy = y - island.y, away = Math.hypot(dx, dy);
  return away - (away > island.radius + 2 ? island.radius : rimAt(island, Math.atan2(dy, dx), island.rims.length - 1));
}

const isInside = (islands: PlacedIsland[], x: number, y: number) =>
  islands.some((island) => Math.abs(x - island.x) < island.radius + 3 && Math.abs(y - island.y) < island.radius + 3 && outside(island, x, y) < 0);

/** How rough the sand is at any point, from 0 to 1. Worked out on a coarse grid. */
function roughness({ width, height, islands }: Layout): (x: number, y: number) => number {
  const columns = Math.ceil(width / CELL) + 1, rows = Math.ceil(height / CELL) + 1, swell = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      for (const { x, y, radius, rough } of islands) {
        if (!rough) continue;
        const away = Math.max(0, Math.hypot(column * CELL - x, row * CELL - y) - radius * 0.8), place = row * columns + column;
        swell[place] = Math.max(swell[place]!, rough * Math.exp((-away * away) / 11500));
      }
    }
  }
  return (x, y) => {
    const u = clamp(x / CELL, 0, columns - 1.01), v = clamp(y / CELL, 0, rows - 1.01), column = Math.floor(u), row = Math.floor(v), place = row * columns + column;
    return lerp(
      lerp(swell[place]!, swell[place + 1]!, u - column),
      lerp(swell[place + columns]!, swell[place + columns + 1]!, u - column), v - row);
  };
}

/** One island's rings: raked as far round as its stories are finished, dotted from there on. */
function ringLines(island: PlacedIsland): Pick<Raked, "rings" | "dotted"> {
  const rings: Point[][] = [], dotted: Point[][] = [];
  for (let ring = 1; ring < island.rims.length; ring += 1) {
    const points = Array.from({ length: RING_STEPS + 1 }, (_, i): Point => {
      const angle = -Math.PI / 2 + (i / RING_STEPS) * TAU, reach = rimAt(island, angle, ring);
      return [island.x + Math.cos(angle) * reach, island.y + Math.sin(angle) * reach];
    });
    const lengths = [0];
    for (let i = 1; i <= RING_STEPS; i += 1) lengths.push(lengths[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
    const wanted = lengths[RING_STEPS]! * island.finished;
    let whole = 0;
    while (whole < RING_STEPS && lengths[whole + 1]! <= wanted + 1e-6) whole += 1;
    // The line ends exactly at the share, between two points if need be.
    const rest = whole < RING_STEPS ? (wanted - lengths[whole]!) / (lengths[whole + 1]! - lengths[whole]!) : 0;
    const end: Point[] = rest > 1e-6 ? [[lerp(points[whole]![0], points[whole + 1]![0], rest), lerp(points[whole]![1], points[whole + 1]![1], rest)]] : [];
    if (whole || end.length) rings.push([...points.slice(0, whole + 1), ...end]);
    if (whole < RING_STEPS) dotted.push([...(end.length ? end : [points[whole]!]), ...points.slice(whole + 1)]);
  }
  return { rings, dotted };
}

export function* rake(layout: Layout, seeds: Seeds): Generator<void, Raked> {
  const { width, height, gap, islands } = layout, next = random(hash(`rake ${seeds.garden}`));
  const phase = next() * TAU, wave = 58 + next() * 26, lean = (next() - 0.5) * 0.02, roughAt = roughness(layout), furrows: Point[][] = [];
  const lift = (x: number, y: number) => {
    const rough = roughAt(x, y), along = (x / wave) * TAU + phase + y * lean + Math.sin(x * 0.0061 + phase * 2) * 1.3;
    const calmer = Math.min(1, (y - 14) / 40, (height - 14 - y) / 40);
    return y + rough * Math.min(8.6, gap * 1.2) * (Math.sin(along) + 0.34 * rough * Math.sin(2 * along + 0.9)) * calmer;
  };
  let tine = 0;
  for (let y = EDGE; y < height - EDGE + 1; y += tine % 7 ? gap + 1 : gap + 3.4) {
    let line: Point[] = [], last: { x: number; inside: boolean } | null = null;
    const end = () => { if (line.length > 1) furrows.push(line); line = []; };
    for (let x = EDGE; x <= width - EDGE; x += STEP) {
      const lifted = lift(x, y), inside = isInside(islands, x, lifted);
      if (last && inside !== last.inside) {
        // Finds the shore between the two points, and stops on its outer side.
        let bed = last.inside ? x : last.x, island = last.inside ? last.x : x;
        for (let k = 0; k < 7; k += 1) {
          const middle = (bed + island) / 2;
          if (isInside(islands, middle, lift(middle, y))) island = middle;
          else bed = middle;
        }
        line.push([bed, lift(bed, y)]);
        if (inside) end();
      }
      if (!inside) line.push([x, lifted]);
      last = { x, inside };
    }
    end();
    tine += 1;
    yield;
  }
  const rings: Point[][] = [], dotted: Point[][] = [];
  for (const island of islands) {
    const lines = ringLines(island);
    rings.push(...lines.rings);
    dotted.push(...lines.dotted);
    yield;
  }
  // Two furrows follow the edge of the bed all the way round.
  for (const inset of [7, 15]) furrows.push([[inset, inset], [width - inset, inset], [width - inset, height - inset], [inset, height - inset], [inset, inset]]);
  return { furrows, rings, dotted };
}
