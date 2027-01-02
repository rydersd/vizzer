import { clamp, lerp, type Point } from "../forest/numbers";

interface Bounds { left: number; right: number; top: number; bottom: number }
export interface GroundCover { polygon: Point[]; bounds: Bounds }
/** The outline that was painted, and which ground was already on the sheet then. */
export interface StoneMark extends GroundCover { index: number; peak: number; after: number }

export function bounds(polygon: Point[]): Bounds {
  const xs = polygon.map(([x]) => x), ys = polygon.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}
const within = ({ left, right, top, bottom }: Bounds, x: number, y: number, reach = 0) => x >= left - reach && x <= right + reach && y >= top - reach && y <= bottom + reach;

export function contains(polygon: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j]!, [bx, by] = polygon[i]!;
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  }
  return inside;
}

/** The nearest point of an outline, with points inside counting as distance zero. */
function nearest(polygon: Point[], x: number, y: number): { at: Point; distance: number } {
  if (contains(polygon, x, y)) return { at: [x, y], distance: 0 };
  let at: Point = [x, y], distance = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const [ax, ay] = polygon[i]!, [bx, by] = polygon[(i + 1) % polygon.length]!, dx = bx - ax, dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const px = ax + dx * t, py = ay + dy * t, away = Math.hypot(x - px, y - py);
    if (away < distance) { at = [px, py]; distance = away; }
  }
  return { at, distance };
}

/** The nearest place of a stone's outline that still shows, looked for in steps of two pixels. */
function nearestShown(polygon: Point[], x: number, y: number, reach: number, isHidden: (x: number, y: number) => boolean): number {
  let closest = Infinity;
  polygon.forEach(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length]!, steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 2);
    for (let step = 0; step < steps; step += 1) {
      const px = lerp(ax, bx, step / steps), py = lerp(ay, by, step / steps), away = Math.hypot(x - px, y - py);
      if (away <= reach && away < closest && !isHidden(px, py)) closest = away;
    }
  });
  return closest;
}

/** Only ground painted after a stone can hide it. Within an outline, the last stone on the sheet wins. */
export function stoneAt({ stones, covers }: { stones: readonly StoneMark[]; covers: readonly GroundCover[] }, x: number, y: number, { inside = -1, reach = 8, excluded }: { inside?: number; reach?: number; excluded?: ReadonlySet<number> } = {}): number {
  let found = -1, closest = Infinity;
  for (let i = stones.length - 1; i >= 0; i -= 1) {
    const stone = stones[i]!;
    if (excluded?.has(stone.index) || (inside >= 0 && stone.peak !== inside) || !within(stone.bounds, x, y, reach)) continue;
    const { at: [px, py], distance } = nearest(stone.polygon, x, y);
    if (distance > reach || distance >= closest) continue;
    const isHidden = (px: number, py: number) => {
      for (let later = stone.after; later < covers.length; later += 1) if (within(covers[later]!.bounds, px, py) && contains(covers[later]!.polygon, px, py)) return true;
      return false;
    };
    const shown = isHidden(px, py) ? nearestShown(stone.polygon, x, y, reach, isHidden) : distance;
    if (shown === 0) return stone.index;
    if (shown >= closest) continue;
    found = stone.index;
    closest = shown;
  }
  return found;
}
