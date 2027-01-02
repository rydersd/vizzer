import type { Size } from "./camera";
import type { Kind } from "./kinds";
import { hash, type Point } from "./numbers";
import type { PlantedTree } from "./plant";
import type { DrawnLeaf } from "./tree";

export const SWAY: Readonly<Record<Kind, number>> = { willow: 1.35, birch: 1.25, ginkgo: 1.1, ash: 1, sycamore: 0.85, oak: 0.75, valley: 0.65 };

export function gust(tree: { x: number; y: number }, land: { width: number }, seconds: number): number {
  const wave = 0.5 + 0.5 * Math.sin((tree.x * 0.8 + tree.y * 0.6) / land.width * 7 - seconds * 0.9)
    * Math.sin((tree.x * 0.3 - tree.y) / land.width * 4 + seconds * 0.37);
  return 0.3 + 0.7 * wave * wave;
}

/** The stalk's foot stays fixed while the blade rotates and flutters about it. */
export function sway(kind: Kind, index: number, waiting: boolean, seconds: number, wind: number): { angle: number; width: number } {
  if (!wind) return { angle: 0, width: 1 };
  const phase = hash(String(index)) / 4294967296 * 40;
  const strength = SWAY[kind] * wind * (waiting ? 0.5 : 1);
  return {
    angle: strength * (0.13 * Math.sin(seconds * 2 + phase) + 0.07 * Math.sin(seconds * 5.1 + phase * 2.7)),
    width: 1 - 0.2 * strength * Math.abs(Math.sin(seconds * 2.9 + phase * 1.7)),
  };
}

export type Transform = readonly [number, number, number, number, number, number];
export interface LeafMark {
  readonly drawn: DrawnLeaf;
  readonly transform: Transform;
  readonly line: Path2D;
  readonly fill?: Path2D;
  readonly ink: string;
  readonly color: string;
  readonly strength: number;
  readonly presence: number;
}
interface Bounds { left: number; top: number; right: number; bottom: number }
interface LeafGroup { readonly type: "leaves"; readonly tree: PlantedTree; readonly leaves: LeafMark[] }
interface Cover { readonly type: "cover"; readonly path: Path2D; readonly alpha: number }
export type LeafOperation = LeafGroup | Cover;

const overlaps = (first: Bounds, second: Bounds) => first.left <= second.right && first.right >= second.left && first.top <= second.bottom && first.bottom >= second.top;
function boxOf(points: readonly Point[], padding = 0): Bounds {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) {
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return { left: left - padding, right: right + padding, top: top - padding, bottom: bottom + padding };
}

const TILE = 64;

/** Records the painter's order only at rest. Covers need only the part of the sheet with leaves behind them. */
export class LeafRecording {
  readonly operations: LeafOperation[] = [];
  private readonly boxes = new Map<number, Bounds[]>();
  private readonly sheet: Bounds;
  private readonly columns: number;

  constructor(size: Size) {
    this.sheet = { left: 0, top: 0, right: size.width, bottom: size.height };
    this.columns = Math.ceil(size.width / TILE) + 1;
  }

  leaf(tree: PlantedTree, mark: LeafMark): void {
    const [longX, longY, wideX, wideY, x, y] = mark.transform;
    const { sketch } = mark.drawn.art;
    let left = x, right = x, top = y, bottom = y, reach = 0;
    for (const line of [sketch.stalk, ...sketch.blades, ...sketch.outline]) for (const [px, py] of line) {
      const dx = longX * px + wideX * py, dy = longY * px + wideY * py;
      left = Math.min(left, x + dx); right = Math.max(right, x + dx);
      top = Math.min(top, y + dy); bottom = Math.max(bottom, y + dy);
      reach = Math.max(reach, Math.hypot(dx, dy));
    }
    // Include the pen and the greatest displacement of the blade in a gust.
    const padding = reach * 0.3 + mark.drawn.size * Math.max(Math.hypot(longX, longY), Math.hypot(wideX, wideY)) * 0.12;
    const box = { left: left - padding, right: right + padding, top: top - padding, bottom: bottom + padding };
    if (!overlaps(box, this.sheet)) return;
    for (const tile of this.tiles(box)) {
      const boxes = this.boxes.get(tile);
      if (boxes) boxes.push(box);
      else this.boxes.set(tile, [box]);
    }
    const last = this.operations.at(-1);
    if (last?.type === "leaves" && last.tree === tree) last.leaves.push(mark);
    else this.operations.push({ type: "leaves", tree, leaves: [mark] });
  }

  /** All outlines run the same way, so overlapping covers do not cut holes in one another. */
  cover(points: readonly Point[], alpha: number, padding = 0): void {
    if (!this.boxes.size || points.length < 3 || !alpha) return;
    const bounds = boxOf(points, padding);
    if (!this.touches(bounds)) return;
    let area = 0;
    for (let i = 0; i < points.length; i += 1) {
      const from = points[i]!, to = points[(i + 1) % points.length]!;
      area += from[0] * to[1] - from[1] * to[0];
    }
    const outline = area >= 0 ? points : [...points].reverse();
    const path = this.mask(alpha);
    for (let i = 0; i < outline.length; i += 1) {
      const point = outline[i]!;
      // Extend the paper body by half the weight of its outline.
      let [x, y] = point;
      if (padding) {
        const before = outline[(i + outline.length - 1) % outline.length]!, after = outline[(i + 1) % outline.length]!;
        const dx = after[0] - before[0], dy = after[1] - before[1], length = Math.hypot(dx, dy) || 1;
        x += dy / length * padding; y -= dx / length * padding;
      }
      if (i) path.lineTo(x, y); else path.moveTo(x, y);
    }
    path.closePath();
  }

  /** A line wide enough to hide a blade has a narrow body with round joins. */
  line(points: readonly Point[], alpha: number, weight: number): void {
    if (weight < 1 || !alpha || !this.touches(boxOf(points, weight / 2))) return;
    const radius = weight / 2;
    for (let i = 1; i < points.length; i += 1) {
      const [x, y] = points[i - 1]!, [nextX, nextY] = points[i]!;
      const length = Math.hypot(nextX - x, nextY - y) || 1;
      const dx = (nextY - y) / length * radius, dy = (x - nextX) / length * radius;
      this.cover([[x + dx, y + dy], [nextX + dx, nextY + dy], [nextX - dx, nextY - dy], [x - dx, y - dy]], alpha);
    }
    const path = this.mask(alpha);
    for (const [x, y] of points) {
      path.moveTo(x + radius, y);
      path.arc(x, y, radius, 0, Math.PI * 2);
      path.closePath();
    }
  }

  disc(x: number, y: number, radius: number): void {
    const box = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
    if (!this.touches(box)) return;
    const path = this.mask(1);
    path.moveTo(x + radius, y);
    path.arc(x, y, radius, 0, Math.PI * 2);
    path.closePath();
  }

  /** Only check the tiles the cover can touch, and only leaves already recorded in them. */
  private *tiles(box: Bounds): Generator<number> {
    if (!overlaps(box, this.sheet)) return;
    const left = Math.floor(Math.max(0, box.left) / TILE), right = Math.floor(Math.min(this.sheet.right, box.right) / TILE);
    const top = Math.floor(Math.max(0, box.top) / TILE), bottom = Math.floor(Math.min(this.sheet.bottom, box.bottom) / TILE);
    for (let row = top; row <= bottom; row += 1) for (let column = left; column <= right; column += 1) yield row * this.columns + column;
  }

  private touches(box: Bounds): boolean {
    for (const tile of this.tiles(box)) if (this.boxes.get(tile)?.some((leaf) => overlaps(leaf, box))) return true;
    return false;
  }

  private mask(alpha: number): Path2D {
    const last = this.operations.at(-1);
    if (last?.type === "cover" && last.alpha === alpha) return last.path;
    const path = new Path2D();
    this.operations.push({ type: "cover", path, alpha });
    return path;
  }
}

/** The same quadratic curves as the limb's paper body, sampled for its cover. */
export function curveOutline(points: readonly Point[]): Point[] {
  const outline: Point[] = [points[0]!];
  let start = points[0]!;
  for (let i = 1; i < points.length - 1; i += 1) {
    const control = points[i]!, next = points[i + 1]!;
    const end: Point = i === points.length - 2 ? next : [(control[0] + next[0]) / 2, (control[1] + next[1]) / 2];
    for (const share of [1 / 3, 2 / 3, 1]) {
      const before = 1 - share;
      outline.push([before * before * start[0] + 2 * before * share * control[0] + share * share * end[0],
        before * before * start[1] + 2 * before * share * control[1] + share * share * end[1]]);
    }
    start = end;
  }
  return outline;
}

export function drawLeaves(context: CanvasRenderingContext2D, record: LeafRecording, land: { width: number }, size: Size, ratio: number, seconds: number, air: number): void {
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, size.width, size.height);
  for (const operation of record.operations) {
    if (operation.type === "cover") {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.globalAlpha = operation.alpha;
      context.globalCompositeOperation = "destination-out";
      context.fill(operation.path);
      context.globalCompositeOperation = "source-over";
      continue;
    }
    const wind = air * gust(operation.tree, land, seconds);
    for (const mark of operation.leaves) {
      const [longX, longY, wideX, wideY, x, y] = mark.transform;
      const { angle, width } = sway(operation.tree.grown.kind, mark.drawn.leaf.index, mark.drawn.leaf.state === "waiting", seconds, wind);
      const cos = Math.cos(angle), sin = Math.sin(angle);
      context.setTransform((longX * cos - longY * sin) * ratio, (longX * sin + longY * cos) * ratio,
        (wideX * cos - wideY * sin) * width * ratio, (wideX * sin + wideY * cos) * width * ratio, x * ratio, y * ratio);
      if (mark.fill) {
        context.globalAlpha = mark.presence * mark.strength;
        context.fillStyle = mark.color;
        context.fill(mark.fill);
      }
      context.globalAlpha = mark.presence;
      context.fillStyle = mark.ink;
      context.fill(mark.line);
    }
  }
  context.globalAlpha = 1;
}
