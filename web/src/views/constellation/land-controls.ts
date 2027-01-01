import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

/** How far a drag of one pixel and a press of an arrow key turn and tilt, in radians. */
const DRAG = { turn: 0.0065, tilt: 0.005 }, KEY = { turn: 0.12, tilt: 0.08 };
/** A press that moves less than this, in pixels, is no drag. */
const DRAG_FROM = 4;
const ARROWS: Record<string, readonly [turn: number, tilt: number]> = {
  ArrowLeft: [-KEY.turn, 0], ArrowRight: [KEY.turn, 0], ArrowUp: [0, KEY.tilt], ArrowDown: [0, -KEY.tilt],
};

/** How much one press of plus or minus zooms, and one pixel of scrolling or of pinching on a trackpad. */
const KEY_ZOOM = 1.2, SCROLL_ZOOM = 0.0016, PINCH_ZOOM = 0.01;
const ZOOMS: Record<string, number> = { "+": KEY_ZOOM, "=": KEY_ZOOM, "-": 1 / KEY_ZOOM, _: 1 / KEY_ZOOM };

export interface Point { x: number; y: number }
/** What Safari says while two fingers pinch on a trackpad. Other browsers send a wheel event with the control key. */
interface GestureEvent extends UIEvent { scale: number; clientX: number; clientY: number }

export interface LandControls {
  turn(by: number, tilt: number): void;
  /** Zooms at a point of the window. Fingers that go elsewhere meanwhile take the land along. */
  zoom(at: Point, factor: number, to?: Point): void;
  /** Keys only move a land that is ready to be seen. */
  ready(): boolean;
  keyCentre(): Point;
  press(): void;
  /** The last pointer was released. Only a press may pick something on the land. */
  release(event: PointerEvent, isPress: boolean): void;
  hover(event: PointerEvent): void;
  leave(): void;
}

/** Turns the mouse, fingers and keys into movement of any land. */
export function useLandControls(canvas: RefObject<HTMLCanvasElement | null>, callbacks: LandControls) {
  // The listeners stay on the canvas while the view gives them new callbacks.
  const latest = useRef(callbacks);
  useLayoutEffect(() => { latest.current = callbacks; });
  /** The fingers or the mouse on the map, each where it came down and where it was last, and whether they have begun to move it. */
  const pressed = useRef(new Map<number, { down: Point; last: Point }>()), moving = useRef(false);

  const press = (event: PointerEvent) => {
    // A second finger zooms. A third one, or another mouse button, does nothing.
    if (event.button > 0 || pressed.current.size > (event.pointerType === "touch" ? 1 : 0)) return;
    const at = { x: event.clientX, y: event.clientY };
    if (pressed.current.size) moving.current = true;
    latest.current.press();
    pressed.current.set(event.pointerId, { down: at, last: at });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const move = (event: PointerEvent) => {
    const finger = pressed.current.get(event.pointerId), to = { x: event.clientX, y: event.clientY };
    if (!finger) { if (event.pointerType !== "touch") latest.current.hover(event); return; }
    // While another button is held, the browser does not say that the first one was released.
    if (!(event.buttons & 1)) { release(event); return; }
    const other = [...pressed.current].find(([pointer]) => pointer !== event.pointerId)?.[1].last;
    const { down, last } = finger, from = other || moving.current ? last : down;
    finger.last = to;
    if (!other && !moving.current && Math.hypot(to.x - down.x, to.y - down.y) < DRAG_FROM) return;
    moving.current = true;
    canvas.current!.dataset.dragging = "true";
    if (!other) { latest.current.turn((to.x - from.x) * DRAG.turn, (to.y - from.y) * DRAG.tilt); return; }
    const before = Math.hypot(from.x - other.x, from.y - other.y), after = Math.hypot(to.x - other.x, to.y - other.y);
    latest.current.zoom({ x: (from.x + other.x) / 2, y: (from.y + other.y) / 2 }, before && after ? after / before : 1, { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 });
  };
  const release = (event: PointerEvent) => {
    const finger = pressed.current.get(event.pointerId);
    if (!finger || !pressed.current.delete(event.pointerId) || pressed.current.size) return;
    // The last way the pointer went may come with its release only.
    const isPress = event.type === "pointerup" && !moving.current && Math.hypot(event.clientX - finger.down.x, event.clientY - finger.down.y) < DRAG_FROM;
    moving.current = false;
    delete canvas.current!.dataset.dragging;
    latest.current.release(event, isPress);
  };
  const pressKey = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key], factor = ZOOMS[event.key];
    if (!(arrow || factor) || !latest.current.ready() || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    if (arrow) { latest.current.turn(...arrow); return; }
    latest.current.zoom(latest.current.keyCentre(), factor!);
  };

  // Not through React, which may not keep the page from scrolling or zooming itself.
  useEffect(() => {
    const sheet = canvas.current!, listening = new AbortController(), options = { passive: false, signal: listening.signal };
    let reached = 1, pinching = false;
    sheet.addEventListener("wheel", (event) => {
      event.preventDefault();
      // Should a browser send both kinds of event for one pinch, only the gesture counts.
      if (pinching && event.ctrlKey) return;
      // Some mice report lines or pages and not pixels.
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
      latest.current.zoom({ x: event.clientX, y: event.clientY }, Math.exp(-pixels * (event.ctrlKey ? PINCH_ZOOM : SCROLL_ZOOM)));
    }, options);
    const gesture = (event: Event) => {
      event.preventDefault();
      pinching = event.type !== "gestureend";
      const { scale, clientX, clientY } = event as GestureEvent;
      // On a touch screen the fingers themselves are followed.
      if (event.type === "gesturechange" && !pressed.current.size && scale > 0) latest.current.zoom({ x: clientX, y: clientY }, scale / reached);
      reached = event.type === "gesturechange" ? scale : 1;
    };
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) sheet.addEventListener(type, gesture, options);
    return () => listening.abort();
  }, []);

  return {
    onPointerDown: press, onPointerMove: move, onPointerUp: release, onPointerCancel: release,
    onLostPointerCapture: release, onPointerLeave: () => latest.current.leave(), onKeyDown: pressKey,
  };
}
