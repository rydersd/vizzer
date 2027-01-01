import { project, type Camera, type Size } from "./camera";
import { heightAt, type Land } from "./land";
import type { Point3 } from "./numbers";
import type { Planted } from "./plant";

/** Finds the leaf under the pointer. */

/** The least distance from a leaf's middle that still counts, in pixels. */
const REACH = 8;
/** How far apart places on the way to the viewer are looked at. */
const STEP = 3;

/** Whether the ground stands between a place and the viewer. */
function behindGround(land: Land, { turn, tilt }: Camera, [x, y, z]: Point3): boolean {
  const sin = Math.sin(turn), cos = Math.cos(turn), rise = Math.tan(Math.min(tilt, 1.55));
  for (let away = STEP; ; away += STEP) {
    const px = x - sin * away, py = y - cos * away;
    if (Math.abs(px) > land.width / 2 || Math.abs(py) > land.depth / 2) return false;
    if (heightAt(land, px, py) > z + away * rise) return true;
  }
}

export interface Among {
  /** In a grove only its own leaves count. */
  inside?: number;
  /** How far beside a leaf the point may be, in pixels. */
  reach?: number;
  /** Stories the filters exclude do not count. */
  excluded?: ReadonlySet<number>;
}
/** The story whose leaf is nearest to a point of the map and within reach of it, or -1. */
export function leafAt({ trees, groves, land }: Planted, camera: Camera, size: Size, x: number, y: number, { inside = -1, reach = REACH, excluded }: Among = {}): number {
  const view = project(camera, size);
  let found = -1, nearest = Infinity;
  for (const tree of trees) {
    if (groves[inside] && tree.grove !== inside) continue;
    for (const { at, size: long, leaf } of tree.grown.leaves) {
      if (excluded?.has(leaf.index)) continue;
      const place: Point3 = [tree.x + at[0], tree.y + at[1], tree.z + at[2]];
      const away = Math.hypot(view.x(place[0], place[1]) - x, view.y(...place) - y);
      if (away >= nearest || away > Math.max(reach, long * camera.scale) || behindGround(land, camera, place)) continue;
      found = leaf.index;
      nearest = away;
    }
  }
  return found;
}
