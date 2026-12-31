import { clamp, hash, lerp, random, resample, ROUGHNESS, TAU, type Point, type Point3 } from "./numbers";

/**
 * Land with contours and rivers, made from a seed. It knows places that need room
 * and points a river must keep away from, not what stands there.
 */

export interface Site { x: number; y: number; radius: number; /** Rivers like to pass here. */ wet: boolean }
/** A point a river keeps clear of, and by how much. */
export interface Post { x: number; y: number; clear: number }

export interface RiverPoint { x: number; y: number; z: number; /** Across the river. */ nx: number; ny: number; width: number }
export interface River { points: RiverPoint[]; joins: { river: number; point: number } | null }

/** A short line on the ground and its style, which the drawing turns into weight and tone. */
export type Contour = [x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, style: number];
/** Styles: a dot of low ground, a grove's edge, a fray, then four weights each for major and minor contours. */
export const STYLE = { low: 4, edge: 5, fray: 8, major: 6, minor: 10 } as const;

export interface BankPiece { corners: [Point3, Point3, Point3, Point3]; banks: [Point3, Point3][]; at: number; side: 0 | 1 }

export interface Ground { width: number; depth: number; columns: number; rows: number; heights: number[] }

export interface Land extends Ground {
  rise: number;
  riverWidth: number;
  /** Lines by the strip of ground they lie in, so they can be drawn from far to near from any side. */
  byRow: Contour[][];
  byColumn: Contour[][];
  rivers: River[];
  /** Pieces of water by the lowest and highest strip they touch. */
  water: { rowLow: BankPiece[][]; rowHigh: BankPiece[][]; columnLow: BankPiece[][]; columnHigh: BankPiece[][] };
}

type Noise = (x: number, y: number) => number;

const COLUMNS = 112;
/** Width and depth of one cell of the grid of heights. */
export const cellX = (ground: Ground) => ground.width / ground.columns;
export const cellY = (ground: Ground) => ground.depth / ground.rows;
const lists = <T>(length: number) => Array.from({ length }, (): T[] => []);

/** Height at any place; beyond the edge, the height of the edge. */
export function heightAt(ground: Ground, x: number, y: number): number {
  const a = clamp((x + ground.width / 2) / cellX(ground), 0, ground.columns - 0.001);
  const b = clamp((y + ground.depth / 2) / cellY(ground), 0, ground.rows - 0.001);
  const i = Math.floor(a), j = Math.floor(b), line = ground.columns + 1, z = ground.heights;
  return lerp(
    lerp(z[j * line + i]!, z[j * line + i + 1]!, a - i),
    lerp(z[(j + 1) * line + i]!, z[(j + 1) * line + i + 1]!, a - i),
    b - j,
  );
}

function makeNoise(next: () => number): Noise {
  const table = Float32Array.from({ length: 4096 }, () => next());
  const at = (i: number, j: number) => table[(((i * 73856093) ^ (j * 19349663)) >>> 0) % 4096]!;
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j);
    return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
}

/* ---- water ---- */

const wetCells = new WeakMap<River[], { size: number; cells: Map<number, RiverPoint[]> }>();
const cellKey = (x: number, y: number, size: number) => (Math.floor(x / size) + 5000) * 10000 + Math.floor(y / size) + 5000;

/** The river points whose water can reach a box, with a margin of one cell. */
function riverPointsNear(land: Pick<Land, "rivers" | "riverWidth">, west: number, south: number, east: number, north: number): RiverPoint[] {
  const size = 2 * land.riverWidth;
  let index = wetCells.get(land.rivers);
  if (!index) {
    index = { size, cells: new Map() };
    for (const river of land.rivers) {
      for (const point of river.points) {
        const key = cellKey(point.x, point.y, size), cell = index.cells.get(key);
        if (cell) cell.push(point);
        else index.cells.set(key, [point]);
      }
    }
    wetCells.set(land.rivers, index);
  }
  const near: RiverPoint[] = [];
  for (let i = Math.floor(west / size) - 1; i <= Math.floor(east / size) + 1; i += 1) {
    for (let j = Math.floor(south / size) - 1; j <= Math.floor(north / size) + 1; j += 1) {
      const cell = index.cells.get(cellKey(i * size, j * size, size));
      if (cell) near.push(...cell);
    }
  }
  return near;
}

/** Whether a place is in a river; `share` is how much of the river's width counts, 0.5 from bank to bank. */
export const isWet = (land: Pick<Land, "rivers" | "riverWidth">, x: number, y: number, share = 0.5): boolean =>
  riverPointsNear(land, x, y, x, y).some((point) => Math.hypot(point.x - x, point.y - y) < point.width * share);

/** The dry parts of a line: what is left after every stretch inside a river is taken out. */
function dryParts<P extends Point | Point3>(land: Pick<Land, "rivers" | "riverWidth">, from: P, to: P, share = 0.5): [P, P][] {
  const [x, y] = from, dx = to[0] - x, dy = to[1] - y, square = dx * dx + dy * dy;
  if (!square) return isWet(land, x, y, share) ? [] : [[from, to]];
  const wet: Point[] = [];
  for (const point of riverPointsNear(land, Math.min(x, to[0]), Math.min(y, to[1]), Math.max(x, to[0]), Math.max(y, to[1]))) {
    // Where the line enters and leaves the round piece of water at this point.
    const ax = x - point.x, ay = y - point.y, along = ax * dx + ay * dy, radius = point.width * share;
    const inside = along * along - square * (ax * ax + ay * ay - radius * radius);
    if (inside <= 0) continue;
    const enters = (-along - Math.sqrt(inside)) / square, leaves = (-along + Math.sqrt(inside)) / square;
    if (leaves > 0 && enters < 1) wet.push([enters, leaves]);
  }
  if (!wet.length) return [[from, to]];
  const at = (t: number) => from.map((v, m) => lerp(v, to[m]!, t)) as P;
  const dry: [P, P][] = [];
  let start = 0;
  for (const [enters, leaves] of wet.sort((a, b) => a[0] - b[0])) {
    if (enters > start) dry.push([at(start), at(enters)]);
    start = Math.max(start, leaves);
  }
  if (start < 1) dry.push([at(start), to]);
  return dry;
}

/** Smooths a line and keeps its ends; `from` leaves the part before it alone. */
const smooth = (line: Point[], from = 0): Point[] => line.map((point, i) => {
  if (!i || i === line.length - 1 || i <= from) return point;
  const before = line[i - 1]!, after = line[i + 1]!;
  return [(before[0] + 2 * point[0] + after[0]) / 4, (before[1] + 2 * point[1] + after[1]) / 4];
});

/**
 * Lays the rivers and cuts their beds into the heights. The first starts high, passes the
 * wettest place and leaves at a low edge. The others start near a wet place and join one before.
 */
function* layRivers(ground: Ground, rise: number, noise: Noise, sites: Site[], posts: Post[]): Generator<void, { rivers: River[]; riverWidth: number }> {
  const { width, depth, columns, rows, heights } = ground;
  const line = columns + 1, count = line * (rows + 1), sx = cellX(ground), sy = cellY(ground);
  const wide = clamp(sx * 3, 8, 62);
  const X = (n: number) => (n % line) * sx - width / 2, Y = (n: number) => Math.floor(n / line) * sy - depth / 2;
  const rim = (n: number) => Math.min(n % line, columns - (n % line), Math.floor(n / line), rows - Math.floor(n / line));
  const wetSites = sites.filter((site) => site.wet).sort((a, b) => b.radius - a.radius);
  const clear = posts.map((post) => ({ x: post.x, y: post.y, by: post.clear + wide * 0.62 + sx * 0.45 }));
  const old: Ground = { ...ground, heights: heights.slice() };
  const cost = new Float32Array(count), blocked = new Uint8Array(count);
  const rivers: River[] = [];
  const taken = new Set<number>();

  for (let n = 0; n < count; n += 1) {
    const x = X(n), y = Y(n);
    let price = 0.6 + noise((x / sx) * 0.16 + 31, (y / sx) * 0.16 + 7) * 3.2;
    for (const site of sites) if (Math.hypot(x - site.x, y - site.y) < site.radius) price += site.wet ? 0.8 : 5;
    for (const post of clear) if (Math.hypot(x - post.x, y - post.y) < post.by) { price += 70; blocked[n] = 1; }
    cost[n] = price * (0.45 + (1.5 * old.heights[n]!) / rise);
    if (n % line === columns) yield;
  }

  /** The cheapest way from one grid point to the first that fits the goal. Uphill is dear. */
  const route = (from: number, goal: (n: number) => boolean): number[] => {
    const best = new Float32Array(count).fill(1e9), back = new Int32Array(count).fill(-1);
    const heap: Point[] = [[0, from]];
    best[from] = 0;
    const swap = (a: number, b: number) => { [heap[a], heap[b]] = [heap[b]!, heap[a]!]; };
    const rise1 = (i: number) => { while (i) { const up = (i - 1) >> 1; if (heap[up]![0] <= heap[i]![0]) break; swap(up, i); i = up; } };
    const sink = () => {
      for (let i = 0; ;) {
        let k = 2 * i + 1;
        if (k >= heap.length) break;
        if (k + 1 < heap.length && heap[k + 1]![0] < heap[k]![0]) k += 1;
        if (heap[i]![0] <= heap[k]![0]) break;
        swap(k, i);
        i = k;
      }
    };
    while (heap.length) {
      const [price, n] = heap[0]!, end = heap.pop()!;
      if (heap.length) { heap[0] = end; sink(); }
      if (price > best[n]!) continue;
      if (goal(n) && n !== from) {
        const way: number[] = [];
        for (let k = n; k >= 0; k = back[k]!) way.push(k);
        return way.reverse();
      }
      const i = n % line, j = Math.floor(n / line);
      for (let a = -1; a < 2; a += 1) {
        for (let b = -1; b < 2; b += 1) {
          const u = i + a, v = j + b;
          if ((!a && !b) || u < 0 || v < 0 || u > columns || v > rows) continue;
          const m = v * line + u;
          const next = price + (Math.hypot(a, b) * (cost[n]! + cost[m]!)) / 2 + (Math.max(0, old.heights[m]! - old.heights[n]!) / sx) * 30;
          if (next < best[m]!) { best[m] = next; back[m] = n; heap.push([next, m]); rise1(heap.length - 1); }
        }
      }
    }
    return [];
  };
  const highest = (fits: (n: number) => boolean) => {
    let found = -1;
    for (let n = 0; n < count; n += 1) if (!blocked[n] && fits(n) && (found < 0 || old.heights[n]! > old.heights[found]!)) found = n;
    return found;
  };
  const near = (site: Site, share: number): (n: number) => boolean => {
    for (let reach = site.radius * share; reach < site.radius * 3; reach += sx) {
      const found = new Set<number>();
      for (let n = 0; n < count; n += 1) if (!blocked[n] && rim(n) > 3 && Math.hypot(X(n) - site.x, Y(n) - site.y) < reach) found.add(n);
      if (found.size > 5) return (n) => found.has(n);
    }
    return () => false;
  };
  const edge = Array.from({ length: count }, (_, n) => n).filter((n) => rim(n) === 0).sort((a, b) => old.heights[a]! - old.heights[b]!);
  const outlets = new Set(edge.slice(0, edge.length * 0.3));

  /** Moves a line away from the posts. Softly at first, so that it bends early instead of late. */
  const shove = (points: Point[], soft: boolean) => points.map((start, i) => {
    if (!i || i === points.length - 1) return start;
    let point = start;
    for (const { x, y, by } of clear) {
      const dx = point[0] - x, dy = point[1] - y, away = Math.hypot(dx, dy) || 1, keep = by - sx * 0.2, reach = soft ? keep * 1.7 : keep;
      if (away >= reach) continue;
      const to = soft ? keep + (away * (reach - keep)) / reach : reach;
      point = [x + (dx / away) * to, y + (dy / away) * to];
    }
    return point;
  });

  /** The nearest point of an earlier river: the first one passed within reach, else the one nearest to the end. */
  const jointFor = (points: Point[]) => {
    const search = (from: number, reach: number) => {
      let found: { river: number; point: number; i: number } | null = null, best = reach;
      const [x, y] = points[from]!;
      rivers.forEach((river, index) => river.points.forEach((point, k) => {
        const away = Math.hypot(point.x - x, point.y - y);
        if (away < best) { best = away; found = { river: index, point: k, i: from }; }
      }));
      return found as { river: number; point: number; i: number } | null;
    };
    for (let i = 3; i < points.length; i += 1) {
      const found = search(i, wide * 1.75);
      if (found) return found;
    }
    return search(points.length - 1, 1e9);
  };

  /** Ends a line on an earlier river, curving into its current. Null when too little is left of it. */
  const joinTo = (points: Point[]): { points: Point[]; joins: { river: number; point: number }; level: number } | null => {
    const joint = jointFor(points);
    if (!joint) return null;
    let cut = points.slice(0, joint.i + 1);
    if (cut.length * sx * 0.6 < wide * 3) return null;
    const other = rivers[joint.river]!.points;
    const point = Math.min(other.length - 1, joint.point + Math.round((wide * 1.9) / (sx * 0.6)));
    const meet = other[point]!, before = other[Math.max(0, point - 3)]!, length = Math.hypot(meet.x - before.x, meet.y - before.y) || 1;
    const touches = ([x, y]: Point) => other.some((q, k) => k <= point + 6 && Math.hypot(q.x - x, q.y - y) < wide * 1.7);
    while (cut.length > 8 && touches(cut.at(-1)!)) cut.pop();
    const a = cut.at(-1)!, z = cut[Math.max(0, cut.length - 4)]!, straight = Math.hypot(a[0] - z[0], a[1] - z[1]) || 1;
    const pull = Math.min(wide * 2.4, Math.hypot(meet.x - a[0], meet.y - a[1]) * 0.45);
    const c1: Point = [a[0] + ((a[0] - z[0]) / straight) * pull, a[1] + ((a[1] - z[1]) / straight) * pull];
    const c2: Point = [meet.x - ((meet.x - before.x) / length) * pull, meet.y - ((meet.y - before.y) / length) * pull];
    const end: Point = [meet.x, meet.y];
    for (let i = 1; i <= 12; i += 1) {
      const q = i / 12, u = 1 - q;
      cut.push([0, 1].map((m) => u * u * u * a[m]! + 3 * u * u * q * c1[m]! + 3 * u * q * q * c2[m]! + q * q * q * end[m]!) as Point);
    }
    cut = resample(cut, sx * 0.6);
    for (let round = 0; round < 14; round += 1) cut = smooth(cut, cut.length - 30);
    return { points: cut, joins: { river: joint.river, point }, level: meet.z };
  };

  const lay = (from: number, past: ((n: number) => boolean) | null, goal: (n: number) => boolean, narrow: number, broad: number, joins: boolean): void => {
    if (from < 0) return;
    let way = [from];
    const first = past ? route(from, past) : [];
    if (first.length) {
      way = first;
      // The second half must not run back over the first.
      const reach = (wide * 1.6) / sx, end = first.at(-1)!;
      for (const n of first) {
        for (let i = -Math.ceil(reach); i <= reach; i += 1) {
          for (let j = -Math.ceil(reach); j <= reach; j += 1) {
            const m = n + j * line + i;
            if (m >= 0 && m < count && Math.hypot((m % line) - (end % line), Math.floor(m / line) - Math.floor(end / line)) > reach * 1.5) cost[m] = cost[m]! + 45;
          }
        }
      }
    }
    const rest = route(way.at(-1)!, goal);
    if (rest.length < 2) return;
    way = [...way, ...rest.slice(1)];
    // Cut out loops.
    for (let i = 0; i < way.length; i += 1) {
      for (let j = way.length - 1; j > i + 5; j -= 1) {
        if (Math.hypot(X(way[i]!) - X(way[j]!), Y(way[i]!) - Y(way[j]!)) < wide * 1.25) { way.splice(i + 1, j - i - 1); break; }
      }
    }
    if (way.length < 7) return;
    let points = way.map((n): Point => [X(n), Y(n)]);
    for (let round = 0; round < 5; round += 1) points = smooth(points);
    points = shove(resample(points, sx * 0.6), true);
    for (let round = 0; round < 14; round += 1) points = shove(smooth(points), false);
    for (let round = 0; round < 3; round += 1) points = smooth(points);
    points = resample(points, sx * 0.6);
    const joined = joins ? joinTo(points) : null;
    if (joins && !joined) return;
    if (joined) points = joined.points;
    for (const n of way) taken.add(n);

    const last = points.length - 1, floor = joined ? joined.level : -1e9;
    let level = 1e9;
    const made = points.map(([x, y], i): RiverPoint => {
      level = Math.max(Math.min(level - rise * 0.0006, heightAt(old, x, y) - rise * 0.012), floor + (last - i) * rise * 0.0006);
      const a = points[Math.max(0, i - 2)]!, b = points[Math.min(last, i + 2)]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const start = Math.min(1, 0.1 + 0.9 * Math.sin((Math.min(1, i / 16) * Math.PI) / 2));
      return { x, y, z: level, nx: -(b[1] - a[1]) / length, ny: (b[0] - a[0]) / length, width: wide * lerp(narrow, broad, Math.pow(i / last, 0.7)) * start };
    });
    if (joined) {
      // Meet the other river at its own height, without a step.
      let left = 0;
      for (let i = last; i >= 0; i -= 1) {
        if (i < last) left += Math.hypot(made[i]!.x - made[i + 1]!.x, made[i]!.y - made[i + 1]!.y);
        made[i]!.z = Math.min(made[i]!.z, floor + Math.max(0, left - wide * 1.1) * 0.3 + left * 0.0004);
      }
    }
    rivers.push({ points: made, joins: joined?.joins ?? null });
    for (let n = 0; n < count; n += 1) {
      for (let i = 0; i < Math.min(26, made.length); i += 2) {
        if (Math.hypot(X(n) - made[i]!.x, Y(n) - made[i]!.y) < wide * 2.2) { cost[n] = cost[n]! + 45; break; }
      }
    }
  };

  const inland = (n: number) => rim(n) > rows * 0.09;
  const free = (n: number) => !sites.some((site) => Math.hypot(X(n) - site.x, Y(n) - site.y) < site.radius);
  const first = wetSites[0];
  let spring = highest((n) => inland(n) && free(n) && (!first || Math.hypot(X(n) - first.x, Y(n) - first.y) < first.radius + width * 0.3));
  if (spring < 0) spring = highest(inland);
  lay(spring, first ? near(first, 0.5) : null, (n) => outlets.has(n), 0.5, 1, false);
  yield;
  if (rivers.length) {
    for (const site of wetSites.slice(1, 5)) {
      const start = highest((n) => inland(n) && !taken.has(n) && free(n) && Math.hypot(X(n) - site.x, Y(n) - site.y) < site.radius * 1.3 + sx * 14);
      lay(start, near(site, 0.55), (n) => taken.has(n), 0.4, 0.7, true);
      yield;
    }
    if (wetSites.length < 2) {
      const main = rivers[0]!.points;
      lay(highest((n) => inland(n) && free(n) && main.every((q) => Math.hypot(q.x - X(n), q.y - Y(n)) > width * 0.2)), null, (n) => taken.has(n), 0.4, 0.7, true);
      yield;
    }
  }

  // Cut the bed: flat under the water, then banks that climb back to the old ground.
  const away = new Float32Array(count).fill(1e9), level = new Float32Array(count);
  for (const { points } of rivers) {
    for (const q of points) {
      const reach = wide * 0.5 + sx * 15;
      const i0 = Math.max(0, Math.floor((q.x - reach + width / 2) / sx)), i1 = Math.min(columns, Math.ceil((q.x + reach + width / 2) / sx));
      const j0 = Math.max(0, Math.floor((q.y - reach + depth / 2) / sy)), j1 = Math.min(rows, Math.ceil((q.y + reach + depth / 2) / sy));
      for (let j = j0; j <= j1; j += 1) {
        for (let i = i0; i <= i1; i += 1) {
          const n = j * line + i, d = Math.max(0, Math.hypot(X(n) - q.x, Y(n) - q.y) - q.width / 2 - sx * 0.55);
          if (d < away[n]! || (d === away[n] && q.z < level[n]!)) { away[n] = d; level[n] = q.z; }
        }
      }
    }
  }
  for (let n = 0; n < count; n += 1) {
    const d = away[n]!;
    if (d < 1e9) heights[n] = d === 0 ? level[n]! : Math.min(heights[n]!, level[n]! + d * 0.2 + ((d * d) / sx) * 0.055);
  }
  return { rivers, riverWidth: wide };
}

/** The rivers cut into short pieces, each with its bank, kept by the strips of ground they touch. */
export function waterPieces(land: Land): Land["water"] {
  const { width, depth, columns, rows, rivers } = land, sx = cellX(land), sy = cellY(land);
  const water: Land["water"] = { rowLow: lists(rows), rowHigh: lists(rows), columnLow: lists(columns), columnHigh: lists(columns) };
  const beside = (q: RiverPoint, k: number): Point3 => [
    clamp(q.x + q.nx * q.width * 0.5 * k, -width / 2, width / 2), clamp(q.y + q.ny * q.width * 0.5 * k, -depth / 2, depth / 2), q.z];
  const onRim = (v: Point3) => Math.abs(v[0]) >= width / 2 - 0.01 || Math.abs(v[1]) >= depth / 2 - 0.01;
  for (const { points } of rivers) {
    for (let at = 0; at + 1 < points.length; at += 1) {
      const a = points[at]!, b = points[at + 1]!;
      for (const side of [0, 1] as const) {
        const corners: BankPiece["corners"] = [beside(a, 1 - side), beside(b, 1 - side), beside(b, -side), beside(a, -side)];
        const [from, to] = side ? [corners[3], corners[2]] : [corners[0], corners[1]];
        // No bank along the edge of the land, or where a tight bend folds it back on itself.
        const folds = (to[0] - from[0]) * (b.x - a.x) + (to[1] - from[1]) * (b.y - a.y) <= 0;
        const piece: BankPiece = { corners, at, side, banks: (onRim(from) && onRim(to)) || folds ? [] : dryParts(land, from, to, 0.492) };
        const inRows = corners.map((v) => clamp(Math.floor((v[1] + depth / 2) / sy), 0, rows - 1));
        const inColumns = corners.map((v) => clamp(Math.floor((v[0] + width / 2) / sx), 0, columns - 1));
        water.rowLow[Math.min(...inRows)]!.push(piece);
        water.rowHigh[Math.max(...inRows)]!.push(piece);
        water.columnLow[Math.min(...inColumns)]!.push(piece);
        water.columnHigh[Math.max(...inColumns)]!.push(piece);
      }
    }
  }
  return water;
}

/* ---- contours ---- */

function addLine(land: Land, line: Contour): void {
  const i = clamp(Math.floor(((line[0] + line[3]) / 2 + land.width / 2) / cellX(land)), 0, land.columns - 1);
  const j = clamp(Math.floor(((line[1] + line[4]) / 2 + land.depth / 2) / cellY(land)), 0, land.rows - 1);
  land.byRow[j]!.push(line);
  land.byColumn[i]!.push(line);
}

/** Lays a short line on the ground and stops it at the banks. */
export function addDryLine(land: Land, from: Point3, to: Point3, style: number): void {
  for (const [start, end] of dryParts(land, from, to)) addLine(land, [...start, ...end, style]);
}

export function* makeLand(width: number, depth: number, seed: string, sites: Site[], posts: Post[]): Generator<void, Land> {
  const next = random(hash(`land${seed}`)), noise = makeNoise(next);
  const columns = COLUMNS, rows = Math.round((columns * depth) / width), sx = width / columns, sy = depth / rows;
  const shiftX = next() * 50 + 99, shiftY = next() * 50 + 99, turn = next() * TAU, scale = 5.2 / Math.hypot(width, depth);
  const raw = (x: number, y: number) => {
    const a = (x * Math.cos(turn) - y * Math.sin(turn)) * scale + shiftX, b = (x * Math.sin(turn) + y * Math.cos(turn)) * scale + shiftY;
    const warp = noise(a * 0.9 + 40, b * 0.9) * 0.9;
    return noise(a + warp, b) * 0.68 + noise(a * 2.1 + 7, b * 2.1 + warp) * 0.23 + noise(a * 4.6, b * 4.6 + 3) * 0.09;
  };
  const values: number[] = [];
  for (let j = 0; j <= rows; j += 1) for (let i = 0; i <= columns; i += 1) values.push(raw(i * sx - width / 2, j * sy - depth / 2));
  let low = Infinity, high = -Infinity;
  for (const value of values) { low = Math.min(low, value); high = Math.max(high, value); }
  const rise = Math.hypot(width, depth) * 0.115;
  const ground: Ground = { width, depth, columns, rows, heights: values.map((value) => Math.pow((value - low) / (high - low || 1), 1.25) * rise) };
  yield;
  const { rivers, riverWidth } = yield* layRivers(ground, rise, noise, sites, posts);
  const land: Land = {
    ...ground, rise, riverWidth, rivers, byRow: lists(rows), byColumn: lists(columns),
    water: { rowLow: [], rowHigh: [], columnLow: [], columnHigh: [] },
  };
  land.water = waterPieces(land);
  yield;

  // Pressure changes slowly along a line, fray changes quickly. Both come from the place, so neighbours meet.
  const gap = rise / 27, slow = 2.2 / Math.hypot(sx, sy) / 9, fast = 0.9 / sx;
  const fray = ([x, y]: Point): Point => [
    x + (noise(x * fast + 11, y * fast + 5) - 0.5) * sx * 0.5 * ROUGHNESS, y + (noise(x * fast + 3, y * fast + 17) - 0.5) * sy * 0.5 * ROUGHNESS];
  const roughLine = (from: Point, to: Point, h: number, major: boolean) => {
    const points = [fray(from), fray([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), fray(to)];
    for (const [[x, y], end] of [...dryParts(land, points[0]!, points[1]!), ...dryParts(land, points[1]!, points[2]!)]) {
      const press = noise(x * slow + h * 0.7 + 20, y * slow + 20) * 0.78 + noise(x * fast * 1.9 + 2, y * fast * 1.9 + h) * 0.3 - 0.04;
      if (press < (major ? 0.09 : 0.2) * ROUGHNESS || next() < (major ? 0.006 : 0.012) * ROUGHNESS) continue;
      const heavy = clamp(Math.floor((press - (major ? 0.09 : 0.2)) * (major ? 5.6 : 6.4)), 0, 3), weight = Math.round(lerp(1, heavy, ROUGHNESS));
      addLine(land, [x, y, h, end[0], end[1], h, (major ? STYLE.major : STYLE.minor) + weight]);
      if (major && weight > 1 && next() < 0.05 * ROUGHNESS) {
        const u = x + (next() - 0.5) * sx * 1.5, v = y + (next() - 0.5) * sy * 1.5;
        if (!isWet(land, u, v)) addLine(land, [u, v, h, u + sx * 0.04, v, h, STYLE.fray]);
      }
    }
  };
  const z = land.heights, line = columns + 1;
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const corners = [z[j * line + i]!, z[j * line + i + 1]!, z[(j + 1) * line + i + 1]!, z[(j + 1) * line + i]!];
      const xs = [i, i + 1, i + 1, i], ys = [j, j, j + 1, j + 1], highest = Math.max(...corners);
      for (let level = Math.ceil(Math.min(...corners) / gap + 0.001); level * gap < highest; level += 1) {
        const h = level * gap, hits: Point[] = [];
        for (let e = 0; e < 4; e += 1) {
          const g = (e + 1) % 4, a = corners[e]!, b = corners[g]!;
          if (a < h === b < h) continue;
          const t = (h - a) / (b - a);
          hits.push([lerp(xs[e]!, xs[g]!, t) * sx - width / 2, lerp(ys[e]!, ys[g]!, t) * sy - depth / 2]);
        }
        for (let k = 0; k + 1 < hits.length; k += 2) {
          const a = hits[k]!, b = hits[k + 1]!;
          if (level > 4) { roughLine(a, b, h, level % 5 === 0); continue; }
          // The lowest ground is dotted.
          const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
          if (!isWet(land, x, y, 0.53)) addLine(land, [x, y, h, x + (b[0] - a[0]) * 0.04, y + (b[1] - a[1]) * 0.04, h, STYLE.low]);
        }
      }
    }
    if (j % 8 === 7) yield;
  }
  return land;
}
