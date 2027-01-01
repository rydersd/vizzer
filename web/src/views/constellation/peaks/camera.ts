import { project, SLAB, type Camera, type Size } from "../forest/camera";
import { heightAt } from "../forest/land";
import type { Raised } from "./raise";

const START = { turn: -0.27, tilt: 0.47 };
const SIDE = 28, ENDS = 22;

/** The camera that shows the whole land and every cairn. */
export function fitPeaks({ land, cairns }: Raised, size: Size): Camera {
  const flat = { ...START, scale: 1, x: 0, y: 0, z: 0, shiftX: 0, shiftY: 0 }, { x, y, tilt } = project(flat, { width: 0, height: 0 });
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const include = (px: number, py: number, pz: number, half = 0) => {
    const u = x(px, py), v = y(px, py, pz);
    left = Math.min(left, u - half); right = Math.max(right, u + half);
    top = Math.min(top, v - half * tilt.sin); bottom = Math.max(bottom, v + half * tilt.sin);
  };
  const ends = [-land.width / 2, land.width / 2], sides = [-land.depth / 2, land.depth / 2];
  for (let i = 0; i <= land.columns; i += 4) for (const py of sides) { const px = (i / land.columns - 0.5) * land.width; include(px, py, heightAt(land, px, py)); }
  for (let j = 0; j <= land.rows; j += 4) for (const px of ends) { const py = (j / land.rows - 0.5) * land.depth; include(px, py, heightAt(land, px, py)); }
  for (const px of ends) for (const py of sides) include(px, py, SLAB);
  for (const cairn of cairns) include(cairn.x, cairn.y, cairn.z + cairn.height, cairn.foot);
  const scale = Math.max(0, Math.min((size.width - 2 * SIDE) / (right - left), (size.height - 2 * ENDS) / (bottom - top)));
  return { ...flat, scale, shiftX: -(left + right) / 2, shiftY: -(top + bottom) / 2 };
}
