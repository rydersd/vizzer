import { clamp } from "../forest/numbers";
import type { Camera, Layout, Point, Size } from "./types";

/** How the garden is seen: always from straight above, turned, moved and zoomed. */

const SIDES = 66, ENDS = 60;
export const ZOOMS = { least: 0.3, most: 9 };

export function toScreen({ x, y, zoom, turn }: Camera, { width, height }: Size, bedX: number, bedY: number): Point {
  const cos = Math.cos(turn) * zoom, sin = Math.sin(turn) * zoom, dx = bedX - x, dy = bedY - y;
  return [width / 2 + dx * cos - dy * sin, height / 2 + dx * sin + dy * cos];
}

export function toBed({ x, y, zoom, turn }: Camera, { width, height }: Size, screenX: number, screenY: number): Point {
  const cos = Math.cos(turn) / zoom, sin = Math.sin(turn) / zoom, dx = screenX - width / 2, dy = screenY - height / 2;
  return [x + dx * cos + dy * sin, y - dx * sin + dy * cos];
}

/**
 * A shift on the screen in the bed's own directions. The lamp stays where it is and the garden turns under it, as a tray
 * would: shadows fall to the lower right of the screen from every side.
 */
export function sunShift({ turn }: Camera, dx: number, dy: number): Point {
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return [dx * cos + dy * sin, dy * cos - dx * sin];
}

/** The whole bed, straight. */
export const fit = ({ width, height }: Pick<Layout, "width" | "height">, size: Size): Camera =>
  ({ x: width / 2, y: height / 2, zoom: Math.max(0.05, Math.min((size.width - SIDES) / width, (size.height - ENDS) / height)), turn: 0 });

/** The same camera, moved so that a point of the bed is seen at a point of the screen. */
export function pin(camera: Camera, size: Size, [bedX, bedY]: Point, [screenX, screenY]: Point): Camera {
  const [dx, dy] = sunShift(camera, screenX - size.width / 2, screenY - size.height / 2);
  return { ...camera, x: bedX - dx / camera.zoom, y: bedY - dy / camera.zoom };
}

/** Turns about a point of the bed, which keeps its place on the screen. */
export const turnAbout = (camera: Camera, size: Size, x: number, y: number, by: number): Camera =>
  pin({ ...camera, turn: camera.turn + by }, size, [x, y], toScreen(camera, size, x, y));

/** Zooms about a point of the screen. A view that is smaller than the least zoom by itself can still grow. */
export function zoomAbout(camera: Camera, size: Size, screenX: number, screenY: number, factor: number): Camera {
  const zoom = clamp(camera.zoom * factor, Math.min(ZOOMS.least, camera.zoom), ZOOMS.most);
  return pin({ ...camera, zoom }, size, toBed(camera, size, screenX, screenY), [screenX, screenY]);
}

/** Moves with the hand. It stops at the edge of the bed, but never jumps back if turning went past it. */
export function moveBy(camera: Camera, bed: Pick<Layout, "width" | "height">, dx: number, dy: number): Camera {
  const [u, v] = sunShift(camera, dx / camera.zoom, dy / camera.zoom), { x, y } = camera;
  return { ...camera, x: clamp(x - u, Math.min(0, x), Math.max(bed.width, x)), y: clamp(y - v, Math.min(0, y), Math.max(bed.height, y)) };
}

/** The shorter way from one angle to another. */
export const angleTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** True when two cameras show the same picture to within a twentieth of a pixel. */
export const isLevel = (a: Camera, b: Camera, size: Size) => (Math.abs(angleTo(a.turn, b.turn)) * Math.hypot(size.width, size.height)) / 2 < 0.05;
export const isSame = (a: Camera, b: Camera, size: Size) =>
  isLevel(a, b, size) && Math.abs(a.x - b.x) * b.zoom < 0.05 && Math.abs(a.y - b.y) * b.zoom < 0.05 && Math.abs(a.zoom / b.zoom - 1) < 1e-4;

/** What the garden turns about: the chosen pebble, or the middle of the island or bed, or of the view when that is out of sight. */
export function pivot(camera: Camera, size: Size, chosen: Point | null, middle: Point): Point {
  if (chosen) return chosen;
  const [x, y] = toScreen(camera, size, ...middle);
  return x > 0 && y > 0 && x < size.width && y < size.height ? middle : [camera.x, camera.y];
}
