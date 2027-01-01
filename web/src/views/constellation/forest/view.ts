import { between, carry, turnBy, turnTo, zoomAt, type Place } from "../land-movement";
import { fitCamera, START, type Angle, type Camera, type Size } from "./camera";
import type { Planted } from "./plant";

/** Holds how the land is seen, and moves it. Input and drawing stay outside. */

/** The map's place on the page, and the size of the window around it. */
export interface Frame extends Size { left: number; top: number; window: Size }

/** The camera that shows something whole in so much room, from an angle. */
export type Fit = (size: Size, angle: Angle) => Camera;

const FLIGHT_MS = 520;
/** The closest view: here a tree of middle size fills the map. */
const CLOSEST = 9;

export interface View {
  /** Shows another land whole, from the angle the last one was seen from. The same land with other lines keeps its view. */
  show(planted: Planted, same: boolean): void;
  /** Takes the map's place on the page and returns the camera for this moment, or null where there is no room to draw. */
  at(frame: Frame, now: number): Camera | null;
  /** Turns and tilts at once. */
  turn(place: Place, turn: number, tilt: number): void;
  /** Zooms at a point of the map, from the whole land to a single tree. */
  zoom(x: number, y: number, factor: number): void;
  /** Moves the land over the map, in pixels. */
  slide(across: number, down: number): void;
  /** Goes to an angle: about a place that stays where it is, or to a view that fits the whole land or a part of it. */
  look(angle: Angle, about: Place | null, centre: Place, now: number, still: boolean, fit?: Fit): void;
  /** Ends a flight where it is. */
  stop(): void;
  angle(): Angle;
  flying(): boolean;
}

export function createView(): View {
  // The camera belongs to `home`, the room it was fitted to. Only what is drawn is moved to the room there is now.
  let planted: Planted | null = null, camera: Camera | null = null, home: Frame | null = null, room: Frame | null = null;
  const whole: Fit = (size, angle) => fitCamera(planted!, size, angle);
  /** What was last shown whole. Another window size keeps the view in proportion to it. */
  let shown = whole;
  let flight: { from: Camera; to: Camera; place: Place; fit: Fit | null; started: number } | null = null;

  /** The same view from another room on the page: every place stays where it is on the page. */
  const moved = (seen: Camera, from: Frame, to: Frame): Camera => ({
    ...seen,
    shiftX: seen.shiftX + (from.left + from.width / 2 - to.left - to.width / 2) / seen.scale,
    shiftY: seen.shiftY + (from.top + from.height / 2 - to.top - to.height / 2) / seen.scale,
  });

  const settle = (next: Frame) => {
    if (!camera || !home || !room) {
      camera = fitCamera(planted!, next, camera ?? START);
      home = room = next;
      return;
    }
    const wider = next.window.width - room.window.width, higher = next.window.height - room.window.height;
    room = next;
    if (!wider && !higher) return;
    // A story may cover a part of the room now, so the home grows with the window and not with what is left of it.
    const last = home, now: Frame = { ...next, width: Math.max(next.width, last.width + wider), height: Math.max(next.height, last.height + higher) };
    const fitted = (seen: Camera) => carry(seen, shown(last, seen), shown(now, seen));
    home = now;
    camera = fitted(camera);
    if (!flight) return;
    const from = fitted(flight.from), { to, place, fit } = flight;
    // Two angles can fit differently, so a place that stays is held again from the new start.
    flight = { ...flight, from, to: fit ? fit(now, to) : turnTo(from, place, to.turn, to.tilt) };
  };

  return {
    show(next, same) {
      planted = next;
      if (same || !camera || !room) return;
      flight = null;
      shown = whole;
      home = room;
      camera = whole(room, camera);
    },
    at(next, now) {
      if (!planted || !fitCamera(planted, next).scale) return null;
      settle(next);
      if (flight) {
        const share = Math.min(1, Math.max(0, (now - flight.started) / FLIGHT_MS));
        camera = between(flight.from, flight.to, 1 - (1 - share) ** 3, flight.place);
        if (share === 1) flight = null;
      }
      return moved(camera!, home!, next);
    },
    turn(place, turn, tilt) {
      flight = null;
      if (camera) camera = turnBy(camera, place, turn, tilt);
    },
    zoom(x, y, factor) {
      flight = null;
      if (!camera || !planted || !home || !room) return;
      const least = fitCamera(planted, room, camera).scale;
      camera = zoomAt(camera, home, x + room.left - home.left, y + room.top - home.top, factor, { least, most: Math.max(least, CLOSEST) });
    },
    slide(across, down) {
      flight = null;
      if (camera?.scale) camera = { ...camera, shiftX: camera.shiftX + across / camera.scale, shiftY: camera.shiftY + down / camera.scale };
    },
    look(angle, about, centre, now, still, fit = whole) {
      if (!camera || !planted || !home || !room) return;
      if (!about) { camera = moved(camera, home, room); home = room; shown = fit; }
      const to = about ? turnTo(camera, about, angle.turn, angle.tilt) : fit(room, angle);
      flight = still ? null : { from: camera, to, place: about ?? centre, fit: about ? null : fit, started: now };
      if (still) camera = to;
    },
    stop() { flight = null; },
    angle: () => camera ?? START,
    flying: () => flight !== null,
  };
}
