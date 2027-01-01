import { fit, SLAB, type Angle, type Camera, type Size } from "../forest/camera";
import { cellX, cellY, heightAt } from "../forest/land";
import type { Raised } from "./raise";

export const START: Angle = { turn: -0.27, tilt: 0.47 };
const SIDE = 28, ENDS = 22;
/** The same room and nearest view as a grove. */
const PEAK_SIDE = 60, PEAK_ENDS = 45, PEAK_SHARE = 0.1, PEAK_CLOSEST = 5;

/** The camera that shows the whole land and every cairn. */
export const fitPeaks = ({ land, cairns }: Raised, size: Size, angle: Angle = START): Camera => fit(size, angle, [SIDE, ENDS], (include) => {
  const ends = [-land.width / 2, land.width / 2], sides = [-land.depth / 2, land.depth / 2];
  for (let i = 0; i <= land.columns; i += 4) for (const py of sides) { const px = (i / land.columns - 0.5) * land.width; include(px, py, heightAt(land, px, py)); }
  for (let j = 0; j <= land.rows; j += 4) for (const px of ends) { const py = (j / land.rows - 0.5) * land.depth; include(px, py, heightAt(land, px, py)); }
  for (const px of ends) for (const py of sides) include(px, py, SLAB);
  for (const cairn of cairns) include(cairn.x, cairn.y, cairn.z + cairn.height, cairn.foot);
});

/** Shows the top of one peak, its number and every cairn on it. */
export function fitPeak({ land, peaks, cairns }: Raised, index: number, size: Size, angle: Angle): Camera {
  const { x, y, top } = peaks[index]!, sx = cellX(land), sy = cellY(land);
  // Include the corners of the ground cells under the top and its number, even between samples.
  const reach = top * 1.12, room = reach + Math.hypot(sx, sy);
  const camera = fit(size, angle, [Math.min(PEAK_SIDE, size.width * PEAK_SHARE), Math.min(PEAK_ENDS, size.height * PEAK_SHARE)], (include) => {
    for (let j = Math.max(0, Math.floor((y - room + land.depth / 2) / sy)); j <= Math.min(land.rows, Math.ceil((y + room + land.depth / 2) / sy)); j += 1) {
      for (let i = Math.max(0, Math.floor((x - room + land.width / 2) / sx)); i <= Math.min(land.columns, Math.ceil((x + room + land.width / 2) / sx)); i += 1) {
        const px = i * sx - land.width / 2, py = j * sy - land.depth / 2;
        if (Math.hypot(px - x, py - y) <= room) include(px, py, land.heights[j * (land.columns + 1) + i]!);
      }
    }
    for (const cairn of cairns) if (cairn.peak === index) {
      include(cairn.x, cairn.y, cairn.z, cairn.foot);
      include(cairn.x, cairn.y, cairn.z + cairn.height, cairn.foot);
    }
  });
  return { ...camera, scale: Math.min(camera.scale, PEAK_CLOSEST) };
}
