import { project, type Camera, type Projection, type Size } from "./camera";
import type { Land, River, RiverPoint } from "./land";
import { clamp, hash, lerp, random, TAU, type Random } from "./numbers";

const GAP = 12, LIMIT = 1500, MARGIN = 3.4;

interface Reach extends RiverPoint {
  readonly along: number;
  // The projected banks, inset where there is room for a dot.
  lx: number; ly: number; rx: number; ry: number;
  ax: number; ay: number; bx: number; by: number;
  speed: number; half: number;
}
interface Eddy {
  readonly along: number;
  readonly across: number;
  readonly length: number;
  readonly width: number;
  readonly riverWidth: number;
  readonly force: number;
  readonly phase: number;
}
export interface WaterDot {
  readonly river: number;
  along: number;
  /** Fraction of the usable half-width, from -1 to 1. */
  across: number;
  x: number;
  y: number;
  radius: number;
}
interface Dot extends WaterDot {
  segment: number;
  on: number;
  own: number;
  big: number;
  phase: number;
  gone: boolean;
  mx: number; my: number;
}
interface Anchor { along: number; across: number; x: number; y: number; segment: number }
export interface Stream {
  readonly index: number;
  readonly points: Reach[];
  readonly length: number;
  readonly mean: number;
  readonly wide: number;
  readonly eddies: Eddy[];
  readonly joins: River["joins"];
  readonly roll: Random;
  strips: Strip[];
  scan: number;
  dots: Dot[];
}
export interface Water {
  readonly land: Land;
  readonly rivers: Stream[];
  gap: number;
  time: number;
  camera?: Camera;
  size?: Size;
}

const known = new WeakMap<Land, Water>();

function readRiver(land: Land, river: River, index: number): Stream {
  let along = 0;
  const points = river.points.map((point, i): Reach => {
    const before = river.points[i - 1];
    if (before) along += Math.hypot(point.x - before.x, point.y - before.y);
    return { ...point, along, lx: 0, ly: 0, rx: 0, ry: 0, ax: 0, ay: 0, bx: 0, by: 0, speed: 0, half: 0 };
  });
  const seed = hash(points.map(({ x, y, z }) => `${x}/${y}/${z}`).join(";"));
  const mean = points.reduce((sum, point) => sum + point.width, 0) / points.length;
  return { index, points, length: along, mean, wide: land.riverWidth, eddies: [], joins: river.joins, roll: random(seed), strips: [], scan: 0, dots: [] };
}

function readEddies(river: Stream, rivers: readonly Stream[]): void {
  const { points, wide, length, roll, eddies } = river;
  const add = (i: number, side: number, force: number, joined = false) => {
    const point = points[clamp(i, 0, points.length - 1)]!;
    if (!joined && (point.width < wide * 0.35 || point.along < wide || length - point.along < wide * 1.2 ||
      eddies.some((eddy) => Math.abs(eddy.along - point.along) < wide * 1.7))) return;
    eddies.push({
      along: point.along, across: side * point.width * (0.21 + roll() * 0.06),
      length: point.width * (0.42 + roll() * 0.16), width: point.width * (0.13 + roll() * 0.05),
      riverWidth: point.width, force: force * side, phase: roll() * TAU,
    });
  };
  for (const side of rivers) {
    if (side.joins?.river !== river.index) continue;
    const i = side.joins.point, point = points[i]!, before = side.points[Math.max(0, side.points.length - 14)]!;
    const bank = Math.sign((before.x - point.x) * point.nx + (before.y - point.y) * point.ny) || 1;
    const below = points.findIndex((spot) => spot.along >= point.along + wide * 0.8);
    add(below < 0 ? points.length - 1 : below, bank, 2.5, true);
  }
  const bend = (i: number) => {
    const before = points[Math.max(0, i - 6)]!, after = points[Math.min(points.length - 1, i + 6)]!;
    return before.nx * after.ny - before.ny * after.nx;
  };
  const bends = points.map((_, i) => ({ i, turn: bend(i) })).sort((first, second) => Math.abs(second.turn) - Math.abs(first.turn));
  for (const { i, turn } of bends) if (Math.abs(turn) > 0.22) add(i + 5, Math.sign(turn), 2.4);
  for (let i = 0; i < length / wide / 5; i += 1) add(Math.floor(roll() * points.length), roll() < 0.5 ? -1 : 1, 2.2);
  eddies.sort((first, second) => first.along - second.along);
}

export function waterOf(land: Land): Water {
  let water = known.get(land);
  if (!water) {
    const rivers = land.rivers.map((river, index) => readRiver(land, river, index));
    for (const river of rivers) readEddies(river, rivers);
    water = { land, rivers, gap: GAP, time: 0 };
    known.set(land, water);
  }
  return water;
}

/** The flow in land units per second. Across is a distance from the middle, in land units. */
export function current(river: Stream, along: number, across: number, time: number, width = river.points[segmentAt(river, along)]!.width): { along: number; across: number } {
  const speed = river.wide * 0.2 * clamp(river.mean / width, 0.5, 2);
  const middle = Math.max(0, 1 - (across / (width * 0.5)) ** 2);
  let forward = speed * (0.5 + 0.6 * middle);
  let sideways = speed * 0.3 * middle * (Math.sin(along / river.mean * 1.1 - time * 0.5 + river.mean) + 0.6 * Math.sin(along / river.mean * 2.7 + time * 0.31));
  for (const eddy of river.eddies) {
    const distance = along - eddy.along;
    if (distance > eddy.length * 3.2 || distance < -eddy.length * 3.2) continue;
    const offset = across - eddy.across;
    const force = eddy.force * (1 + 0.25 * Math.sin(time * 0.43 + eddy.phase)) * speed *
      Math.exp(-0.5 * ((distance / eddy.length) ** 2 + (offset / eddy.width) ** 2));
    forward -= force * offset / eddy.width;
    sideways += force * distance / eddy.length;
  }
  return { along: forward, across: sideways };
}

function seeRiver(land: Land, stream: Stream, view: Projection): void {
  const { points } = stream;
  const xx = view.x(1, 0) - view.x(0, 0), xy = view.x(0, 1) - view.x(0, 0);
  const yx = view.y(1, 0, 0) - view.y(0, 0, 0), yy = view.y(0, 1, 0) - view.y(0, 0, 0), yz = view.y(0, 0, 1) - view.y(0, 0, 0);
  const ox = view.x(0, 0), oy = view.y(0, 0, 0), w = land.width / 2, h = land.depth / 2;
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i]!;
    const before = points[Math.max(0, i - 1)]!, after = points[Math.min(points.length - 1, i + 1)]!;
    const distance = after.along - before.along || 1;
    const dx = after.x - before.x, dy = after.y - before.y;
    point.ax = (xx * dx + xy * dy) / distance;
    point.ay = (yx * dx + yy * dy + yz * (after.z - before.z)) / distance;
    point.bx = xx * point.nx + xy * point.ny;
    point.by = yx * point.nx + yy * point.ny;
    point.speed = Math.hypot(point.ax, point.ay) || 0.01;
    const across = Math.max(0.02, Math.abs(point.ax * point.by - point.ay * point.bx) / point.speed);
    point.half = Math.max(point.width * 0.02, point.width * 0.5 - MARGIN / across);
    const nx = point.nx * point.half, ny = point.ny * point.half;
    const lx = clamp(point.x - nx, -w, w), ly = clamp(point.y - ny, -h, h);
    const rx = clamp(point.x + nx, -w, w), ry = clamp(point.y + ny, -h, h);
    const z = oy + yz * point.z;
    point.lx = ox + xx * lx + xy * ly; point.ly = z + yx * lx + yy * ly;
    point.rx = ox + xx * rx + xy * ry; point.ry = z + yx * rx + yy * ry;
  }
}

function segmentAt(stream: Stream, along: number, hint = 0): number {
  const { points } = stream;
  if (points[hint]!.along <= along && points[hint + 1]!.along >= along) return hint;
  let low = 0, high = points.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (points[mid]!.along <= along) low = mid;
    else high = mid;
  }
  return low;
}

function lay(stream: Stream, dot: Anchor): void {
  dot.segment = segmentAt(stream, dot.along, dot.segment);
  const before = stream.points[dot.segment]!, after = stream.points[dot.segment + 1]!;
  const share = clamp((dot.along - before.along) / (after.along - before.along || 1), 0, 1), across = (dot.across + 1) / 2;
  dot.x = lerp(lerp(before.lx, after.lx, share), lerp(before.rx, after.rx, share), across);
  dot.y = lerp(lerp(before.ly, after.ly, share), lerp(before.ry, after.ry, share), across);
}

interface Corner { x: number; y: number; share: number }
/** Clips a projected strip to the sheet, keeping the fraction along its length. */
function clip(corners: Corner[], size: Size): Corner[] {
  for (const [axis, bound, sign] of [["x", 0, 1], ["x", size.width, -1], ["y", 0, 1], ["y", size.height, -1]] as const) {
    const next: Corner[] = [];
    for (let i = 0; i < corners.length; i += 1) {
      const before = corners[i]!, after = corners[(i + 1) % corners.length]!;
      const from = (before[axis] - bound) * sign, to = (after[axis] - bound) * sign;
      if (from >= 0) next.push(before);
      if ((from < 0) !== (to < 0)) {
        const fraction = from / (from - to);
        next.push({ x: lerp(before.x, after.x, fraction), y: lerp(before.y, after.y, fraction), share: lerp(before.share, after.share, fraction) });
      }
    }
    corners = next;
    if (!corners.length) break;
  }
  return corners;
}

interface Strip { segment: number; start: number; end: number; length: number }
const isVisible = (dot: Anchor, size: Size) => dot.x >= 0 && dot.y >= 0 && dot.x < size.width && dot.y < size.height;

/** Collect visible strips and estimate their area without sampling any dots. */
function visibleStrips(stream: Stream, size: Size): number {
  const strips = stream.strips;
  strips.length = 0;
  let area = 0;
  for (let i = 0; i < stream.points.length - 1; i += 1) {
    const a = stream.points[i]!, b = stream.points[i + 1]!;
    const left = Math.min(a.lx, a.rx, b.lx, b.rx), right = Math.max(a.lx, a.rx, b.lx, b.rx);
    const top = Math.min(a.ly, a.ry, b.ly, b.ry), bottom = Math.max(a.ly, a.ry, b.ly, b.ry);
    if (right < 0 || left >= size.width || bottom < 0 || top >= size.height) continue;
    let start = 0, end = 1;
    if (left >= 0 && right < size.width && top >= 0 && bottom < size.height) {
      area += Math.abs((b.rx - a.lx) * (b.ly - a.ry) - (b.ry - a.ly) * (b.lx - a.rx)) / 2;
    } else {
      const polygon = clip([
        { x: a.lx, y: a.ly, share: 0 }, { x: a.rx, y: a.ry, share: 0 },
        { x: b.rx, y: b.ry, share: 1 }, { x: b.lx, y: b.ly, share: 1 },
      ], size);
      if (!polygon.length) continue;
      start = 1; end = 0;
      let twice = 0;
      for (let j = 0; j < polygon.length; j += 1) {
        const p = polygon[j]!, q = polygon[(j + 1) % polygon.length]!;
        start = Math.min(start, p.share); end = Math.max(end, p.share);
        twice += p.x * q.y - p.y * q.x;
      }
      area += Math.abs(twice) / 2;
    }
    strips.push({ segment: i, start, end, length: Math.max(Math.hypot(b.lx - a.lx, b.ly - a.ly), Math.hypot(b.rx - a.rx, b.ry - a.ry)) });
  }
  return area;
}

/** Local screen-space lookup, independent of the layout of the candidates. */
class Neighbours {
  private readonly cells = new Map<number, Dot[]>();
  private readonly columns: number;
  constructor(private readonly reach: number, size: Size) {
    this.columns = Math.ceil(size.width / reach) + 2;
  }
  add(dot: Dot): void {
    const key = Math.floor(dot.x / this.reach) + Math.floor(dot.y / this.reach) * this.columns;
    const cell = this.cells.get(key);
    if (cell) cell.push(dot);
    else this.cells.set(key, [dot]);
  }
  has(x: number, y: number, distance: number): boolean {
    const squared = distance * distance;
    const left = Math.floor((x - distance) / this.reach), right = Math.floor((x + distance) / this.reach);
    const top = Math.floor((y - distance) / this.reach), bottom = Math.floor((y + distance) / this.reach);
    for (let j = top; j <= bottom; j += 1) for (let i = left; i <= right; i += 1) {
      const cell = this.cells.get(i + j * this.columns);
      if (cell) for (const dot of cell) {
        const dx = dot.x - x, dy = dot.y - y;
        if (dx * dx + dy * dy < squared) return true;
      }
    }
    return false;
  }
}

/** Walk the visible strips, filling holes only. New dots join the lookup immediately. */
function fill(stream: Stream, size: Size, gap: number, neighbours: Neighbours, allowance: number, full: boolean): void {
  // Close enough for two or three abreast in a narrow river. Further apart they would run in single file.
  const step = gap * 0.5, reach = gap * 0.95;
  const roll = stream.roll;
  for (let i = full ? 0 : stream.scan; i < stream.strips.length; i += full ? 1 : 3) {
    const strip = stream.strips[i]!, a = stream.points[strip.segment]!, b = stream.points[strip.segment + 1]!;
    const rows = Math.max(1, Math.ceil(strip.length * (strip.end - strip.start) / step));
    for (let row = 0; row < rows; row += 1) {
      const share = lerp(strip.start, strip.end, (row + 0.2 + roll() * 0.6) / rows);
      const lx = lerp(a.lx, b.lx, share), ly = lerp(a.ly, b.ly, share);
      const dx = lerp(a.rx, b.rx, share) - lx, dy = lerp(a.ry, b.ry, share) - ly;
      let low = 0, high = 1;
      if (dx) {
        const from = -lx / dx, to = (size.width - lx) / dx;
        low = Math.max(low, Math.min(from, to)); high = Math.min(high, Math.max(from, to));
      } else if (lx < 0 || lx >= size.width) continue;
      if (dy) {
        const from = -ly / dy, to = (size.height - ly) / dy;
        low = Math.max(low, Math.min(from, to)); high = Math.min(high, Math.max(from, to));
      } else if (ly < 0 || ly >= size.height) continue;
      if (low > high) continue;
      const columns = Math.max(1, Math.ceil(Math.hypot(dx, dy) * (high - low) / step));
      for (let column = 0; column < columns; column += 1) {
        if (stream.dots.length >= allowance) return;
        const across = lerp(low, high, (column + 0.15 + roll() * 0.7) / columns);
        const x = lx + dx * across, y = ly + dy * across;
        if (neighbours.has(x, y, reach)) continue;
        const dot = drop(stream, { along: lerp(a.along, b.along, share), across: across * 2 - 1, x, y, segment: strip.segment }, full ? 1 : 0);
        stream.dots.push(dot);
        neighbours.add(dot);
      }
    }
  }
  stream.scan = (stream.scan + 1) % 3;
}

function drop(stream: Stream, anchor: Anchor, on: number): Dot {
  const roll = stream.roll;
  return { ...anchor, river: stream.index, radius: 0, own: 0.85 + roll() * 0.3, big: 0.86 + roll() * 0.28,
    phase: roll() * TAU, gone: false, on, mx: 0, my: 0 };
}

/** Repel neighbours in screen pixels, moving only along or across the same river. */
function spread(stream: Stream, gap: number, force: number): void {
  const dots = stream.dots;
  dots.sort((first, second) => first.along - second.along);
  for (const dot of dots) { dot.mx = dot.my = 0; }
  const reach = gap * 0.85;
  for (let i = 0; i < dots.length; i += 1) {
    const first = dots[i]!;
    if (first.gone) continue;
    const speed = stream.points[first.segment]!.speed;
    for (let next = i + 1; next < dots.length; next += 1) {
      const second = dots[next]!;
      if ((second.along - first.along) * Math.min(speed, stream.points[second.segment]!.speed) > gap * 2.5) break;
      if (second.gone) continue;
      const dx = second.x - first.x, dy = second.y - first.y, distance = Math.hypot(dx, dy);
      if (distance >= reach || distance < 0.001) continue;
      const push = (reach - distance) * force / distance;
      first.mx -= dx * push; first.my -= dy * push;
      second.mx += dx * push; second.my += dy * push;
    }
  }
  for (const dot of dots) {
    const point = stream.points[dot.segment]!;
    const det = point.ax * point.by - point.ay * point.bx;
    const move = Math.hypot(dot.mx, dot.my), share = move > gap * 0.25 ? gap * 0.25 / move : 1;
    const mx = dot.mx * share, my = dot.my * share;
    const along = Math.abs(det) <= 0.04 * point.speed * Math.hypot(point.bx, point.by)
      ? (mx * point.ax + my * point.ay) / (point.speed * point.speed)
      : (mx * point.by - my * point.bx) / det;
    const across = Math.abs(det) < 1e-6 ? 0 : (point.ax * my - point.ay * mx) / det;
    dot.along = clamp(dot.along + along, 0, stream.length);
    dot.across = clamp(dot.across + across / point.half, -1, 1);
    lay(stream, dot);
  }
}

function reframe(water: Water, camera: Camera, size: Size): void {
  water.camera = { ...camera }; water.size = { ...size };
  const view = project(camera, size);
  let area = 0;
  for (const stream of water.rivers) {
    seeRiver(water.land, stream, view);
    area += visibleStrips(stream, size);
  }
  water.gap = Math.max(GAP, Math.sqrt(area / (LIMIT * 0.75)));
  // Dots that came closer together, as when zooming out, may leave none for other water. Then all of them stand further apart.
  while (respace(water, size) >= LIMIT * 0.95) water.gap *= 1.1;
}

/** Keeps the dots that have room, and fills the water they leave empty. Gives the number of dots. */
function respace(water: Water, size: Size): number {
  let count = 0;
  const lookups = water.rivers.map((stream) => {
    const neighbours = new Neighbours(water.gap * 1.35, size);
    stream.dots = stream.dots.filter((dot) => {
      lay(stream, dot);
      if (dot.gone || !isVisible(dot, size) || neighbours.has(dot.x, dot.y, water.gap * 0.6)) return false;
      dot.on = 1;
      neighbours.add(dot);
      return true;
    });
    count += stream.dots.length;
    return neighbours;
  });
  for (const stream of water.rivers) {
    const before = stream.dots.length;
    fill(stream, size, water.gap, lookups[stream.index]!, LIMIT - count + before, true);
    count += stream.dots.length - before;
  }
  return count;
}

function runDots(stream: Stream, size: Size, gap: number, time: number, dt: number, allowance: number): void {
  for (const dot of stream.dots) {
    if (!dot.gone) {
      const point = stream.points[dot.segment]!, width = point.width;
      const speed = current(stream, dot.along, dot.across * point.half, time, width);
      dot.along = clamp(dot.along + speed.along * dot.own * dt, 0, stream.length);
      dot.across = clamp(dot.across + (speed.across + stream.wide * 0.05 * Math.sin(time * (0.5 + dot.own * 0.6) + dot.phase)) * dt / point.half, -1, 1);
      lay(stream, dot);
      if (dot.along >= stream.length || !isVisible(dot, size)) dot.gone = true;
    }
    dot.on = clamp(dot.on + (dot.gone ? -dt : dt) * 3, 0, 1);
  }
  stream.dots = stream.dots.filter((dot) => dot.on > 0 || !dot.gone);
  spread(stream, gap, 0.14 * clamp(dt * 30, 0.5, 2));
  const neighbours = new Neighbours(gap * 1.35, size);
  for (const dot of stream.dots) if (!dot.gone) neighbours.add(dot);
  fill(stream, size, gap, neighbours, allowance, false);
}

/** Reproject on a new view; at rest only the on-screen dots and their neighbours move. */
export function flow(water: Water, camera: Camera, size: Size, seconds: number, still = false): void {
  if (size.width <= 0 || size.height <= 0 || camera.scale <= 0) { water.size = undefined; return; }
  const changed = !water.camera || !water.size || size.width !== water.size.width || size.height !== water.size.height ||
    (Object.keys(camera) as (keyof Camera)[]).some((key) => camera[key] !== water.camera![key]);
  if (changed) reframe(water, camera, size);
  const dt = still ? 0 : clamp(seconds, 0, 0.1);
  if (!changed && !dt) return;
  water.time += dt;
  let count = water.rivers.reduce((sum, stream) => sum + stream.dots.length, 0);
  for (const stream of water.rivers) {
    if (dt) {
      const before = stream.dots.length;
      runDots(stream, size, water.gap, water.time, dt, LIMIT - count + before);
      count += stream.dots.length - before;
    }
    for (const dot of stream.dots) {
      let radius = 1.35 * dot.big * dot.on * clamp(0.35 + dot.along / (stream.wide * 0.6), 0, 1);
      radius *= clamp((stream.length - dot.along) * stream.points[dot.segment]!.speed / 3, 0, 1);
      if (stream.joins && stream.length - dot.along < stream.wide * 3) {
        const main = water.rivers[stream.joins.river]!, joint = stream.joins.point;
        const before = stream.points[dot.segment]!, after = stream.points[dot.segment + 1]!;
        const share = (dot.along - before.along) / (after.along - before.along || 1);
        const x = lerp(before.x + before.nx * before.half * dot.across, after.x + after.nx * after.half * dot.across, share);
        const y = lerp(before.y + before.ny * before.half * dot.across, after.y + after.ny * after.half * dot.across, share);
        let distance = Infinity;
        for (let i = Math.max(0, joint - 14); i < Math.min(main.points.length - 1, joint + 4); i += 1) {
          const from = main.points[i]!, to = main.points[i + 1]!, dx = to.x - from.x, dy = to.y - from.y;
          const fraction = clamp(((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
          distance = Math.min(distance, Math.hypot(x - lerp(from.x, to.x, fraction), y - lerp(from.y, to.y, fraction)) / lerp(from.width, to.width, fraction));
        }
        // Let the main stream carry the dots where the waters meet.
        radius *= clamp((distance - 0.4) / 0.15, 0, 1);
      }
      dot.radius = radius;
    }
  }
}

export function dotsOf(water: Water): readonly WaterDot[] {
  return water.size ? water.rivers.flatMap((stream) => stream.dots.filter((dot) => dot.radius >= 0.15 && isVisible(dot, water.size!))) : [];
}

export function drawWater(context: CanvasRenderingContext2D, water: Water, size: Size, ratio: number, color: string): void {
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, size.width, size.height);
  context.fillStyle = color;
  context.beginPath();
  if (!water.size) return;
  for (const stream of water.rivers) for (const dot of stream.dots) {
    if (dot.radius < 0.15 || !isVisible(dot, size)) continue;
    context.moveTo(dot.x + dot.radius, dot.y);
    context.arc(dot.x, dot.y, dot.radius, 0, TAU);
  }
  context.fill();
}
