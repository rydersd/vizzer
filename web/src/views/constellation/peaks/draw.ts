import { project, SLAB, type Camera, type Projection, type Size } from "../forest/camera";
import { cellX, cellY, heightAt, STYLE, type Contour } from "../forest/land";
import { clamp, lerp, TAU, type Point, type Point3 } from "../forest/numbers";
import { drawLandLinks, type LinkPlace, type StoryLinks } from "../land-links";
import { bounds, type StoneMark, type GroundCover } from "./point";
import type { CutStone, LaidStone } from "./cairn";
import { stoneMiddle, type Raised, type StandingCairn } from "./raise";

/** Paints the peaks as line art, from far to near. Paper hides what stands behind a hill; stones only quiet it. */

export interface Paint { paper: string; ink: string; labelFont: string; inside?: number; excluded?: ReadonlySet<number> }
export interface Disc { peak: number; x: number; y: number; radius: number }
export interface Drawing { discs: Disc[]; stones: StoneMark[]; covers: GroundCover[] }

/** The same quieting of the other peaks and ground as the forest. */
const FAINT = { behind: 0.14, before: 0.09, lines: 0.6, excluded: 0.16 };
/** How much a stone hides of what is behind it. */
export const VEIL = { done: 0.62, open: 0.4 } as const;

/** Lines on the ground in the order they are drawn: all lighter than a finished stone's outline. */
const GROUND_LINES: readonly { style: number; weight: number; strength: number }[] = [
  ...[0.28, 0.42, 0.6, 0.85].map((weight, i) => ({ style: STYLE.minor + i, weight, strength: [0.42, 0.46, 0.5, 0.55][i]! })),
  ...[0.55, 0.8, 1.15, 1.6].map((weight, i) => ({ style: STYLE.major + i, weight, strength: [0.6, 0.66, 0.72, 0.76][i]! })),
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
  drawing: Drawing;
}

const trace = (context: CanvasRenderingContext2D, points: Point[]) => points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));

/** Both sheets use the same projection and stone painter. */
function setScene(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint): Scene {
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, size.width, size.height);
  const { land } = raised, view = project(camera, size), { sin, cos } = view.turn;
  const reach = (land.width * Math.abs(sin) + land.depth * Math.abs(cos)) / 2;
  const scene: Scene = {
    context, raised, view, camera, size, paint, drawing: { discs: [], stones: [], covers: [] },
    pen: clamp(Math.sqrt(camera.scale), 0.75, 2),
    away: (px, py) => (view.far(px, py) / reach + 1) / 2,
    tone: (away, strength) => `color-mix(in srgb, ${paint.ink} ${(strength * lerp(1, 0.5, clamp(away, 0, 1)) * 100).toFixed(1)}%, ${paint.paper})`,
  };
  context.globalAlpha = 1;
  context.lineCap = "round";
  context.lineJoin = "round";
  return scene;
}

export function drawPeaks(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint): Drawing {
  const scene = setScene(context, raised, camera, size, ratio, paint);
  if (camera.scale <= 0) return scene.drawing;
  drawGround(scene);
  drawSlab(scene);
  scene.drawing.discs = drawDiscs(scene);
  return scene.drawing;
}

export function drawLinks(context: CanvasRenderingContext2D, raised: Raised, camera: Camera, size: Size, ratio: number, paint: Paint, attention: string, links: StoryLinks, pointed: number, selected: number): void {
  const scene = setScene(context, raised, camera, size, ratio, paint);
  if (camera.scale <= 0) return;
  const place = (index: number): LinkPlace | null => {
    if (index < 0) return null;
    for (const cairn of raised.cairns) {
      const laid = cairn.stones.find(({ stone }) => stone.index === index);
      if (!laid) continue;
      const at = stoneMiddle(cairn, laid);
      return {
        at, title: laid.stone.title, group: cairn.peak, done: laid.stone.done,
        draw: (selected) => drawStone(scene, cairn, laid, 0, 1, selected ? attention : paint.ink),
        // In a pile, a dotted outline alone is hard to find.
        ring() {
          context.beginPath();
          context.arc(scene.view.x(at[0], at[1]), scene.view.y(...at), Math.max(9, laid.cut.wide * camera.scale * 0.7), 0, TAU);
          context.strokeStyle = attention;
          context.lineWidth = 1.8;
          context.stroke();
        },
      };
    }
    return null;
  };
  drawLandLinks({ context, view: scene.view, size, ratio, ink: paint.ink, paper: paint.paper, attention, labelFont: paint.labelFont, place, groupTitle: (peak) => raised.peaks[peak]!.peak.title }, links, pointed, selected);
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

/** The land in strips from far to near. Each hides what is behind it, then carries its lines and cairns. */
function drawGround(scene: Scene): void {
  const { context, raised, view, paint } = scene, { land, cairns, peaks } = raised;
  const { sin, cos } = view.turn, byRow = Math.abs(cos) >= Math.abs(sin), down = (byRow ? cos : sin) > 0;
  const strips = byRow ? land.rows : land.columns, across = byRow ? land.columns : land.rows;
  const sx = cellX(land), sy = cellY(land), line = land.columns + 1;
  const place = (i: number, j: number): Point => {
    const px = i * sx - land.width / 2, py = j * sy - land.depth / 2;
    return [view.x(px, py), view.y(px, py, land.heights[j * line + i]!)];
  };
  // A peak never hides its own cairns: they wait until the near side of its top is drawn.
  const standing = Array.from({ length: strips }, (): StandingCairn[] => []);
  for (const cairn of cairns) {
    const { x, y, top } = peaks[cairn.peak]!, near = (byRow ? y : x) + (down ? -top : top);
    const edge = (near + (byRow ? land.depth : land.width) / 2) / (byRow ? sy : sx);
    // The strip that meets the edge of the top must be painted too, in either direction.
    standing[clamp(down ? Math.ceil(edge) - 1 : Math.floor(edge), 0, strips - 1)]!.push(cairn);
  }
  for (let v = 0; v < strips; v += 1) {
    const strip = down ? strips - 1 - v : v;
    context.beginPath();
    let last = byRow ? [place(0, strip), place(0, strip + 1)] : [place(strip, 0), place(strip + 1, 0)], back = [last[0]!], front = [last[1]!], isForward = true;
    // Cells that face the same way are one outline. One direction for all outlines, so none cuts a hole in its neighbour.
    const close = () => {
      const polygon = isForward ? [...front, ...back.reverse()] : [...back, ...front.reverse()];
      trace(context, polygon);
      context.closePath();
      scene.drawing.covers.push({ polygon, bounds: bounds(polygon) });
    };
    for (let u = 1; u <= across; u += 1) {
      const now = byRow ? [place(u, strip), place(u, strip + 1)] : [place(strip, u), place(strip + 1, u)];
      const [ax, ay] = last[0]!, [bx, by] = last[1]!, [cx, cy] = now[0]!, [dx, dy] = now[1]!;
      const faces = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax) + (dx - ax) * (cy - ay) - (dy - ay) * (cx - ax) > 0;
      if (faces !== isForward) {
        if (back.length > 1) close();
        back = [last[0]!]; front = [last[1]!]; isForward = faces;
      }
      back.push(now[0]!); front.push(now[1]!);
      last = now;
    }
    close();
    context.fillStyle = context.strokeStyle = paint.paper;
    context.fill();
    context.lineWidth = 0.8;
    context.stroke();
    // The sheet's far edge goes on with the first strip, before anything nearer covers it.
    if (!v) worn(scene, Array.from({ length: across + 1 }, (_, u) => (byRow ? place(u, down ? strips : 0) : place(down ? strips : 0, u))), 1.1, scene.tone(1, 0.9));
    drawLines(scene, (byRow ? land.byRow : land.byColumn)[strip]!, byRow ? scene.away(0, (strip + 0.5) * sy - land.depth / 2) : scene.away((strip + 0.5) * sx - land.width / 2, 0));
    standing[strip]!.sort((a, b) => view.far(b.x, b.y) - view.far(a.x, a.y)).forEach((cairn) => drawCairn(scene, cairn));
  }
}

function drawLines({ context, view, pen, tone, paint }: Scene, lines: Contour[], away: number): void {
  const lots = new Map<number, Contour[]>();
  for (const one of lines) {
    const lot = lots.get(one[6]);
    if (lot) lot.push(one);
    else lots.set(one[6], [one]);
  }
  for (const { style, weight, strength } of GROUND_LINES) {
    const lot = lots.get(style);
    if (!lot) continue;
    context.beginPath();
    let endX = NaN, endY = NaN, endZ = NaN;
    for (const [x1, y1, z1, x2, y2, z2] of lot) {
      // Most pieces go on where the last one ended. A large land has tens of thousands.
      if (x1 !== endX || y1 !== endY || z1 !== endZ) context.moveTo(view.x(x1, y1), view.y(x1, y1, z1));
      [endX, endY, endZ] = [x2, y2, z2];
      context.lineTo(view.x(x2, y2), view.y(x2, y2, z2));
    }
    context.lineWidth = weight * pen;
    context.strokeStyle = tone(away, strength * ((paint.inside ?? -1) >= 0 ? FAINT.lines : 1));
    context.stroke();
  }
}

/** The edges of the land: its cut sides towards the viewer, and a plain line on the sides. */
function drawSlab(scene: Scene): void {
  const { context, raised: { land }, view, paint, tone } = scene, sx = cellX(land), sy = cellY(land), line = land.columns + 1;
  const at = (i: number, j: number): Point3 => [i * sx - land.width / 2, j * sy - land.depth / 2, land.heights[j * line + i]!];
  const sides: [number, (i: number) => Point3, number, number][] = [
    [land.columns, (i) => at(i, 0), 0, -1], [land.columns, (i) => at(i, land.rows), 0, 1],
    [land.rows, (j) => at(0, j), -1, 0], [land.rows, (j) => at(land.columns, j), 1, 0],
  ];
  for (const [count, point, nx, ny] of sides) {
    const above = view.tilt.cos < 1e-10;
    if (!above && -(nx * view.turn.sin + ny * view.turn.cos) <= 0.02) continue;
    const points = Array.from({ length: count + 1 }, (_, i) => point(i));
    const ground = points.map(([px, py, pz]): Point => [view.x(px, py), view.y(px, py, pz)]);
    const foot = points.map(([px, py]): Point => [view.x(px, py), view.y(px, py, SLAB)]), middle = points[count >> 1]!, away = scene.away(middle[0], middle[1]);
    // From straight above the cut sides have no surface, only the land's edges.
    if (above) { worn(scene, ground, 1.1, tone(away, 0.9)); continue; }
    context.beginPath();
    const polygon = [...ground, foot[count]!, foot[0]!];
    trace(context, polygon);
    scene.drawing.covers.push({ polygon, bounds: bounds(polygon) });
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

/** The outline around a stone's corners. */
function around(corners: Corner[]): Corner[] {
  const sorted = [...corners].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Corner[]) => {
    const out: Corner[] = [];
    for (const corner of list) {
      while (out.length > 1) {
        const a = out.at(-2)!, b = out.at(-1)!;
        if ((b[0] - a[0]) * (corner[1] - a[1]) - (b[1] - a[1]) * (corner[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(corner);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The same rounded corners for the painter and the finder. */
function chips(points: Point[], backwards = false): { start: Point; corner: Point; end: Point }[] {
  const CHIP = 0.24, count = points.length, at = (i: number) => points[(i + count) % count]!;
  return Array.from({ length: count }, (_, j) => {
    const i = backwards ? count - 1 - j : j, step = backwards ? -1 : 1, corner = at(i), [x, y] = corner, [ax, ay] = at(i - step), [bx, by] = at(i + step);
    return { start: [lerp(x, ax, CHIP), lerp(y, ay, CHIP)], corner, end: [lerp(x, bx, CHIP), lerp(y, by, CHIP)] };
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

/** The inner side of a thick outline: uneven, and heavier underneath so the stone has weight. */
function innerLine(outline: Corner[], weight: number, { nib }: CutStone): Point[] {
  const x = outline.reduce((sum, corner) => sum + corner[0], 0) / outline.length, y = outline.reduce((sum, corner) => sum + corner[1], 0) / outline.length;
  return outline.map(([px, py], i) => {
    const length = Math.hypot(px - x, py - y) || 1, u = (px - x) / length, v = (py - y) / length;
    const thick = Math.min(length * 0.6, weight * (1.05 + 0.6 * v) * nib[i % nib.length]!);
    return [px - u * thick, py - v * thick];
  });
}

function drawCairn(scene: Scene, cairn: StandingCairn): void {
  const { view, camera, size } = scene, x = view.x(cairn.x, cairn.y), y = view.y(cairn.x, cairn.y, cairn.z), room = (cairn.height + cairn.foot) * camera.scale;
  if (x < -room || x > size.width + room || y < -room || y - room > size.height) return;
  const away = scene.away(cairn.x, cairn.y) * 0.6;
  const depth = ({ at }: LaidStone) => view.far(at[0], at[1]) * view.tilt.cos - at[2] * view.tilt.sin;
  const inside = scene.raised.peaks[scene.paint.inside ?? -1];
  const presence = !inside || scene.raised.peaks[cairn.peak] === inside ? 1 : view.far(cairn.x, cairn.y) < view.far(inside.x, inside.y) ? FAINT.before : FAINT.behind;
  for (const laid of [...cairn.stones].sort((a, b) => depth(b) - depth(a))) drawStone(scene, cairn, laid, away, presence * (scene.paint.excluded?.has(laid.stone.index) ? FAINT.excluded : 1));
  scene.context.globalAlpha = 1;
}

function drawStone({ context, view, camera: { scale }, paint, tone, drawing }: Scene, cairn: StandingCairn, laid: LaidStone, away: number, presence: number, highlight?: string): void {
  const { stone, cut } = laid, [X, Y, Z] = stoneMiddle(cairn, laid);
  const seen = cut.corners.map(([x, y, z], i): Corner => [view.x(X + x, Y + y), view.y(X + x, Y + y, Z + z), i]), outline = around(seen);
  const weight = clamp(Math.min(cut.wide * 0.135, cut.tall * 0.42) * scale, 1.35, 5), dark = highlight ?? tone(away, 0.97), plain = outline.map(([x, y]): Point => [x, y]);
  // A few pixels wide, chipped corners and a heavy underside would not show.
  const small = cut.wide * scale <= 6;
  const corners = small ? [] : chips(plain);
  context.beginPath();
  if (small) { trace(context, plain); context.closePath(); } else chipped(context, corners);
  if (!highlight) {
    const polygon = small ? plain : corners.flatMap(({ start, corner, end }) => {
      // Subdivide the very curve the pen follows, to less than a twentieth of a pixel.
      const steps = Math.max(1, Math.ceil(Math.sqrt(Math.hypot(start[0] - 2 * corner[0] + end[0], start[1] - 2 * corner[1] + end[1]) / 0.2)));
      return Array.from({ length: steps + 1 }, (_, i): Point => {
        const t = i / steps, u = 1 - t;
        return [u * u * start[0] + 2 * u * t * corner[0] + t * t * end[0], u * u * start[1] + 2 * u * t * corner[1] + t * t * end[1]];
      });
    });
    drawing.stones.push({ index: stone.index, peak: cairn.peak, polygon, bounds: bounds(polygon), after: drawing.covers.length });
  }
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
  if (small) {
    context.lineWidth = weight * 0.95;
    context.strokeStyle = dark;
    context.stroke();
    return;
  }
  context.beginPath();
  chipped(context, corners);
  chipped(context, chips(innerLine(outline, weight, cut), true));
  context.fillStyle = dark;
  context.fill();

  context.beginPath();
  const middle = (axis: 0 | 1) => cut.rim.reduce((sum, i) => sum + cut.corners[i]![axis], 0) / cut.rim.length, mx = middle(0), my = middle(1);
  const near = (i: number) => view.far(cut.corners[i]![0] - mx, cut.corners[i]![1] - my) / Math.max(cut.wide, cut.deep) < 0.12 + view.tilt.sin * view.tilt.sin * 0.5;
  cut.rim.forEach((from, i) => {
    const to = cut.rim[(i + 1) % cut.rim.length]!;
    if (near(from) && near(to)) trace(context, [from, to].map((corner): Point => [seen[corner]![0], seen[corner]![1]]));
  });
  for (const [from, to, length] of cut.seams) {
    const belly = cut.corners[to]!, [ax, ay] = seen[from]!, [bx, by] = seen[to]!;
    if (view.far(belly[0], belly[1]) < -0.12 * cut.deep) trace(context, [[ax, ay], [lerp(ax, bx, length), lerp(ay, by, length)]]);
  }
  context.lineWidth = Math.max(0.55, weight * 0.24);
  context.strokeStyle = highlight ?? tone(away, 0.62);
  context.stroke();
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
