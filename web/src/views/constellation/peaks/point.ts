import { clamp, type Point } from "../forest/numbers";

interface Bounds { left: number; right: number; top: number; bottom: number }
export interface GroundCover { polygon: Point[]; bounds: Bounds }
/** The outline that was painted, and which ground was already on the sheet then. */
export interface StoneMark extends GroundCover { index: number; peak: number; after: number }

export function bounds(polygon: Point[]): Bounds {
  const xs = polygon.map(([x]) => x), ys = polygon.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}
const within = ({ left, right, top, bottom }: Bounds, x: number, y: number, reach = 0) => x >= left - reach && x <= right + reach && y >= top - reach && y <= bottom + reach;

function contains(polygon: Point[], x: number, y: number): boolean {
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

/** Only ground painted after a stone can hide it. Within an outline, the last stone on the sheet wins. */
export function stoneAt({ stones, covers }: { stones: readonly StoneMark[]; covers: readonly GroundCover[] }, x: number, y: number, { inside = -1, reach = 8 }: { inside?: number; reach?: number } = {}): number {
  let found = -1, closest = Infinity;
  for (let i = stones.length - 1; i >= 0; i -= 1) {
    const stone = stones[i]!;
    if ((inside >= 0 && stone.peak !== inside) || !within(stone.bounds, x, y, reach)) continue;
    const { at: [px, py], distance } = nearest(stone.polygon, x, y);
    if (distance > reach || distance >= closest) continue;
    if (covers.slice(stone.after).some((cover) => within(cover.bounds, px, py) && contains(cover.polygon, px, py))) continue;
    if (distance === 0) return stone.index;
    found = stone.index;
    closest = distance;
  }
  return found;
}
