import { heightAt } from "./land";
import { TAU } from "./numbers";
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
/** The room around a single grove, and the closest view of one: a small tree alone would be huge. */
const GROVE_SIDE = 60, GROVE_ENDS = 45, GROVE_CLOSEST = 5;
/** A small map gives no more than this share of itself to each side. */
const GROVE_SHARE = 0.1;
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

/** Takes in a point of the land, or a round thing at it that is so wide. */
type Include = (x: number, y: number, z: number, half?: number) => void;

/** The camera that shows all that is included, with room around it. */
export function fit(size: Size, { turn, tilt: lean }: Angle, [side, ends]: readonly [number, number], includeAll: (include: Include) => void): Camera {
  const flat = { turn, tilt: lean, scale: 1, x: 0, y: 0, z: 0, shiftX: 0, shiftY: 0 };
  const { x, y, tilt } = project(flat, { width: 0, height: 0 });
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  includeAll((px, py, pz, half = 0) => {
    const u = x(px, py), v = y(px, py, pz);
    left = Math.min(left, u - half); right = Math.max(right, u + half);
    top = Math.min(top, v - half * tilt.sin); bottom = Math.max(bottom, v + half * tilt.sin);
  });
  const scale = Math.max(0, Math.min((size.width - 2 * side) / (right - left), (size.height - 2 * ends) / (bottom - top)));
  return { ...flat, scale, shiftX: -(left + right) / 2, shiftY: -(top + bottom) / 2 };
}

/** The camera that shows the whole land and every tree from an angle. */
export const fitCamera = ({ land, trees }: Planted, size: Size, angle: Angle = START): Camera => fit(size, angle, [SIDE, ENDS], (include) => {
  const ends = [-land.width / 2, land.width / 2], sides = [-land.depth / 2, land.depth / 2];
  for (let i = 0; i <= land.columns; i += 4) for (const py of sides) { const px = (i / land.columns - 0.5) * land.width; include(px, py, heightAt(land, px, py)); }
  for (let j = 0; j <= land.rows; j += 4) for (const px of ends) { const py = (j / land.rows - 0.5) * land.depth; include(px, py, heightAt(land, px, py)); }
  for (const px of ends) for (const py of sides) { include(px, py, 0); include(px, py, SLAB); }
  for (const { x: px, y: py, z, grown } of trees) include(px, py, z + grown.height, grown.half);
});

/** The camera that shows one grove, by its place in the list, from an angle. */
export function fitGrove({ land, groves, trees }: Planted, index: number, size: Size, angle: Angle): Camera {
  const { x, y, radius } = groves[index]!;
  const camera = fit(size, angle, [Math.min(GROVE_SIDE, size.width * GROVE_SHARE), Math.min(GROVE_ENDS, size.height * GROVE_SHARE)], (include) => {
    for (let i = 0; i < 16; i += 1) {
      const px = x + Math.cos((i / 16) * TAU) * radius, py = y + Math.sin((i / 16) * TAU) * radius;
      include(px, py, heightAt(land, px, py));
    }
    for (const tree of trees) if (tree.grove === index) { include(tree.x, tree.y, tree.z); include(tree.x, tree.y, tree.z + tree.grown.height, tree.grown.half); }
  });
  return { ...camera, scale: Math.min(camera.scale, GROVE_CLOSEST) };
}
