import { heightAt } from "./land";
import type { Planted } from "./plant";

/** How the land is seen: turned about its upright axis, tilted, scaled and shifted. */
export interface Camera {
  turn: number;
  /** 0 from the side, a quarter turn from straight above. */
  tilt: number;
  scale: number;
  x: number;
  y: number;
  z: number;
  shiftX: number;
  shiftY: number;
}

export interface Size { width: number; height: number }

export interface Projection {
  x(px: number, py: number): number;
  y(px: number, py: number, pz: number): number;
  /** Distance away from the viewer. */
  far(px: number, py: number): number;
  turn: { sin: number; cos: number };
  tilt: { sin: number; cos: number };
}

export type Angle = Pick<Camera, "turn" | "tilt">;
/** Where the forest is seen from at first. */
export const START: Angle = { turn: -0.5, tilt: 0.56 };
const SIDE = 28, ENDS = 22;
/** Depth of the slab of ground below the land's lowest point. */
export const SLAB = -14;

export function project(camera: Camera, size: Size): Projection {
  const turn = { sin: Math.sin(camera.turn), cos: Math.cos(camera.turn) }, tilt = { sin: Math.sin(camera.tilt), cos: Math.cos(camera.tilt) };
  return {
    turn, tilt,
    x: (px, py) => size.width / 2 + ((px - camera.x) * turn.cos - (py - camera.y) * turn.sin + camera.shiftX) * camera.scale,
    y: (px, py, pz) => size.height / 2
      - ((pz - camera.z) * tilt.cos + ((px - camera.x) * turn.sin + (py - camera.y) * turn.cos) * tilt.sin - camera.shiftY) * camera.scale,
    far: (px, py) => px * turn.sin + py * turn.cos,
  };
}

/** The camera that shows the whole land and every tree from an angle. */
export function fitCamera(planted: Planted, size: Size, { turn, tilt: lean }: Angle = START): Camera {
  const flat = { turn, tilt: lean, scale: 1, x: 0, y: 0, z: 0, shiftX: 0, shiftY: 0 };
  const { x, y, tilt } = project(flat, { width: 0, height: 0 }), { land, trees } = planted;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const include = (px: number, py: number, pz: number, half = 0) => {
    const u = x(px, py), v = y(px, py, pz);
    left = Math.min(left, u - half); right = Math.max(right, u + half);
    top = Math.min(top, v - half * tilt.sin); bottom = Math.max(bottom, v + half * tilt.sin);
  };
  const ends = [-land.width / 2, land.width / 2], sides = [-land.depth / 2, land.depth / 2];
  for (let i = 0; i <= land.columns; i += 4) for (const py of sides) { const px = (i / land.columns - 0.5) * land.width; include(px, py, heightAt(land, px, py)); }
  for (let j = 0; j <= land.rows; j += 4) for (const px of ends) { const py = (j / land.rows - 0.5) * land.depth; include(px, py, heightAt(land, px, py)); }
  for (const px of ends) for (const py of sides) { include(px, py, 0); include(px, py, SLAB); }
  for (const { x: px, y: py, z, grown } of trees) include(px, py, z + grown.height, grown.half);
  const scale = Math.max(0, Math.min((size.width - 2 * SIDE) / (right - left), (size.height - 2 * ENDS) / (bottom - top)));
  return { ...flat, scale, shiftX: -(left + right) / 2, shiftY: -(top + bottom) / 2 };
}
