import { project, SLAB, type Camera, type Projection, type Size } from "./camera";
import { cellX, cellY, heightAt, STYLE, type BankPiece, type Contour } from "./land";
import { drawLandLinks, type LinkPlace } from "../land-links";
import type { Forest } from "./model";
import { clamp, lerp, TAU, type Point, type Point3 } from "./numbers";
import { leafOf, type Planted, type PlantedGrove, type PlantedTree } from "./plant";
import { css, fade, type ForestTheme, type Rgb } from "./theme";
import type { DrawnLeaf, Limb } from "./tree";
import { curveOutline, type LeafRecording } from "./wind";

/** Paints the forest as line art, from far to near. Paper hides what stands behind a hill, a trunk or a limb. */

export interface Paint {
  theme: ForestTheme;
  labelFont: string;
  /** The grove the owner is in, by its place in the list. The others are faint then. */
  inside?: number | null;
  /** The groves it needs, by their place in the list. Their numbers are hollow. */
  needed?: readonly number[];
  /** Stories the filters exclude. Their leaves stay, faintly: a missing one would look like a story that does not exist. */
  excluded?: ReadonlySet<number>;
  /** Stories a filter or search leaves. Each gets a ring, unless there are too many. */
  found?: ReadonlySet<number>;
  /** While a large forest moves: every mark is in its place, with fewer changes of the pen. Bark and hatching wait until it stops. */
  quick?: boolean;
  /** At rest, blades go on the moving sheet in their original painter order. */
  record?: LeafRecording;
}
/** Where the number of a grove is. While one grove is looked at, only its own and those it needs are drawn. */
export interface Disc { grove: number; x: number; y: number; radius: number; drawn: boolean }

/** The paper left free around the number of a grove. */
const CLEAR = 3.5;
/** How strongly the blade of a finished leaf is filled: in its colour, or in ink where the theme has no colour for it. */
export const TINT = { color: 0.5, ink: 0.14 };
/** What is left of the others while one grove is looked at. What stands before it is weaker still. */
const FAINT = { behind: 0.14, before: 0.09, lines: 0.6, excluded: 0.16 };

/** In a quick drawing, leaves smaller than this, in pixels, share one path for each tree. */
const SKETCHED = 14;
/** Their lines, as a share of the leaf: as dark together as the uneven ones of a resting forest. */
const SKETCH = { line: 0.06, dot: 0.1 };

/** Lines on the ground, in the order they are drawn, with weight and strength. */
interface GroundLine { styles: readonly number[]; weight: number; strength: number }
const LOW: GroundLine = { styles: [STYLE.low], weight: 1.5, strength: 0.85 }, EDGE: GroundLine = { styles: [STYLE.edge], weight: 1.45, strength: 0.95 };
const GROUND_LINES: readonly GroundLine[] = [
  LOW, EDGE,
  ...[0.3, 0.5, 0.8, 1.2].map((weight, i) => ({ styles: [STYLE.minor + i], weight, strength: [0.7, 0.72, 0.76, 0.82][i]! })),
  ...[0.7, 1.25, 1.95, 2.75].map((weight, i) => ({ styles: [STYLE.major + i], weight, strength: [0.85, 0.92, 0.95, 0.97][i]! })),
];
/** The same with one weight for each kind of line. */
const QUICK_LINES: readonly GroundLine[] = [
  LOW, EDGE,
  { styles: [0, 1, 2, 3].map((i) => STYLE.minor + i), weight: 0.65, strength: 0.75 },
  { styles: [0, 1, 2, 3].map((i) => STYLE.major + i), weight: 1.6, strength: 0.93 },
];

interface LeafPaths { line: Path2D; fill?: Path2D }
const leafPaths = new WeakMap<DrawnLeaf, LeafPaths>();
function pathsOf(drawn: DrawnLeaf): LeafPaths {
  let paths = leafPaths.get(drawn);
  if (!paths) {
    paths = { line: new Path2D(drawn.art.line), ...(drawn.art.fill ? { fill: new Path2D(drawn.art.fill) } : {}) };
    leafPaths.set(drawn, paths);
  }
  return paths;
}

/** What every part of the drawing needs. */
interface Scene {
  context: CanvasRenderingContext2D;
  planted: Planted;
  view: Projection;
  camera: Camera;
  size: Size;
  ratio: number;
  paint: Paint;
  paper: string;
  ink: string;
  /** Line weight for this scale. */
  pen: number;
  /** Ink that is weaker the further away it is; `away` runs from 0 (near) to 1. */
  tone(away: number, strength: number): string;
  /** The same for marks that mean something: they can always be read. */
  mark(color: "ink" | "water", away: number): string;
  away(px: number, py: number): number;
  /** The grove the owner is in. */
  inside: PlantedGrove | null;
}

function trace(context: CanvasRenderingContext2D, points: readonly Point[]): void {
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i]!;
    if (i) context.lineTo(point[0], point[1]);
    else context.moveTo(point[0], point[1]);
  }
}

/** The shades of ink and water of a theme, kept from one drawing to the next. */
const marksOf = new WeakMap<ForestTheme, Map<string, string>>();

/** A line whose weight wanders, as a pen's does. */
function worn({ context, planted: { roughness } }: Scene, points: Point[], weight: number, color: string): void {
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
    context.lineWidth = weight * lerp(1, [0.5, 0.85, 1.25, 1.8][k]!, roughness);
    context.stroke();
  });
}

/** A straight line in short steps, so that its weight can wander. */
function stepped(from: Point, to: Point): Point[] {
  const steps = Math.max(2, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 9));
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const loose = i % steps ? 0.35 : 0;
    return [lerp(from[0], to[0], i / steps) + Math.sin(i * 2.3) * loose, lerp(from[1], to[1], i / steps) + Math.sin(i * 3.1) * loose];
  });
}

/** Empties the sheet and works out what every part of a drawing needs. */
function setScene(context: CanvasRenderingContext2D, planted: Planted, camera: Camera, size: Size, ratio: number, paint: Paint): Scene {
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, size.width, size.height);
  const { land } = planted, view = project(camera, size), { sin, cos } = view.turn;
  const reach = (land.width * Math.abs(sin) + land.depth * Math.abs(cos)) / 2;
  const { theme } = paint, paper = css(theme.paper), ink = css(theme.ink), marks = marksOf.get(theme) ?? new Map<string, string>();
  marksOf.set(theme, marks);
  const weaker = (away: number, strength: number) => strength * lerp(1, 0.5, clamp(away, 0, 1));
  context.globalAlpha = 1;
  context.lineCap = "round";
  context.lineJoin = "round";
  return {
    context, planted, view, camera, size, ratio, paint, paper, ink, inside: planted.groves[paint.inside ?? -1] ?? null,
    pen: clamp(Math.sqrt(camera.scale), 0.75, 2),
    away: (px, py) => (view.far(px, py) / reach + 1) / 2,
    tone: (away, strength) => `color-mix(in srgb, ${ink} ${(weaker(away, strength) * 100).toFixed(1)}%, ${paper})`,
    mark: (color, away) => {
      // From the rounded share, so that a shade does not depend on what was drawn before.
      const share = Math.round(weaker(away, 0.95) * 100) / 100, key = `${color} ${share}`;
      if (!marks.has(key)) marks.set(key, css(fade(theme, color, share)));
      return marks.get(key)!;
    },
  };
}

export function drawForest(context: CanvasRenderingContext2D, planted: Planted, camera: Camera, size: Size, ratio: number, paint: Paint): Disc[] {
  const scene = setScene(context, planted, camera, size, ratio, paint);
  if (camera.scale <= 0) return [];
  drawGround(scene);
  drawSlab(scene);
  return drawDiscs(scene);
}

/** The land in strips from far to near. Each hides what is behind it, then carries its lines, water and trees. */
function drawGround(scene: Scene): void {
  const { context, planted, view, paper, pen, tone } = scene, { land, trees } = planted;
  const { sin, cos } = view.turn, byRow = Math.abs(cos) >= Math.abs(sin), down = (byRow ? cos : sin) > 0;
  const strips = byRow ? land.rows : land.columns, across = byRow ? land.columns : land.rows;
  const sx = cellX(planted.land), sy = cellY(planted.land), line = land.columns + 1;
  const place = (i: number, j: number, outX = 0, outY = 0): Point => {
    const px = i * sx - land.width / 2 + outX, py = j * sy - land.depth / 2 + outY;
    return [view.x(px, py), view.y(px, py, land.heights[j * line + i]!)];
  };
  // Two strips beside each other share an edge.
  const edges: Point[][] = [];
  const stops = Array.from({ length: across + 1 }, (_, u) => u), along = scene.paint.quick ? thinned(stops) : stops;
  const edge = (k: number) => (edges[k] ??= along.map((u) => (byRow ? place(u, k) : place(k, u))));
  // A tree is drawn after the ground its lowest branches hang over.
  const overhang = Math.max(...trees.map(({ grown }) => grown.half + Math.max(...grown.leaves.map((leaf) => leaf.size)) * 2)) * view.tilt.sin;
  const late = (overhang / (byRow ? sy : sx)) * (down ? -1 : 1);
  const standing = Array.from({ length: strips }, (): PlantedTree[] => []);
  for (const tree of trees) {
    const strip = byRow ? (tree.y + land.depth / 2) / sy : (tree.x + land.width / 2) / sx;
    standing[clamp(Math.round(strip + late), 0, strips - 1)]!.push(tree);
  }
  const { rowLow, rowHigh, columnLow, columnHigh } = land.water;
  const water = byRow ? (down ? rowLow : rowHigh) : down ? columnLow : columnHigh;

  drawFarEdges(scene, place);
  for (let v = 0; v < strips; v += 1) {
    const strip = down ? strips - 1 - v : v;
    context.beginPath();
    // Cells beside each other that face the same way have one outline. All outlines run in one direction, so none cuts a hole in its neighbour.
    const near = edge(strip), far = edge(strip + 1);
    let one: Point[] = [], other: Point[] = [], faces = false;
    const outline = () => {
      const points = faces ? [...other, ...one.reverse()] : [...one, ...other.reverse()];
      trace(context, points);
      scene.paint.record?.cover(points, 1, 0.4);
      context.closePath();
    };
    for (let u = 0; u < along.length; u += 1) {
      const a = near[u]!, b = far[u]!;
      if (u) {
        const [ax, ay] = one.at(-1)!, [bx, by] = other.at(-1)!, [cx, cy] = a, [dx, dy] = b;
        const now = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax) + (dx - ax) * (cy - ay) - (dy - ay) * (cx - ax) > 0;
        if (u > 1 && now !== faces) {
          const from = [one.at(-1)!, other.at(-1)!] as const;
          outline();
          one = [from[0]];
          other = [from[1]];
        }
        faces = now;
      }
      one.push(a);
      other.push(b);
    }
    outline();
    context.fillStyle = context.strokeStyle = paper;
    context.fill();
    context.lineWidth = 0.8;
    context.stroke();

    const away = byRow ? scene.away(0, (strip + 0.5) * sy - land.depth / 2) : scene.away((strip + 0.5) * sx - land.width / 2, 0);
    drawLines(scene, (byRow ? land.byRow : land.byColumn)[strip]!, away);
    drawBanks(scene, water[strip]!, scene.mark("water", away), pen);
    standing[strip]!.sort((a, b) => view.far(b.x, b.y) - view.far(a.x, a.y)).forEach((tree) => drawTree(scene, tree));
  }
}

/** The edges behind the land, a little outside it, so that the ground does not cover them. */
function drawFarEdges(scene: Scene, place: (i: number, j: number, outX: number, outY: number) => Point): void {
  const { planted: { land }, view, tone } = scene, above = view.tilt.sin > 0.985;
  const edges: [number, (i: number) => [number, number], number, number][] = [
    [land.columns, (i) => [i, 0], 0, -1], [land.columns, (i) => [i, land.rows], 0, 1],
    [land.rows, (j) => [0, j], -1, 0], [land.rows, (j) => [land.columns, j], 1, 0],
  ];
  for (const [count, at, nx, ny] of edges) {
    if (!above && -(nx * view.turn.sin + ny * view.turn.cos) > 0.02) continue;
    worn(scene, Array.from({ length: count + 1 }, (_, i) => place(...at(i), nx * 2, ny * 2)), 1.1, tone(above ? 0 : 1, 0.9));
  }
}

/** A place as one number, to a thousandth, different for every place on land up to 32,000 wide. The height is compared apart. */
const placeKey = (x: number, y: number) => Math.round((x + 16_000) * 1_000) * 32_000_000 + Math.round((y + 16_000) * 1_000);
/** Joins pieces that touch into lines, whichever way each piece runs. */
export function joined(pieces: Contour[]): Point3[][] {
  const at = new Map<number, number[]>(), used = new Uint8Array(pieces.length);
  const put = (key: number, i: number) => { const there = at.get(key); if (!there) at.set(key, [i]); else if (there.at(-1) !== i) there.push(i); };
  pieces.forEach(([x1, y1, , x2, y2], i) => { put(placeKey(x1, y1), i); put(placeKey(x2, y2), i); });
  const follow = (line: Point3[]) => {
    for (;;) {
      const [x, y, z] = line.at(-1)!, key = placeKey(x, y), isHere = (px: number, py: number, pz: number) => Math.abs(pz - z) < 0.0005 && placeKey(px, py) === key;
      let found = false;
      for (const i of at.get(key)!) {
        if (used[i]) continue;
        const [x1, y1, z1, x2, y2, z2] = pieces[i]!, isFirst = isHere(x1, y1, z1);
        if (!isFirst && !isHere(x2, y2, z2)) continue;
        used[i] = 1;
        line.push(isFirst ? [x2, y2, z2] : [x1, y1, z1]);
        found = true;
        break;
      }
      if (!found) return line;
    }
  };
  return pieces.flatMap(([x1, y1, z1, x2, y2, z2], i) => {
    if (used[i]) return [];
    used[i] = 1;
    return [follow(follow([[x1, y1, z1], [x2, y2, z2]]).reverse())];
  });
}
/** Every second point of a line, with both its ends. */
const thinned = <T>(line: readonly T[]): T[] => line.filter((_, i) => i % 2 === 0 || i === line.length - 1);
/** The same for a line on the ground. A small ring, such as the top of a hill, would fall together. */
const thinnedLine = (line: Point3[]): Point3[] => (line.length < 10 && line[0]!.every((value, i) => Math.abs(value - line.at(-1)![i]!) < 0.001) ? line : thinned(line));

/** The lines of a strip by the pen that draws them. They stay the same while the land turns. */
const sorted = new WeakMap<Contour[], Map<readonly GroundLine[], [GroundLine, Point3[][]][]>>();
function byPen(lines: Contour[], quick: boolean): [GroundLine, Point3[][]][] {
  const pens = quick ? QUICK_LINES : GROUND_LINES, known = sorted.get(lines) ?? new Map<readonly GroundLine[], [GroundLine, Point3[][]][]>();
  sorted.set(lines, known);
  let lots = known.get(pens);
  if (!lots) {
    lots = pens.map((pen): [GroundLine, Point3[][]] => [pen, joined(lines.filter((one) => pen.styles.includes(one[6]))).map((line) => (quick ? thinnedLine(line) : line))]);
    known.set(pens, lots = lots.filter(([, lot]) => lot.length));
  }
  return lots;
}

/** Joins the ground lines ahead of the first drawing, in short pieces, so that no press waits for it. */
export function* prepareLines({ land }: Planted, quick: boolean): Generator<void, void> {
  for (const strip of [...land.byRow, ...land.byColumn]) {
    byPen(strip, false);
    if (quick) byPen(strip, true);
    yield;
  }
}

function drawLines({ context, view, pen, tone, inside, paint }: Scene, lines: Contour[], away: number): void {
  for (const [{ weight, strength }, lot] of byPen(lines, !!paint.quick)) {
    context.beginPath();
    for (const line of lot) {
      for (let i = 0; i < line.length; i += 1) {
        const point = line[i]!, x = view.x(point[0], point[1]), y = view.y(point[0], point[1], point[2]);
        if (i) context.lineTo(x, y);
        else context.moveTo(x, y);
      }
    }
    context.lineWidth = weight * pen;
    context.strokeStyle = tone(away, strength * (inside ? FAINT.lines : 1));
    context.stroke();
  }
}

/** The banks of the water in one strip, in three weights that change along the river. */
function drawBanks({ context, planted, view, paint, paper }: Scene, pieces: BankPiece[], color: string, pen: number): void {
  if (!pieces.length) return;
  const at = ([x, y, z]: Point3): Point => [view.x(x, y), view.y(x, y, z)];
  context.beginPath();
  for (const { corners } of pieces) {
    const points = corners.map(at);
    trace(context, points); context.closePath();
    paint.record?.cover(points, 1, 0.4);
  }
  // Reveal the water sheet. Later ground and wood cover it in the usual order.
  context.globalAlpha = 1;
  context.globalCompositeOperation = "destination-out";
  context.fillStyle = context.strokeStyle = paper;
  context.fill();
  context.lineWidth = 0.8;
  context.stroke();
  context.globalCompositeOperation = "source-over";
  context.strokeStyle = color;
  for (const weight of paint.quick ? [1] : [0, 1, 2]) {
    context.beginPath();
    for (const piece of pieces) {
      const press = Math.sin(piece.at * 0.23 + piece.side * 2) + Math.sin(piece.at * 0.71 + piece.side) * 0.6;
      if (!paint.quick && (press < -0.4 ? 0 : press < 0.7 ? 1 : 2) !== weight) continue;
      for (const [from, to] of piece.banks) { context.moveTo(...at(from)); context.lineTo(...at(to)); }
    }
    context.lineWidth = lerp(1.4, [0.9, 1.4, 2.1][weight]!, planted.roughness) * pen;
    context.stroke();
  }
}

/** The cut sides of the ground that face the viewer. */
function drawSlab(scene: Scene): void {
  const { context, planted, view, paper, tone } = scene, { land } = planted, sx = cellX(planted.land), sy = cellY(planted.land), line = land.columns + 1;
  if (view.tilt.sin > 0.985) return;
  const at = (i: number, j: number): Point3 => [i * sx - land.width / 2, j * sy - land.depth / 2, land.heights[j * line + i]!];
  const sides: [number, (i: number) => Point3, number, number][] = [
    [land.columns, (i) => at(i, 0), 0, -1], [land.columns, (i) => at(i, land.rows), 0, 1],
    [land.rows, (j) => at(0, j), -1, 0], [land.rows, (j) => at(land.columns, j), 1, 0],
  ];
  context.lineCap = "butt";
  for (const [count, point, nx, ny] of sides) {
    if (-(nx * view.turn.sin + ny * view.turn.cos) <= 0.02) continue;
    const points = Array.from({ length: count + 1 }, (_, i) => point(i));
    const ground = points.map(([px, py, pz]): Point => [view.x(px, py), view.y(px, py, pz)]);
    const foot = ([px, py]: Point3): Point => [view.x(px, py), view.y(px, py, SLAB)];
    const first = foot(points[0]!), last = foot(points[count]!), middle = points[count >> 1]!, away = scene.away(middle[0], middle[1]);
    context.beginPath();
    const outline = [...ground, last, first];
    trace(context, outline);
    scene.paint.record?.cover(outline, 1);
    context.closePath();
    context.fillStyle = paper;
    context.fill();
    const color = tone(away, 0.92);
    worn(scene, ground, 1.5, color);
    for (const edge of [stepped(ground[0]!, first), stepped(first, last), stepped(last, ground[count]!)]) worn(scene, edge, 1, color);
    context.beginPath();
    for (let i = 1; i < count; i += 1) {
      const [px, py, pz] = points[i]!;
      context.moveTo(...ground[i]!);
      context.lineTo(view.x(px, py), view.y(px, py, Math.max(SLAB, i % 8 ? pz - 3 - ((i * 7) % 5) : SLAB)));
    }
    context.lineWidth = 0.55;
    context.strokeStyle = tone(away, 0.55);
    context.stroke();
  }
}

/* ---- what a leaf needs, and what needs it ---- */

/** With more matches than this the rings would fill the land. */
const MOST_RINGS = 50;
export const ringsFor = (found?: ReadonlySet<number>) => !!found && found.size > 0 && found.size <= MOST_RINGS;

/** Rings the matches of a filter or search. The selected story has its own ring. */
function drawRings({ context, view, camera, planted, inside, ink, paint: { found } }: Scene, pointed: number, selected: number, discs: readonly Disc[]): void {
  if (!ringsFor(found)) return;
  context.strokeStyle = ink;
  context.lineWidth = 1.2;
  // While a leaf is pointed at, the rings step back with the land.
  context.globalAlpha = pointed < 0 ? 1 : 0.38;
  const numbers = discs.filter(({ drawn }) => drawn);
  for (const tree of planted.trees) {
    if (inside && planted.groves[tree.grove] !== inside) continue;
    for (const { leaf, at, size } of tree.grown.leaves) {
      if (leaf.index === selected || !found!.has(leaf.index)) continue;
      const px = tree.x + at[0], py = tree.y + at[1], x = view.x(px, py), y = view.y(px, py, tree.z + at[2]), radius = Math.max(8, size * camera.scale * 0.75);
      // Behind a number nothing of the ring would be left, so it goes around the number.
      const over = numbers.find((disc) => Math.hypot(disc.x - x, disc.y - y) + radius < disc.radius + CLEAR + 2);
      context.beginPath();
      context.arc(over?.x ?? x, over?.y ?? y, over ? over.radius + CLEAR + 2 : radius, 0, TAU);
      context.stroke();
    }
  }
  context.globalAlpha = 1;
  // The numbers of the groves stay readable.
  context.globalCompositeOperation = "destination-out";
  for (const { x, y, radius } of numbers) {
    context.beginPath();
    context.arc(x, y, radius + CLEAR, 0, TAU);
    context.fill();
  }
  context.globalCompositeOperation = "source-over";
}

/** Draws the links on the separate sheet, with the forest's own leaves and ring. */
export function drawLinks(context: CanvasRenderingContext2D, planted: Planted, camera: Camera, size: Size, ratio: number, paint: Paint, forest: Forest, pointed: number, selected: number, discs: readonly Disc[] = []): void {
  const scene = setScene(context, planted, camera, size, ratio, paint);
  if (camera.scale <= 0) return;
  drawRings(scene, pointed, selected, discs);
  const { view, ink, paper } = scene, { theme, labelFont } = paint, attention = css(theme.attention);
  const place = (index: number): LinkPlace | null => {
    const leaf = leafOf(planted, index);
    if (!leaf) return null;
    const { tree, drawn } = leaf, { at } = drawn, middle: Point3 = [tree.x + at[0], tree.y + at[1], tree.z + at[2]];
    return {
      at: middle, title: drawn.leaf.title, group: tree.grove, done: drawn.leaf.state === "done",
      draw: (selected) => drawBlade(scene, tree, drawn, selected ? attention : ink, selected ? theme.attention : theme.leaves[tree.grown.kind][drawn.shade]),
      ring() {
        context.beginPath();
        context.arc(view.x(middle[0], middle[1]), view.y(...middle), Math.max(9, drawn.size * camera.scale * 0.75), 0, TAU);
        context.strokeStyle = attention;
        context.lineWidth = 1.8;
        context.stroke();
      },
    };
  };
  drawLandLinks({ context, view, size, ratio, ink, paper, attention, labelFont, place, groupTitle: (grove) => planted.groves[grove]!.grove.title }, forest, pointed, selected);
}

/* ---- one tree ---- */

/** Where a leaf and its shape come to lie on the map, as the six numbers of a transform. */
function bladeAt({ view, camera }: Scene, tree: PlantedTree, drawn: DrawnLeaf): [number, number, number, number, number, number] {
  const { base, direction: [dx, dy, dz], turn } = drawn, { sin, cos } = view.turn, tilt = view.tilt;
  const u = dx * cos - dy * sin, v = -(dz * tilt.cos + (dx * sin + dy * cos) * tilt.sin), length = Math.hypot(u, v) || 0.01;
  // A leaf seen from its edge is narrow, and one that points at you is short.
  const long = clamp(length, 0.5, 1), wide = Math.min(1, 0.38 + 0.62 * Math.abs(Math.cos(camera.turn + turn) * tilt.cos + tilt.sin * 0.75));
  const k = camera.scale, ex = u / length, ey = v / length, px = tree.x + base[0], py = tree.y + base[1];
  return [ex * long * k, ey * long * k, -ey * wide * k, ex * wide * k, view.x(px, py), view.y(px, py, tree.z + base[2])];
}

/** One leaf, filled in its colour when its story is finished. It leaves the sheet turned to that leaf. */
function drawBlade(scene: Scene, tree: PlantedTree, drawn: DrawnLeaf, ink: string, color: Rgb, strength = TINT.color, presence = 1): void {
  const { context, ratio, paint: { theme } } = scene, paths = pathsOf(drawn), [a, b, c, d, e, f] = bladeAt(scene, tree, drawn);
  context.setTransform(a * ratio, b * ratio, c * ratio, d * ratio, e * ratio, f * ratio);
  if (paths.fill) {
    context.fillStyle = css(color);
    context.globalAlpha = (color === theme.ink ? TINT.ink : strength) * presence;
    context.fill(paths.fill);
  }
  context.globalAlpha = presence;
  context.fillStyle = ink;
  context.fill(paths.line);
}

/** Leaves of one tree and one presence in few strokes: the blades of each shade, then all outlines. Waiting ones stay dotted. */
function sketchBlades(scene: Scene, tree: PlantedTree, list: DrawnLeaf[], ink: string, strength: number, presence: number): void {
  if (!list.length) return;
  const { context, camera, paint: { theme } } = scene, shades = theme.leaves[tree.grown.kind], places = list.map((drawn) => bladeAt(scene, tree, drawn));
  const lay = (points: Point[], [a, b, c, d, e, f]: (typeof places)[number]) => {
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i]!, x = a * point[0] + c * point[1] + e, y = b * point[0] + d * point[1] + f;
      if (i) context.lineTo(x, y);
      else context.moveTo(x, y);
    }
  };
  const size = (list.reduce((sum, drawn) => sum + drawn.size, 0) / list.length) * camera.scale;
  context.strokeStyle = ink;
  context.lineWidth = size * SKETCH.line;
  shades.forEach((color, shade) => {
    // A blade with a whole outline is filled and outlined with the same path.
    for (const whole of [false, true]) {
      const lot = list.flatMap((drawn, i) => (drawn.shade === shade && drawn.art.fill && whole === !drawn.art.sketch.outline.length ? [i] : []));
      if (!lot.length) continue;
      context.beginPath();
      for (const i of lot) for (const blade of list[i]!.art.sketch.blades) { lay(blade, places[i]!); context.closePath(); }
      context.fillStyle = css(color);
      context.globalAlpha = (color === theme.ink ? TINT.ink : strength) * presence;
      context.fill();
      context.globalAlpha = presence;
      if (whole) context.stroke();
    }
  });
  context.globalAlpha = presence;
  for (const waiting of [false, true]) {
    if (!list.some(({ leaf }) => (leaf.state === "waiting") === waiting)) continue;
    context.beginPath();
    list.forEach(({ leaf, art: { sketch } }, i) => {
      if ((leaf.state === "waiting") !== waiting) return;
      lay(sketch.stalk, places[i]!);
      for (const line of sketch.outline) lay(line, places[i]!);
    });
    context.lineWidth = size * (waiting ? SKETCH.dot : SKETCH.line);
    if (waiting) context.setLineDash([0.1, size * 0.2]);
    context.stroke();
    if (waiting) context.setLineDash([]);
  }
}

function drawTree(scene: Scene, tree: PlantedTree): void {
  const { grown, grove, x: treeX, y: treeY, z: treeZ } = tree;
  const { context, view, camera, size, ratio, paint: { theme, excluded, quick }, paper, pen, planted, inside } = scene, { scale } = camera;
  const X = ([px, py]: Point3 | Point) => view.x(treeX + px, treeY + py), Y = ([px, py, pz]: Point3) => view.y(treeX + px, treeY + py, treeZ + pz);
  const footX = view.x(treeX, treeY), footY = view.y(treeX, treeY, treeZ), tall = grown.height * scale;
  if (footX < -tall || footX > size.width + tall || footY < -60 * scale || footY - tall * 1.2 > size.height) return;
  const other = inside && planted.groves[grove] !== inside;
  const presence = !other ? 1 : view.far(treeX, treeY) < view.far(inside.x, inside.y) ? FAINT.before : FAINT.behind;
  context.globalAlpha = presence;
  const away = scene.away(treeX, treeY), dark = scene.mark("ink", away), soft = scene.tone(away, 0.6);
  const depth = ({ at }: DrawnLeaf) => view.far(at[0], at[1]) * view.tilt.cos - at[2] * view.tilt.sin;
  const placed = grown.leaves.map((leaf) => ({ leaf, depth: depth(leaf) })).sort((a, b) => b.depth - a.depth), leaves = placed.map(({ leaf }) => leaf);
  const middle = -(grown.top * 0.8) * view.tilt.sin, behind = leaves.slice(0, placed.filter((one) => one.depth >= middle).length), before = leaves.slice(behind.length);

  const presenceOf = ({ leaf }: DrawnLeaf) => (excluded?.has(leaf.index) ? presence * FAINT.excluded : presence);
  const twigs = (list: DrawnLeaf[], waiting: boolean, strength = presence) => {
    const lot = list.filter((drawn) => (drawn.leaf.state === "waiting") === waiting && presenceOf(drawn) === strength);
    if (excluded?.size && strength === presence) twigs(list, waiting, presence * FAINT.excluded);
    if (!lot.length) return;
    context.globalAlpha = strength;
    context.beginPath();
    for (const { from, bend, base } of lot) {
      context.moveTo(X(from), Y(from));
      context.quadraticCurveTo(X(bend), Y(bend), X(base), Y(base));
    }
    context.strokeStyle = dark;
    context.lineWidth = (waiting ? 1.15 : 0.8) * pen;
    if (waiting) context.setLineDash([0.1, 2.7 * pen]);
    context.stroke();
    if (waiting) context.setLineDash([]);
    context.globalAlpha = presence;
  };
  const colors = theme.leaves[grown.kind], strength = TINT.color * lerp(1, 0.7, clamp(away, 0, 1));
  const isSmall = quick && Math.max(...leaves.map((leaf) => leaf.size)) * scale < SKETCHED;
  const blades = (list: DrawnLeaf[]) => {
    if (isSmall) {
      const strengths = excluded?.size ? [presence * FAINT.excluded, presence] : [presence];
      for (const one of strengths) sketchBlades(scene, tree, list.filter((drawn) => presenceOf(drawn) === one), dark, strength, one);
      context.globalAlpha = presence;
      return;
    }
    for (const drawn of list) {
      const color = colors[drawn.shade];
      if (scene.paint.record) {
        scene.paint.record.leaf(tree, { drawn, transform: bladeAt(scene, tree, drawn), ...pathsOf(drawn), ink: dark,
          color: css(color), strength: color === theme.ink ? TINT.ink : strength, presence: presenceOf(drawn) });
      } else drawBlade(scene, tree, drawn, dark, color, strength, presenceOf(drawn));
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.globalAlpha = presence;
  };

  const trunkAt = (z: number) => {
    const at = clamp((z / grown.top) * 10, 0, 9.99), i = Math.floor(at), a = grown.trunk[i]!, b = grown.trunk[i + 1]!;
    return { x: lerp(a.at[0], b.at[0], at - i), y: lerp(a.at[1], b.at[1], at - i), width: lerp(a.width, b.width, at - i) };
  };
  /** Whether a point of a limb's outline is still inside the wood the limb grows from. */
  const hidden = (limb: Limb, i: number, [px]: Point) => {
    if (limb.side) return i < 1;
    const z = limb.path[i]![2];
    if (z > grown.top) return false;
    const { x, y, width } = trunkAt(z);
    return Math.abs(px - X([x, y])) < width * scale * 0.96;
  };
  const curve = (points: Point[]) => {
    for (let i = 1; i < points.length - 1; i += 1) {
      const next = points[i + 1]!, end: Point = i === points.length - 2 ? next : [(points[i]![0] + next[0]) / 2, (points[i]![1] + next[1]) / 2];
      context.quadraticCurveTo(...points[i]!, ...end);
    }
  };
  const isThinned = excluded !== undefined && grown.leaves.some(({ leaf }) => excluded.has(leaf.index));
  /** Thin limbs that wait to be drawn with one pen, by its weight and strength. */
  const thin = new Map<string, { weight: number; strength: number; lines: Point[][] }>();
  const drawLimb = (limb: Limb) => {
    const middleLine = limb.path.map((point): Point => [X(point), Y(point)]);
    context.strokeStyle = dark;
    if (limb.width * scale < 0.95) {
      if (quick) {
        const weight = (limb.width < 0.2 ? 0.6 : Math.max(0.75, Math.round((limb.width * 3 * scale) / pen) / 2)) * pen, strength = context.globalAlpha, key = `${weight} ${strength}`;
        const lot = thin.get(key) ?? { weight, strength, lines: [] };
        lot.lines.push(middleLine);
        thin.set(key, lot);
        return;
      }
      context.beginPath();
      context.moveTo(...middleLine[0]!);
      curve(middleLine);
      context.lineWidth = limb.width < 0.2 ? 0.6 * pen : Math.max(0.75 * pen, limb.width * 1.5 * scale);
      context.stroke();
      if (scene.paint.record && context.lineWidth >= 1) scene.paint.record.line(curveOutline(middleLine), context.globalAlpha, context.lineWidth);
      return;
    }
    const one: Point[] = [], other: Point[] = [];
    middleLine.forEach(([px, py], i) => {
      const a = middleLine[Math.max(0, i - 1)]!, b = middleLine[Math.min(10, i + 1)]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const full = limb.width * (1 - i / 11.6) * (i === 0 ? 1.5 : i === 1 ? 1.18 : 1) * scale;
      const half = limb.parentWidth && hidden(limb, i, [px, py]) ? Math.min(full, limb.parentWidth * scale * 0.84) : full;
      const nx = ((b[1] - a[1]) / length) * half, ny = ((b[0] - a[0]) / length) * half;
      one.push([px - nx, py + ny]);
      other.push([px + nx, py - ny]);
    });
    const back = [...other].reverse();
    if (scene.paint.record) scene.paint.record.cover([...curveOutline(one), ...curveOutline(back)], context.globalAlpha, 0.5 * pen);
    context.beginPath();
    // The paper behind a limb needs fewer points than its outline.
    context.moveTo(...one[0]!);
    curve(quick ? thinned(one) : one);
    context.lineTo(...back[0]!);
    curve(quick ? thinned(back) : back);
    context.closePath();
    context.fillStyle = paper;
    context.fill();
    // The outline starts where the limb leaves the wood it grows from. Its lower side is heavier.
    let start = 9;
    const lower = one[5]![1] > other[5]![1];
    if (quick) {
      context.beginPath();
      for (const side of [one, other]) {
        let i = 0;
        while (i < 6 && hidden(limb, i, side[i]!)) i += 1;
        i = Math.max(0, i - 1);
        context.moveTo(...side[i]!);
        curve(side.slice(i));
      }
      context.lineWidth = 1.05 * pen;
      context.stroke();
      return;
    }
    for (const [side, weight] of [[one, lower ? 1.35 : 0.75], [other, lower ? 0.75 : 1.35]] as const) {
      let i = 0;
      while (i < 6 && hidden(limb, i, side[i]!)) i += 1;
      i = Math.max(0, i - 1);
      start = Math.min(start, i);
      context.beginPath();
      context.moveTo(...side[i]!);
      curve(side.slice(i));
      context.lineWidth = weight * pen;
      context.stroke();
    }
    if (limb.width * scale <= 2.2) return;
    context.beginPath();
    for (let i = Math.max(1, start); i < 8; i += 1) {
      const u = 0.25 + ((i * 37) % 10) / 22, a = one[i]!, b = other[i]!, next = middleLine[i + 1]!;
      context.moveTo(...a);
      context.quadraticCurveTo(lerp(a[0], next[0], 0.55), lerp(a[1], next[1], 0.55), lerp(a[0], b[0], u), lerp(a[1], b[1], u));
    }
    context.lineWidth = 0.5 * pen;
    context.strokeStyle = soft;
    context.stroke();
  };
  const limbs = (far: boolean) => {
    for (const limb of grown.limbs) {
      const start = limb.path[0]!, end = limb.path[10]!;
      if (view.far(end[0] - start[0], end[1] - start[1]) > 0 !== far) continue;
      // A willow's strands are most of its lines. In full they would hide the few leaves a search finds.
      if (isThinned && limb.carries?.every((index) => excluded.has(index))) context.globalAlpha = presence * FAINT.excluded;
      drawLimb(limb);
      context.globalAlpha = presence;
    }
    for (const { weight, strength, lines } of thin.values()) {
      context.beginPath();
      for (const line of lines) { context.moveTo(...line[0]!); curve(thinned(line)); }
      context.globalAlpha = strength;
      context.strokeStyle = dark;
      context.lineWidth = weight;
      context.stroke();
    }
    thin.clear();
    context.globalAlpha = presence;
  };

  for (const waiting of [false, true]) twigs(behind, waiting);
  blades(behind);
  limbs(true);
  drawTrunk();
  limbs(false);
  for (const waiting of [false, true]) twigs(before, waiting);
  blades(before);
  context.globalAlpha = 1;

  /** The trunk: a paper body, two uneven sides, bark on the side that faces you, and its foot. */
  function drawTrunk(): void {
    const points = grown.trunk.map(({ at, width }) => ({ x: X(at), y: Y(at), half: width * scale })), end = points[10]!, foot = points[0]!;
    const length = Math.hypot(end.x - foot.x, end.y - foot.y) || 1, nx = -(end.y - foot.y) / length, ny = (end.x - foot.x) / length;
    const side = (i: number, sign: number): Point => { const { x, y, half } = points[i]!; return [x + nx * half * sign, y + ny * half * sign]; };
    const steps = points.map((_, i) => i);
    context.beginPath();
    const outline = [...steps.map((i) => side(i, 1)), ...steps.reverse().map((i) => side(i, -1))];
    trace(context, outline);
    scene.paint.record?.cover(outline, context.globalAlpha, 0.6 * pen);
    context.closePath();
    context.fillStyle = paper;
    context.fill();
    context.strokeStyle = dark;
    if (quick) {
      for (const sign of [-1, 1]) {
        context.beginPath();
        for (let i = 0; i < 10; i += 1) {
          if (grown.trunk[i]!.gap && sign > 0) continue;
          context.moveTo(...side(i, sign));
          context.lineTo(...side(i + 1, sign));
        }
        if (sign > 0) {
          context.moveTo(...side(0, -1));
          context.quadraticCurveTo(foot.x, foot.y + foot.half * view.tilt.sin * 2, ...side(0, 1));
        }
        context.lineWidth = (sign > 0 ? 1.3 : 0.85) * pen;
        context.stroke();
      }
      return;
    }
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 10; i += 1) {
        const { weight, gap } = grown.trunk[i]!;
        if (gap && sign > 0) continue;
        context.lineWidth = weight * (sign > 0 ? 1.45 : 0.85) * pen;
        context.beginPath();
        context.moveTo(...side(i, sign));
        context.lineTo(...side(i + 1, sign));
        context.stroke();
      }
    }
    const { sin, cos } = view.turn, turned = (angle: number) => Math.cos(angle) * sin + Math.sin(angle) * cos > 0.05;
    if (grown.wood * scale > 1.6) {
      for (const heavy of [false, true]) {
        context.beginPath();
        for (const { line, weight } of grown.bark) {
          if (weight > 1 !== heavy) continue;
          let on = false;
          for (const [angle, z] of line) {
            if (z > grown.top || turned(angle)) { on = false; continue; }
            const { x, y, width } = trunkAt(z), at: Point3 = [x + Math.cos(angle) * width, y + Math.sin(angle) * width, z];
            if (on) context.lineTo(X(at), Y(at));
            else context.moveTo(X(at), Y(at));
            on = true;
          }
        }
        context.lineWidth = (heavy ? 1.5 : 0.6) * pen;
        context.strokeStyle = grown.kind === "birch" ? dark : soft;
        if (grown.kind === "ginkgo") context.setLineDash([0.1, 2.2 * pen]);
        context.stroke();
        if (grown.kind === "ginkgo") context.setLineDash([]);
      }
    }
    const { at: root, width } = grown.trunk[0]!;
    let on = false;
    context.beginPath();
    for (let i = 0; i <= 14; i += 1) {
      const angle = (i / 14) * TAU;
      if (turned(angle)) { on = false; continue; }
      const at: Point3 = [root[0] + Math.cos(angle) * width, root[1] + Math.sin(angle) * width, root[2]];
      if (on) context.lineTo(X(at), Y(at));
      else context.moveTo(X(at), Y(at));
      on = true;
    }
    context.lineWidth = 0.9 * pen;
    context.strokeStyle = dark;
    context.stroke();
  }
}

/** A numbered disc on each grove's near edge, moved along it when another disc is there. In a grove, only its own and hollow ones for those it needs. */
function drawDiscs({ context, planted, view, camera, paint, paper, ink, inside }: Scene): Disc[] {
  const { groves, land } = planted, radius = groves.length > 12 && !inside ? 8.5 : 10.5, discs: Disc[] = [];
  groves.forEach((grove, index) => {
    const isNeeded = !!inside && !!paint.needed?.includes(index), drawn = !inside || grove === inside || isNeeded;
    let x = 0, y = 0;
    for (const slide of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4]) {
      const angle = -Math.PI / 2 - camera.turn + slide;
      const px = clamp(grove.x + Math.cos(angle) * grove.radius, -land.width / 2, land.width / 2);
      const py = clamp(grove.y + Math.sin(angle) * grove.radius, -land.depth / 2, land.depth / 2);
      x = view.x(px, py);
      y = view.y(px, py, heightAt(land, px, py));
      if (!drawn || !discs.some((disc) => disc.drawn && Math.hypot(disc.x - x, disc.y - y) < radius * 2 + 5)) break;
    }
    discs.push({ grove: index, x, y, radius, drawn });
    if (!drawn) return;
    paint.record?.disc(x, y, radius + CLEAR);
    for (const [reach, color] of [[radius + CLEAR, paper], [radius, isNeeded ? paper : ink]] as const) {
      context.beginPath();
      context.arc(x, y, reach, 0, TAU);
      context.fillStyle = color;
      context.fill();
    }
    if (isNeeded) {
      context.lineWidth = 1.6;
      context.strokeStyle = ink;
      context.stroke();
    }
    context.font = `700 ${radius > 9 ? 12 : 10.5}px ${paint.labelFont}`;
    context.textAlign = "center";
    context.fillStyle = isNeeded ? ink : paper;
    context.fillText(String(grove.grove.no), x, y + (radius > 9 ? 4.2 : 3.7));
  });
  return discs;
}
