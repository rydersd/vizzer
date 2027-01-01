import type { Camera, Size } from "./forest/camera";
import { clamp } from "./forest/numbers";

/** Turning, tilting and zooming a land seen through a `Camera`. Every function returns a new camera and changes nothing else. */

/** A point of the land: across, along and up. */
export type Place = readonly [x: number, y: number, z: number];
/** The scales a view may have. */
export interface Limits { least: number; most: number }

/** The two ends of tilting. */
export const SIDE = 0, ABOVE = Math.PI / 2;

/** Where a place is seen, from the middle of the map, before scaling. */
function offset({ turn, tilt, x, y, z, shiftX, shiftY }: Camera, [px, py, pz]: Place): readonly [number, number] {
  const sin = Math.sin(turn), cos = Math.cos(turn), dx = px - x, dy = py - y;
  return [dx * cos - dy * sin + shiftX, shiftY - (pz - z) * Math.cos(tilt) - (dx * sin + dy * cos) * Math.sin(tilt)];
}

/** The same camera, moved so that a place is seen at an offset from the middle of the map. */
function pin(camera: Camera, place: Place, [across, down]: readonly [number, number]): Camera {
  const [nowAcross, nowDown] = offset(camera, place);
  return { ...camera, shiftX: camera.shiftX + across - nowAcross, shiftY: camera.shiftY + down - nowDown };
}

/** Looks from another angle. The place keeps its position on the screen, and its size. */
export const turnTo = (camera: Camera, place: Place, turn: number, tilt: number): Camera =>
  pin({ ...camera, turn, tilt: clamp(tilt, SIDE, ABOVE) }, place, offset(camera, place));

/** Turns and tilts by so much about a place. */
export const turnBy = (camera: Camera, place: Place, turn: number, tilt: number): Camera =>
  turnTo(camera, place, camera.turn + turn, camera.tilt + tilt);

/** Zooms at a point of the screen. A view that is already outside the limits stays there, and can only come back. */
export function zoomAt(camera: Camera, size: Size, screenX: number, screenY: number, factor: number, { least, most }: Limits): Camera {
  const scale = clamp(camera.scale * factor, Math.min(least, camera.scale), Math.max(most, camera.scale));
  if (!scale || !camera.scale) return camera;
  const moved = 1 / scale - 1 / camera.scale;
  return { ...camera, scale, shiftX: camera.shiftX + (screenX - size.width / 2) * moved, shiftY: camera.shiftY + (screenY - size.height / 2) * moved };
}

/**
 * The view at a share, from 0 to 1, of the way from one camera to another, by the shorter way round. The place moves straight
 * across the screen, so a place that both cameras show at the same point stays there.
 */
export function between(from: Camera, to: Camera, share: number, place: Place): Camera {
  if (share <= 0) return from;
  if (share >= 1 || !from.scale || !to.scale) return to;
  const mix = (a: number, b: number) => a + (b - a) * share, around = to.turn - from.turn;
  const scale = from.scale * (to.scale / from.scale) ** share, start = offset(from, place), end = offset(to, place);
  const at = (axis: 0 | 1) => mix(start[axis] * from.scale, end[axis] * to.scale) / scale;
  return pin({ ...from, turn: from.turn + Math.atan2(Math.sin(around), Math.cos(around)) * share, tilt: mix(from.tilt, to.tilt), scale }, place, [at(0), at(1)]);
}

/**
 * The same view after the map has changed its size: same angle, same zoom against the camera that fits the whole land, same place
 * in the middle. A map without room has no fitted camera. Leave it out, and carry on from the last one that had room.
 */
export const carry = (camera: Camera, oldFit: Camera, newFit: Camera): Camera =>
  newFit.scale ? { ...camera, scale: oldFit.scale ? (camera.scale / oldFit.scale) * newFit.scale : newFit.scale } : camera;
