import { project, SLAB, type Camera, type Projection, type Size } from "../forest/camera";
import { cellX, cellY, heightAt, STYLE, type Contour } from "../forest/land";
import { clamp, lerp, TAU, type Point, type Point3 } from "../forest/numbers";
import { joined } from "../forest/draw";
import { drawLandLinks, type LinkPlace, type StoryLinks } from "../land-links";
import { TRACK } from "./dig";
import { bounds, contains, type StoneMark, type GroundCover } from "./point";
import { pitsOf, sortOf, type CutStone, type LaidStone } from "./cairn";
import type { Range } from "./land";
import { stoneMiddle, type Raised, type StandingCairn } from "./raise";

/** Paints the peaks as line art, from far to near. Paper hides what stands behind a hill; stones only quiet it. */

export interface Paint { paper: string; ink: string; labelFont: string; inside?: number; excluded?: ReadonlySet<number>; /** While a large range moves: every mark is in its place, with fewer changes of the pen. */ quick?: boolean }
/** One of several bands across the sheet, from the top. Painting them one by one leaves the page free in between. */
export interface Band { part: number; of: number }
export interface Disc { peak: number; x: number; y: number; radius: number }
interface Marks { stones: StoneMark[]; covers: GroundCover[] }
/** The stones and the ground are outlined for the finder when it first asks: a range that turns never needs them. */
export interface Drawing extends Readonly<Marks> { discs: Disc[]; /** Everything that hides what is behind it, in the order it was painted. */ outlines(): Generator<Outline, void> }
/** A piece of ground, or a stone of a cairn, in the strip it was painted with. Strips count from far to near. */
export interface Outline { strip: number; strips: number; polygon: Point[]; cairn?: StandingCairn; laid?: LaidStone; /** A cut side of the land, in front of everything. */ isSide?: boolean }

/** The same quieting of the other peaks and ground as the forest. */
const FAINT = { behind: 0.14, before: 0.09, lines: 0.6, excluded: 0.16 };
/** How much a stone hides of what is behind it. */
export const VEIL = { done: 0.62, open: 0.4 } as const;

/** Lines on the ground in the order they are drawn: all lighter than a finished stone's outline. */
interface GroundLine { styles: readonly number[]; weight: number; strength: number; /** Only from this scale on, as further away it would be a smudge. */ near?: number }
const GROUND_LINES: readonly GroundLine[] = [
  ...[0.28, 0.42, 0.6, 0.85].map((weight, i) => ({ styles: [STYLE.minor + i], weight, strength: [0.42, 0.46, 0.5, 0.55][i]! })),
  ...[0.55, 0.8, 1.15, 1.6].map((weight, i) => ({ styles: [STYLE.major + i], weight, strength: [0.6, 0.66, 0.72, 0.76][i]! })),
  ...[0.75, 1.05].map((weight, i) => ({ styles: [TRACK.edge + i], weight, strength: 0.74 })),
  { styles: [TRACK.tick], weight: 0.5, strength: 0.6, near: 1 },
];
/** The same with one weight for each kind of line. */
const QUICK_LINES: readonly GroundLine[] = [
  { styles: [0, 1, 2, 3].map((i) => STYLE.minor + i), weight: 0.53, strength: 0.48 },
  { styles: [0, 1, 2, 3].map((i) => STYLE.major + i), weight: 1, strength: 0.68 },
  { styles: [TRACK.edge, TRACK.edge + 1], weight: 0.9, strength: 0.74 },
];

interface Scene {
  context: CanvasRenderingContext2D;
  raised: Raised;
  view: Projection;
  camera: Camera;
  size: Size;
  paint: Paint;
  /** Line weight for this scale. */
  pen: number;
  /** Ink that is weaker the further away it is; `away` runs from 0 (near) to 1. */
  tone(away: number, strength: number): string;
  away(px: number, py: number): number;
  /** The projection as plain numbers, for the thousands of points of lines and stones: x = xx·x + xy·y + x0, y = yx·x + yy·y + yz·z + y0. */
  flat: { xx: number; xy: number; x0: number; yx: number; yy: number; yz: number; y0: number };
  /** Only what shows between these heights is painted. */
  top: number;
  bottom: number;
  /** How many strips may still get new points in this drawing. */
  budget: { strips: number };
}

function trace(context: CanvasRenderingContext2D, points: readonly (Point | Corner)[]): void {
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i]!;
    if (i) context.lineTo(point[0], point[1]);
    else context.moveTo(point[0], point[1]);
  }
}

/** How far, in pixels, a line may run beside a point that is left out. Most of the many points lie on the way to the next one. */
const SLACK = { ground: 0.25, lines: 0.12, moving: 0.6 };
/** The same in the land's own measure. It holds from any angle and for every scale up to the next power of two, so it is worked out once for each of those. */
const reachOf = (slack: number, scale: number) => slack / 2 ** Math.ceil(Math.log2(scale));

/** Which points a line needs, so that it runs no further than `slack` beside any other. */
export function needed(count: number, x: (i: number) => number, y: (i: number) => number, slack: number): number[] {
  const kept = [0];
  // From the last point that was kept, a ray between `low` and `high` passes every point left out since.
  let from = 0, ux = 0, uy = 0, low = 0, high = 0, reached = 0;
  for (let i = 1; i < count; i += 1) {
    const dx = x(i) - x(from), dy = y(i) - y(from);
    if (i > from + 1) {
      const along = dx * ux + dy * uy, off = dy * ux - dx * uy;
      if (along > reached && off >= low * along && off <= high * along) {
        low = Math.max(low, (off - slack) / along);
        high = Math.min(high, (off + slack) / along);
        reached = along;
        continue;
      }
      from = i - 1;
      kept.push(from);
      i -= 1;
      continue;
    }
    reached = Math.hypot(dx, dy);
    ux = reached ? dx / reached : 1;
    uy = reached ? dy / reached : 0;
    high = reached ? slack / reached : 0;
    low = -high;
  }
  if (count > 1) kept.push(count - 1);
  return kept;
}

/** What is worked out once for something, by its key. */
function remembered<Of extends object, Made>(): (of: Of, key: string, make: () => Made) => Made {
  const all = new WeakMap<Of, Map<string, Made>>();
  return (of, key, make) => {
    const known = all.get(of) ?? new Map<string, Made>();
    all.set(of, known);
    let made = known.get(key);
    if (made === undefined) known.set(key, made = make());
    return made;
  };
}

/** Both sheets use the same projection and stone painter. */
function setScene(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint, { part, of }: Band = { part: 0, of: 1 }): Scene {
  // A band ends between two pixels of the sheet, so that no seam shows.
  const edge = (at: number) => Math.round((context.canvas.height * at) / of);
  context.setTransform(1, 0, 0, 1, 0, 0);
  if (of > 1) {
    context.beginPath();
    context.rect(0, edge(part), context.canvas.width, edge(part + 1) - edge(part));
    context.clip();
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, size.width, size.height);
  const { land } = raised, view = project(camera, size), { sin, cos } = view.turn;
  const reach = (land.width * Math.abs(sin) + land.depth * Math.abs(cos)) / 2;
  const x0 = view.x(0, 0), y0 = view.y(0, 0, 0);
  const scene: Scene = {
    context, raised, view, camera, size, paint,
    top: of > 1 ? edge(part) / ratio : 0, bottom: of > 1 ? edge(part + 1) / ratio : size.height,
    budget: { strips: paint.quick ? NEW_STRIPS : Infinity },
    flat: { xx: view.x(1, 0) - x0, xy: view.x(0, 1) - x0, x0, yx: view.y(1, 0, 0) - y0, yy: view.y(0, 1, 0) - y0, yz: view.y(0, 0, 1) - y0, y0 },
    pen: clamp(Math.sqrt(camera.scale), 0.75, 2),
    away: (px, py) => (view.far(px, py) / reach + 1) / 2,
    tone: (away, strength) => `color-mix(in srgb, ${paint.ink} ${(strength * lerp(1, 0.5, clamp(away, 0, 1)) * 100).toFixed(1)}%, ${paint.paper})`,
  };
  context.globalAlpha = 1;
  context.lineCap = "round";
  context.lineJoin = "round";
  return scene;
}

const NOWHERE: Raised = { land: { width: 1, depth: 1, columns: 1, rows: 1, heights: [0, 0, 0, 0], byRow: [], byColumn: [] }, peaks: [], cairns: [], trails: { runs: [], ways: new Map() }, stones: new Map() };
/** One cairn without land, as the key shows it. */
export function drawSample(context: CanvasRenderingContext2D, cairn: StandingCairn, camera: Camera, size: Size, paint: Paint): void {
  drawCairn(setScene(context, NOWHERE, camera, size, 1, paint), cairn);
}

export function drawPeaks(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint): Drawing {
  const scene = setScene(context, raised, camera, size, ratio, paint);
  if (camera.scale <= 0) return { discs: [], stones: [], covers: [], *outlines() { /* Nothing was painted. */ } };
  const ground = layGround(scene);
  drawGround(scene, ground);
  drawSlab(scene);
  const discs = drawDiscs(scene);
  let marks: Marks | null = null;
  const found = () => (marks ??= findMarks(scene, ground));
  return { discs, get stones() { return found().stones; }, get covers() { return found().covers; }, outlines: () => outlines(scene, ground) };
}

/** Paints one band of the same picture over what is there, and leaves the rest of the sheet alone. */
export function drawBand(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint, band: Band): void {
  context.save();
  const scene = setScene(context, raised, camera, size, ratio, paint, band);
  drawGround(scene, layGround(scene));
  drawSlab(scene);
  drawDiscs(scene);
  context.restore();
}

function* outlines(scene: Scene, { order, faces, standing }: Ground): Generator<Outline, void> {
  const strips = order.length;
  for (let strip = 0; strip < strips; strip += 1) {
    for (const polygon of faces(order[strip]!)) yield { strip, strips, polygon };
    for (const cairn of standing[order[strip]!]!) for (const laid of fromBehind(scene, cairn)) yield { strip, strips, polygon: smooth(shapeOf(scene, cairn, laid)), cairn, laid };
  }
  // From straight above, the cut sides have no surface.
  for (const { polygon } of slabSides(scene)) if (polygon) yield { strip: strips - 1, strips, polygon, isSide: true };
}

/** The outlines of all ground and stones, in the order they were painted. */
function findMarks(scene: Scene, ground: Ground): Marks {
  const marks: Marks = { stones: [], covers: [] }, { stones, covers } = marks;
  const cover = (polygon: Point[]) => covers.push({ polygon, bounds: bounds(polygon) });
  for (const { polygon, cairn, laid } of outlines(scene, ground)) {
    if (cairn && laid) stones.push({ index: laid.stone.index, peak: cairn.peak, polygon, bounds: bounds(polygon), after: covers.length });
    else cover(polygon);
  }
  return marks;
}

export function drawLinks(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint, attention: string, links: StoryLinks, pointed: number, selected: number, aimed = -1): void {
  const scene = setScene(context, raised, camera, size, ratio, paint);
  if (camera.scale <= 0) return;
  drawWays(scene, aimed, attention);
  const place = (index: number): LinkPlace | null => {
    if (index < 0) return null;
    const found = raised.stones.get(index);
    if (!found) return null;
    const { cairn, laid } = found, at = stoneMiddle(cairn, laid);
    return {
      at, title: laid.stone.title, group: cairn.peak, done: laid.stone.done,
      draw(selected) { const ink = selected ? attention : paint.ink; drawStone(scene, cairn, laid, { dark: ink, soft: ink }, 1); },
      // In a pile, a dotted outline alone is hard to find.
      ring() {
        context.beginPath();
        context.arc(scene.view.x(at[0], at[1]), scene.view.y(...at), Math.max(9, laid.cut.wide * camera.scale * 0.7), 0, TAU);
        context.strokeStyle = attention;
        context.lineWidth = 1.8;
        context.stroke();
      },
    };
  };
  drawLandLinks({ context, view: scene.view, size, ratio, ink: paint.ink, paper: paint.paper, attention, labelFont: paint.labelFont, place, groupTitle: (peak) => raised.peaks[peak]!.peak.title }, links, pointed, selected);
}

const climbs = remembered<Point[], Point3[]>();
/** The trails from a peak to each one it needs: solid to what is finished, dashed to the rest. */
function drawWays({ context, view, raised: { land, peaks, trails }, paint }: Scene, from: number, attention: string): void {
  const needs = peaks[from]?.peak.needs ?? [];
  // A stretch that leads to both is dashed, so those come last, on paper that covers the solid line.
  for (const done of [true, false]) for (const need of needs) {
    const way = need.done === done && trails.ways.get(`${from} ${need.grove}`);
    if (!way) continue;
    context.beginPath();
    trace(context, climbs(way, "", () => way.map(([x, y]) => [x, y, heightAt(land, x, y)])).map(([x, y, z]): Point => [view.x(x, y), view.y(x, y, z)]));
    context.lineCap = "butt";
    if (!done) {
      context.strokeStyle = paint.paper;
      context.lineWidth = 3.4;
      context.stroke();
      context.setLineDash([7, 4]);
    }
    context.strokeStyle = attention;
    context.lineWidth = 2.4;
    context.stroke();
    context.setLineDash([]);
    context.lineCap = "round";
  }
}

/* ---- the land ---- */

/** A line whose weight wanders, as a pen's does. */
function worn({ context }: Scene, points: Point[], weight: number, color: string): void {
  const lots: number[][] = [[], [], [], []];
  for (let i = 1; i < points.length; i += 1) {
    const press = Math.sin(i * 0.31 + 1) + Math.sin(i * 0.83) * 0.8 + Math.sin(i * 1.9 + 2) * 0.45;
    lots[press < -0.9 ? 0 : press < 0.1 ? 1 : press < 1.1 ? 2 : 3]!.push(i);
  }
  context.strokeStyle = color;
  lots.forEach((lot, k) => {
    if (!lot.length) return;
    context.beginPath();
    for (const i of lot) { context.moveTo(...points[i - 1]!); context.lineTo(...points[i]!); }
    context.lineWidth = weight * [0.5, 0.85, 1.25, 1.8][k]!;
    context.stroke();
  });
}

/** The land as this camera sees it, in strips. */
interface Ground {
  byRow: boolean;
  down: boolean;
  across: number;
  /** The strips from far to near. */
  order: number[];
  place(i: number, j: number): Point;
  /** What a strip covers: one outline for neighbouring cells that face the same way. All run in one direction, so none cuts a hole in its neighbour. */
  faces(strip: number): Point[][];
  /** The cairns that are drawn with each strip, from far to near. */
  standing: StandingCairn[][];
}

const stopsOf = remembered<Range, number[]>();
/** The columns (or rows) at which the two edges of a strip need a point. */
const stopsAlong = (land: Range, byRow: boolean, strip: number, reach: number) => stopsOf(land, `${byRow} ${strip} ${reach}`, () => {
  const line = land.columns + 1, across = byRow ? land.columns : land.rows, step = byRow ? cellX(land) : cellY(land);
  const edge = (k: number) => needed(across + 1, (u) => u * step, (u) => land.heights[byRow ? k * line + u : u * line + k]!, reach);
  return [...new Set([...edge(strip), ...edge(strip + 1)])].sort((a, b) => a - b);
});

/** Whether the strips, from far to near, are the land's rows or its columns. */
const runsByRow = (turn: number) => Math.abs(Math.cos(turn)) >= Math.abs(Math.sin(turn));
/** The same, and whether the last of them is the farthest. */
export function facing(turn: number): { byRow: boolean; down: boolean } {
  const byRow = runsByRow(turn);
  return { byRow, down: (byRow ? Math.cos(turn) : Math.sin(turn)) > 0 };
}

function layGround({ raised: { land, cairns, peaks }, view, camera }: Scene): Ground {
  const { byRow, down } = facing(camera.turn);
  const strips = byRow ? land.rows : land.columns, across = byRow ? land.columns : land.rows;
  const sx = cellX(land), sy = cellY(land), line = land.columns + 1, places = Array<Point | undefined>(line * (land.rows + 1));
  const place = (i: number, j: number): Point => {
    const at = j * line + i, known = places[at];
    if (known) return known;
    const px = i * sx - land.width / 2, py = j * sy - land.depth / 2;
    return (places[at] = [view.x(px, py), view.y(px, py, land.heights[at]!)]);
  };
  // A peak never hides its own cairns: they wait until the near side of its top is drawn.
  const standing = Array.from({ length: strips }, (): StandingCairn[] => []);
  for (const cairn of cairns) {
    const { x, y, top } = peaks[cairn.peak]!, near = (byRow ? y : x) + (down ? -top : top);
    const edge = (near + (byRow ? land.depth : land.width) / 2) / (byRow ? sy : sx);
    // The strip that meets the edge of the top must be painted too, in either direction.
    standing[clamp(down ? Math.ceil(edge) - 1 : Math.floor(edge), 0, strips - 1)]!.push(cairn);
  }
  for (const some of standing) some.sort((a, b) => view.far(b.x, b.y) - view.far(a.x, a.y));
  const reach = reachOf(SLACK.ground, camera.scale);
  const faces = (strip: number): Point[][] => {
    const stops = stopsAlong(land, byRow, strip, reach), outlines: Point[][] = [], one = (u: number) => (byRow ? place(u, strip) : place(strip, u)), other = (u: number) => (byRow ? place(u, strip + 1) : place(strip + 1, u));
    let back = [one(0)], front = [other(0)], isForward = true;
    const close = () => outlines.push(isForward ? [...front, ...back.reverse()] : [...back, ...front.reverse()]);
    for (let k = 1; k < stops.length; k += 1) {
      const u = stops[k]!, a = back.at(-1)!, b = front.at(-1)!, c = one(u), d = other(u);
      const now = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) + (d[0] - a[0]) * (c[1] - a[1]) - (d[1] - a[1]) * (c[0] - a[0]) > 0;
      if (now !== isForward) {
        if (back.length > 1) close();
        back = [a]; front = [b]; isForward = now;
      }
      back.push(c); front.push(d);
    }
    close();
    return outlines;
  };
  return { byRow, down, across, order: Array.from({ length: strips }, (_, v) => (down ? strips - 1 - v : v)), place, faces, standing };
}

/** A line reaches this far past its points, in pixels. */
const EDGE = 4;
/** Each strip hides what is behind it, then carries its lines and cairns. */
function drawGround(scene: Scene, { byRow, down, across, order, place, faces, standing }: Ground): void {
  const { context, raised: { land }, paint } = scene, sx = cellX(land), sy = cellY(land);
  order.forEach((strip, v) => {
    const outlines = faces(strip), shows = outlines.some((outline) => { const { top, bottom } = bounds(outline); return bottom > scene.top - EDGE && top < scene.bottom + EDGE; });
    if (shows) {
      context.beginPath();
      for (const outline of outlines) { trace(context, outline); context.closePath(); }
      context.fillStyle = context.strokeStyle = paint.paper;
      context.fill();
      context.lineWidth = 0.8;
      context.stroke();
    }
    // The sheet's far edge goes on with the first strip, before anything nearer covers it.
    if (!v) worn(scene, Array.from({ length: across + 1 }, (_, u) => (byRow ? place(u, down ? order.length : 0) : place(down ? order.length : 0, u))), 1.1, scene.tone(1, 0.9));
    drawLines(scene, (byRow ? land.byRow : land.byColumn)[strip]!, byRow ? scene.away(0, (strip + 0.5) * sy - land.depth / 2) : scene.away((strip + 0.5) * sx - land.width / 2, 0));
    for (const cairn of standing[strip]!) drawCairn(scene, cairn);
  });
}

/** The lines of a strip by the pen that draws them. They stay the same while the land turns. */
type Lot<Line> = [pen: GroundLine, lines: Line[]];
const wholeLots = remembered<Contour[], Lot<Point3[]>[]>(), lots = remembered<Contour[], Map<number, Lot<Float64Array>[]>>();
/** The points that a line on the ground needs. A contour stays at one height; the edge of a trail also needs those where it climbs. */
function bends(line: Point3[], reach: number): number[] {
  const over = needed(line.length, (i) => line[i]![0], (i) => line[i]![1], reach);
  if (line.every(([, , z]) => z === line[0]![2])) return over;
  const gone = [0];
  for (let i = 1; i < line.length; i += 1) gone.push(gone[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  return [...new Set([...over, ...needed(line.length, (i) => gone[i]!, (i) => line[i]![2], reach)])].sort((a, b) => a - b);
}
/** In one drawing of a moving range, this many strips get the points of a new zoom. All of them at once would hold up the page. */
const NEW_STRIPS = 10;
function byPen(lines: Contour[], quick: boolean, scale: number, budget = { strips: Infinity }): Lot<Float64Array>[] {
  const reach = reachOf(quick ? SLACK.moving : SLACK.lines, scale), known = lots(lines, `${quick}`, () => new Map()), ready = known.get(reach);
  if (ready) return ready;
  if (known.size && budget.strips <= 0) {
    // For a few frames, the points of the nearest zoom do.
    const off = (other: number) => Math.abs(Math.log2(other / reach));
    return known.get([...known.keys()].reduce((best, one) => (off(one) < off(best) ? one : best)))!;
  }
  budget.strips -= 1;
  const made = wholeLots(lines, `${quick}`, () => (quick ? QUICK_LINES : GROUND_LINES)
    .map((pen): Lot<Point3[]> => [pen, joined(lines.filter((one) => pen.styles.includes(one[6])))]).filter(([, lot]) => lot.length))
    .map(([pen, lot]): Lot<Float64Array> => [pen, lot.map((line) => Float64Array.from(bends(line, reach).flatMap((i) => line[i]!)))]);
  known.set(reach, made);
  return made;
}
/** The ground is worked out for this many doublings of the first scale, which is as close as one peak brings it. */
const CLOSER = 4;
/** Works out lines and ground ahead of the first drawing at a scale, in short pieces, so that no press waits for it. */
export function* prepareLines({ land }: Raised, quick: boolean, scale: number): Generator<void, void> {
  for (const [byRow, strips] of [[true, land.byRow], [false, land.byColumn]] as const) {
    for (let strip = 0; strip < strips.length; strip += 1) {
      byPen(strips[strip]!, false, scale);
      if (quick) byPen(strips[strip]!, true, scale);
      for (let closer = 0; closer <= CLOSER; closer += 1) stopsAlong(land, byRow, strip, reachOf(SLACK.ground, scale * 2 ** closer));
      yield;
    }
  }
}
/** The same for the lines that a finished drawing from this side needs. */
export function* prepareFinish({ land }: Raised, { turn, scale }: Camera): Generator<void, void> {
  for (const lines of runsByRow(turn) ? land.byRow : land.byColumn) { byPen(lines, false, scale); yield; }
}

function drawLines({ context, flat: { xx, xy, x0, yx, yy, yz, y0 }, camera, pen, tone, paint, top, bottom, budget }: Scene, lines: Contour[], away: number): void {
  for (const [{ weight, strength, near = 0 }, lot] of byPen(lines, !!paint.quick, camera.scale, budget)) {
    if (camera.scale < near) continue;
    context.beginPath();
    let shown = 0;
    for (const line of lot) {
      // Seen from above, a line can run well beyond the ground of its strip.
      let highest = Infinity, lowest = -Infinity;
      for (let i = 0; i < line.length; i += 3) {
        const y = line[i]! * yx + line[i + 1]! * yy + line[i + 2]! * yz + y0;
        if (y < highest) highest = y;
        if (y > lowest) lowest = y;
      }
      if (lowest < top - EDGE || highest > bottom + EDGE) continue;
      shown += 1;
      for (let i = 0; i < line.length; i += 3) {
        const px = line[i]!, py = line[i + 1]!, x = px * xx + py * xy + x0, y = px * yx + py * yy + line[i + 2]! * yz + y0;
        if (i) context.lineTo(x, y);
        else context.moveTo(x, y);
      }
    }
    if (!shown) continue;
    context.lineWidth = weight * pen;
    context.strokeStyle = tone(away, strength * ((paint.inside ?? -1) >= 0 ? FAINT.lines : 1));
    context.stroke();
  }
}

/** An edge of the land on the near side. From straight above the cut sides have no surface, only the land's edges. */
interface Side { points: Point3[]; ground: Point[]; foot: Point[]; polygon: Point[] | null }

function slabSides({ raised: { land }, view }: Scene): Side[] {
  const sx = cellX(land), sy = cellY(land), line = land.columns + 1, above = view.tilt.cos < 1e-10;
  const at = (i: number, j: number): Point3 => [i * sx - land.width / 2, j * sy - land.depth / 2, land.heights[j * line + i]!];
  const sides: [number, (i: number) => Point3, number, number][] = [
    [land.columns, (i) => at(i, 0), 0, -1], [land.columns, (i) => at(i, land.rows), 0, 1],
    [land.rows, (j) => at(0, j), -1, 0], [land.rows, (j) => at(land.columns, j), 1, 0],
  ];
  return sides.filter(([, , nx, ny]) => above || -(nx * view.turn.sin + ny * view.turn.cos) > 0.02).map(([count, point]) => {
    const points = Array.from({ length: count + 1 }, (_, i) => point(i));
    const ground = points.map(([px, py, pz]): Point => [view.x(px, py), view.y(px, py, pz)]);
    const foot = points.map(([px, py]): Point => [view.x(px, py), view.y(px, py, SLAB)]);
    return { points, ground, foot, polygon: above ? null : [...ground, foot[count]!, foot[0]!] };
  });
}

/** The edges of the land: its cut sides towards the viewer, and a plain line on the sides. */
function drawSlab(scene: Scene): void {
  const { context, view, paint, tone } = scene;
  for (const { points, ground, foot, polygon } of slabSides(scene)) {
    const count = points.length - 1, middle = points[count >> 1]!, away = scene.away(middle[0], middle[1]);
    if (!polygon) { worn(scene, ground, 1.1, tone(away, 0.9)); continue; }
    context.beginPath();
    trace(context, polygon);
    context.closePath();
    context.fillStyle = paint.paper;
    context.fill();
    worn(scene, ground, 1.5, tone(away, 0.92));
    worn(scene, foot, 1, tone(away, 0.92));
    context.beginPath();
    for (let i = 0; i <= count; i += 1) {
      const [px, py, pz] = points[i]!, whole = i % 8 === 0 || i === count;
      context.moveTo(...ground[i]!);
      context.lineTo(view.x(px, py), view.y(px, py, whole ? SLAB : Math.max(SLAB, pz - 3 - ((i * 7) % 5))));
    }
    context.lineWidth = 0.55;
    context.strokeStyle = tone(away, 0.55);
    context.stroke();
  }
}

/* ---- the cairns ---- */

/** A corner on the screen, and which corner of the stone it is. */
type Corner = [x: number, y: number, corner: number];

/** The outline around a stone's corners. It is asked for every stone of every frame, so it sorts in place and compares plain numbers. */
function around(corners: readonly Corner[]): Corner[] {
  const sorted = corners.slice();
  for (let i = 1; i < sorted.length; i += 1) {
    const one = sorted[i]!, x = one[0], y = one[1];
    let to = i;
    for (; to > 0; to -= 1) {
      const before = sorted[to - 1]!;
      if (before[0] < x || (before[0] === x && before[1] <= y)) break;
      sorted[to] = before;
    }
    sorted[to] = one;
  }
  const out: Corner[] = [];
  const half = (from: number, step: number) => {
    const first = out.length;
    for (let i = from; i >= 0 && i < sorted.length; i += step) {
      const corner = sorted[i]!;
      while (out.length - first > 1) {
        const a = out[out.length - 2]!, b = out[out.length - 1]!;
        if ((b[0] - a[0]) * (corner[1] - a[1]) - (b[1] - a[1]) * (corner[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(corner);
    }
    out.pop();
  };
  half(0, 1);
  half(sorted.length - 1, -1);
  return out;
}

/** The long edges of a crag have notches, and those of lava bumps. Which edges, and how deep, belongs to the stone. */
function broken(outline: Corner[], { sort, nib }: CutStone): Corner[] {
  const { edge } = sortOf(sort);
  if (!edge) return outline;
  return outline.flatMap((from, i) => {
    const to = outline[(i + 1) % outline.length]!, [ax, ay] = from, x = to[0] - ax, y = to[1] - ay, own = nib[(from[2] * 3 + to[2]) % nib.length]!;
    if (edge === "lumpy") {
      const bump = own * 0.11;
      return [from, [ax + x * 0.3 - y * bump, ay + y * 0.3 + x * bump, -1], [ax + x * 0.62 + y * bump * 0.8, ay + y * 0.62 - x * bump * 0.8, -1]] satisfies Corner[];
    }
    const at = 0.2 + own * 0.3;
    return own > 0.8 ? [from, [ax + x * at - y * own * 0.09, ay + y * at + x * own * 0.09, -1]] satisfies Corner[] : [from];
  });
}

/** The same rounded corners for the painter and the finder. */
function chips(points: readonly (Point | Corner)[], chip: number, backwards = false): { start: Point; corner: Point; end: Point }[] {
  const count = points.length, at = (i: number) => points[(i + count) % count]!;
  return Array.from({ length: count }, (_, j) => {
    const i = backwards ? count - 1 - j : j, step = backwards ? -1 : 1, [x, y] = at(i), corner: Point = [x, y], [ax, ay] = at(i - step), [bx, by] = at(i + step);
    return { start: [lerp(x, ax, chip), lerp(y, ay, chip)], corner, end: [lerp(x, bx, chip), lerp(y, by, chip)] };
  });
}
function chipped(context: CanvasRenderingContext2D, corners: ReturnType<typeof chips>): void {
  corners.forEach(({ start, corner, end }, i) => {
    if (i) context.lineTo(...start);
    else context.moveTo(...start);
    context.quadraticCurveTo(...corner, ...end);
  });
  context.closePath();
}

/** Keeps a line or a pore of a stone within its outline, which cuts off the corners it was made between. */
function within(rounded: ReturnType<typeof chips>): { line: (a: Point, b: Point) => Point[]; holds: (points: Point[]) => boolean } {
  const edge = rounded.flatMap(({ start, corner, end }): Point[] => [start, [(start[0] + 2 * corner[0] + end[0]) / 4, (start[1] + 2 * corner[1] + end[1]) / 4], end]);
  const has = ([x, y]: Point) => contains(edge, x, y);
  const line = (a: Point, b: Point): Point[] => {
    const at = (t: number): Point => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
    if (!has(at(0.5))) return [];
    const end = (to: 0 | 1): Point => {
      if (has(at(to))) return at(to);
      let inside = 0.5, outside: number = to;
      for (let round = 0; round < 6; round += 1) { const t = (inside + outside) / 2; if (has(at(t))) inside = t; else outside = t; }
      return at(inside);
    };
    return [end(0), end(1)];
  };
  return { line, holds: (points) => points.every(has) };
}

/** The inner side of a thick outline: uneven, and heavier underneath so the stone has weight. */
function innerLine(outline: Corner[], weight: number, { nib }: CutStone): Point[] {
  const x = outline.reduce((sum, corner) => sum + corner[0], 0) / outline.length, y = outline.reduce((sum, corner) => sum + corner[1], 0) / outline.length;
  return outline.map(([px, py], i) => {
    const length = Math.hypot(px - x, py - y) || 1, u = (px - x) / length, v = (py - y) / length;
    const thick = Math.min(length * 0.6, weight * (1.05 + 0.6 * v) * nib[i % nib.length]!);
    return [px - u * thick, py - v * thick];
  });
}

/** The stones of a cairn from far to near, or none when it is off the map. */
function fromBehind({ view, camera, size, top, bottom }: Scene, cairn: StandingCairn): LaidStone[] {
  const x = view.x(cairn.x, cairn.y), y = view.y(cairn.x, cairn.y, cairn.z), room = (cairn.height + cairn.foot) * camera.scale + EDGE;
  if (x < -room || x > size.width + room || y < top - room || y - room > bottom) return [];
  const depth = ({ at }: LaidStone) => view.far(at[0], at[1]) * view.tilt.cos - at[2] * view.tilt.sin;
  return cairn.stones.map((laid) => ({ laid, depth: depth(laid) })).sort((a, b) => b.depth - a.depth).map(({ laid }) => laid);
}

/** A stone as this camera sees it: all its corners, the ones around its outline, and how those are chipped. */
interface Shape { seen: Corner[]; outline: Corner[]; chipped: ReturnType<typeof chips> | null }
function shapeOf({ flat: { xx, xy, x0, yx, yy, yz, y0 }, camera: { scale } }: Scene, cairn: StandingCairn, laid: LaidStone): Shape {
  const { cut } = laid, [X, Y, Z] = stoneMiddle(cairn, laid);
  const left = X * xx + Y * xy + x0, top = X * yx + Y * yy + Z * yz + y0, seen: Corner[] = [];
  for (let i = 0; i < cut.corners.length; i += 1) {
    const corner = cut.corners[i]!, x = corner[0], y = corner[1];
    seen.push([left + x * xx + y * xy, top + x * yx + y * yy + corner[2] * yz, i]);
  }
  const hull = around(seen), size = cut.wide * scale;
  // A few pixels wide, chipped corners and a heavy underside would not show.
  if (size <= 6) return { seen, outline: hull, chipped: null };
  // Notches and bumps are a tenth of an edge at most, so on a small stone they would only cost time.
  const outline = size > 14 ? broken(hull, cut) : hull;
  return { seen, outline, chipped: chips(outline, sortOf(cut.sort).chip) };
}
/** The very curve the pen follows, in steps of less than a twentieth of a pixel. */
const smooth = ({ outline, chipped }: Shape): Point[] => (chipped ?? []).flatMap(({ start, corner, end }) => {
  const steps = Math.max(1, Math.ceil(Math.sqrt(Math.hypot(start[0] - 2 * corner[0] + end[0], start[1] - 2 * corner[1] + end[1]) / 0.2)));
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const t = i / steps, u = 1 - t;
    return [u * u * start[0] + 2 * u * t * corner[0] + t * t * end[0], u * u * start[1] + 2 * u * t * corner[1] + t * t * end[1]];
  });
}).concat(chipped ? [] : outline.map(([x, y]) => [x, y]));

function drawCairn(scene: Scene, cairn: StandingCairn): void {
  const { view, raised: { peaks }, paint } = scene, away = scene.away(cairn.x, cairn.y) * 0.6, inside = peaks[paint.inside ?? -1];
  const presence = !inside || peaks[cairn.peak] === inside ? 1 : view.far(cairn.x, cairn.y) < view.far(inside.x, inside.y) ? FAINT.before : FAINT.behind;
  const inks = { dark: scene.tone(away, 0.97), soft: scene.tone(away, 0.62) };
  for (const laid of fromBehind(scene, cairn)) drawStone(scene, cairn, laid, inks, presence * (paint.excluded?.has(laid.stone.index) ? FAINT.excluded : 1));
  scene.context.globalAlpha = 1;
}

function drawStone(scene: Scene, cairn: StandingCairn, laid: LaidStone, { dark, soft }: { dark: string; soft: string }, presence: number): void {
  const { context, view, camera: { scale }, paint } = scene, { stone, cut } = laid, shape = shapeOf(scene, cairn, laid), { seen, outline } = shape;
  const weight = clamp(Math.min(cut.wide * 0.135, cut.tall * 0.42) * scale, 1.35, 5);
  context.beginPath();
  if (shape.chipped) chipped(context, shape.chipped);
  else { trace(context, outline); context.closePath(); }
  context.globalAlpha = presence * (stone.done ? VEIL.done : VEIL.open);
  context.fillStyle = paint.paper;
  context.fill();
  context.globalAlpha = presence;
  if (!stone.done) {
    context.lineWidth = Math.max(1.15, weight * 0.52);
    context.setLineDash([0.1, Math.max(2.7, weight * 1.45)]);
    context.strokeStyle = dark;
    context.stroke();
    context.setLineDash([]);
    return;
  }
  // While a large range moves, an even line of the same weight stands for the uneven one.
  if (!shape.chipped || paint.quick) {
    context.lineWidth = weight * 0.95;
    context.strokeStyle = dark;
    context.stroke();
    return;
  }
  context.beginPath();
  chipped(context, shape.chipped);
  chipped(context, chips(innerLine(outline, weight, cut), sortOf(cut.sort).chip, true));
  context.fillStyle = dark;
  context.fill();

  const inner = within(shape.chipped);
  context.beginPath();
  for (const { ring, below, edges, sink } of cut.rims) {
    const middle = (axis: 0 | 1) => ring.reduce((sum, i) => sum + cut.corners[i]![axis], 0) / ring.length, mx = middle(0), my = middle(1);
    // A part of a line shows only where it runs along the front.
    const limit = edges < ring.length ? -0.1 : 0.12 + view.tilt.sin * view.tilt.sin * 0.5;
    const isNear = (i: number) => view.far(cut.corners[i]![0] - mx, cut.corners[i]![1] - my) / Math.max(cut.wide, cut.deep) < limit;
    const at = (i: number): Point => { const [ax, ay] = seen[ring[i]!]!, [bx, by] = seen[below[i]!]!; return [lerp(ax, bx, sink), lerp(ay, by, sink)]; };
    let left = edges;
    for (let i = 0; i < ring.length && left; i += 1) {
      const next = (i + 1) % ring.length;
      if (!isNear(ring[i]!) || !isNear(ring[next]!)) continue;
      trace(context, inner.line(at(i), at(next)));
      left -= 1;
    }
  }
  for (const [from, to, length] of cut.seams) {
    const belly = cut.corners[to]!, [ax, ay] = seen[from]!, [bx, by] = seen[to]!;
    if (view.far(belly[0], belly[1]) < -0.12 * cut.deep) trace(context, inner.line([ax, ay], [lerp(ax, bx, length), lerp(ay, by, length)]));
  }
  const { flat: { xx, xy, yx, yy, yz } } = scene, [cornerX, cornerY, cornerZ] = cut.corners[0]!, left = seen[0]![0] - cornerX * xx - cornerY * xy, top = seen[0]![1] - cornerX * yx - cornerY * yy - cornerZ * yz;
  // Only the pores on the near side, and none that the outline would cut.
  const pits = pitsOf(cut).filter(({ faces: [x, y, z] }) => z * view.tilt.sin - view.far(x, y) * view.tilt.cos > 0.34)
    .map(({ isOpen, ring }) => ({ isOpen, ring: ring.map(([x, y, z]): Point => [left + x * xx + y * xy, top + x * yx + y * yy + z * yz]) })).filter(({ ring }) => inner.holds(ring));
  for (const { ring } of pits) trace(context, ring);
  context.lineWidth = Math.max(0.55, weight * 0.24);
  context.strokeStyle = soft;
  context.stroke();
  if (!pits.length) return;
  context.beginPath();
  for (const { ring, isOpen } of pits) if (!isOpen) trace(context, ring);
  context.fillStyle = dark;
  context.fill();
}

/* ---- the numbers ---- */

/** A numbered disc on each peak's near shoulder, moved along it when a cairn or another disc is there. */
function drawDiscs({ context, raised: { peaks, cairns, land }, view, camera, paint }: Scene): Disc[] {
  const inside = paint.inside ?? -1, radius = peaks.length > 12 && inside < 0 ? 8.5 : 10.5, discs: Disc[] = [], { scale } = camera;
  const taken = cairns.map((cairn) => {
    const x = view.x(cairn.x, cairn.y), y = view.y(cairn.x, cairn.y, cairn.z), half = cairn.foot * scale * 0.8;
    return [x - half, x + half, y - cairn.height * view.tilt.cos * scale, y + cairn.foot * view.tilt.sin * scale] as const;
  });
  peaks.forEach((peak, index) => {
    if (inside >= 0 && index !== inside) return;
    const at = (slide: number): Point => {
      const angle = -Math.PI / 2 - camera.turn + slide;
      const px = clamp(peak.x + Math.cos(angle) * peak.top * 1.12, -land.width / 2, land.width / 2), py = clamp(peak.y + Math.sin(angle) * peak.top * 1.12, -land.depth / 2, land.depth / 2);
      return [view.x(px, py), view.y(px, py, heightAt(land, px, py))];
    };
    const free = ([x, y]: Point) => !discs.some((disc) => Math.hypot(disc.x - x, disc.y - y) < radius * 2 + 5)
      && !taken.some(([left, right, top, bottom]) => x > left - radius && x < right + radius && y > top - radius && y < bottom + radius);
    const [x, y] = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.6, -1.6].map(at).find(free) ?? at(0);
    discs.push({ peak: index, x, y, radius });
    for (const [reach, color] of [[radius + 3.5, paint.paper], [radius, paint.ink]] as const) {
      context.beginPath();
      context.arc(x, y, reach, 0, TAU);
      context.fillStyle = color;
      context.fill();
    }
    context.font = `700 ${radius > 9 ? 12 : 10.5}px ${paint.labelFont}`;
    context.textAlign = "center";
    context.fillStyle = paint.paper;
    context.fillText(String(peak.peak.no), x, y + (radius > 9 ? 4.2 : 3.7));
  });
  return discs;
}
