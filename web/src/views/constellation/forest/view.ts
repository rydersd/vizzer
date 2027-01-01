import { between, carry, turnBy, turnTo, type Place } from "../land-movement";
import { fitCamera, START, type Angle, type Camera, type Size } from "./camera";
import type { Planted } from "./plant";

/** Holds how the land is seen, and moves it. Input and drawing stay outside. */

/** The map's place on the page, and the size of the window around it. */
export interface Frame extends Size { left: number; top: number; window: Size }

const FLIGHT_MS = 520;

export interface View {
  /** Shows another land: whole, and from the angle the last one was seen from. */
  show(planted: Planted): void;
  /** Takes the map's place on the page and returns the camera for this moment, or null while there is nothing to see. */
  at(frame: Frame, now: number): Camera | null;
  /** Turns and tilts at once. */
  turn(place: Place, turn: number, tilt: number): void;
  /** Goes to an angle: about a place that stays where it is, or to the whole land. */
  look(angle: Angle, about: Place | null, centre: Place, now: number, still: boolean): void;
  angle(): Angle;
  flying(): boolean;
}

export function createView(): View {
  let planted: Planted | null = null, camera: Camera | null = null, frame: Frame | null = null;
  let flight: { from: Camera; to: Camera; place: Place; started: number } | null = null;

  /** Everything seen so far, put into a new frame. */
  const settle = (next: Frame) => {
    if (!planted || !next.width || !next.height) return;
    const last = frame;
    frame = next;
    if (!camera || !last) { camera = fitCamera(planted, next, camera ?? START); return; }
    if (last.left === next.left && last.top === next.top && last.width === next.width && last.height === next.height) return;
    const move = last.window.width === next.window.width && last.window.height === next.window.height
      // Only the room on the page changed, as when a story opens: the land stays where it is.
      ? (seen: Camera): Camera => ({
        ...seen,
        shiftX: seen.shiftX + (last.left + last.width / 2 - next.left - next.width / 2) / seen.scale,
        shiftY: seen.shiftY + (last.top + last.height / 2 - next.top - next.height / 2) / seen.scale,
      })
      : (seen: Camera) => carry(seen, fitCamera(planted!, last, seen), fitCamera(planted!, next, seen));
    camera = move(camera);
    if (flight) flight = { ...flight, from: move(flight.from), to: move(flight.to) };
  };

  return {
    show(next) {
      const same = planted && planted.land.width === next.land.width && planted.trees.every((tree, i) => tree.x === next.trees[i]?.x && tree.y === next.trees[i]?.y && tree.z === next.trees[i]?.z);
      planted = next;
      // Other lines for the same land change nothing about the view.
      if (same || !camera) return;
      flight = null;
      if (frame) camera = fitCamera(next, frame, camera);
    },
    at(next, now) {
      settle(next);
      if (flight) {
        const share = Math.min(1, Math.max(0, (now - flight.started) / FLIGHT_MS));
        camera = between(flight.from, flight.to, 1 - (1 - share) ** 3, flight.place);
        if (share === 1) flight = null;
      }
      return camera;
    },
    turn(place, turn, tilt) {
      flight = null;
      if (camera) camera = turnBy(camera, place, turn, tilt);
    },
    look(angle, about, centre, now, still) {
      if (!camera || !planted || !frame) return;
      const to = about ? turnTo(camera, about, angle.turn, angle.tilt) : fitCamera(planted, frame, angle);
      if (still) { camera = to; flight = null; } else flight = { from: camera, to, place: about ?? centre, started: now };
    },
    angle: () => camera ?? START,
    flying: () => flight !== null,
  };
}
