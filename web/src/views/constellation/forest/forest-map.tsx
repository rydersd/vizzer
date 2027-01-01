import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from "react";

import { ABOVE } from "../land-movement";
import { fitGrove, project, START, type Camera, type Size } from "./camera";
import { drawForest, drawLinks, type Disc, type Paint } from "./draw";
import { heightAt } from "./land";
import type { Forest } from "./model";
import { clamp, type Point3 } from "./numbers";
import { inPieces, leafPlace, plant, type Planted, type Seeds } from "./plant";
import { leafAt } from "./point";
import { blend, forestTheme, sixDigits, type ForestTheme, type ReadColor, type Rgb } from "./theme";
import { createView, type Frame, type View } from "./view";

/** Reads a colour in any way CSS can write it, by painting one pixel with it. */
function colorReader(): ReadColor {
  let pixel: CanvasRenderingContext2D | null = null;
  return (written, behind) => {
    const known = sixDigits(written);
    if (known || !CSS.supports("color", written)) return known;
    pixel ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    if (!pixel) return null;
    pixel.clearRect(0, 0, 1, 1);
    // A word that only means something on the page leaves it see-through.
    pixel.fillStyle = "transparent";
    pixel.fillStyle = written;
    pixel.fillRect(0, 0, 1, 1);
    const [red, green, blue, cover] = pixel.getImageData(0, 0, 1, 1).data;
    return cover ? blend(behind, [red!, green!, blue!], cover / 255).map(Math.round) as Rgb : null;
  };
}

/** The page's theme as it is now. */
function readTheme(): ForestTheme {
  const page = getComputedStyle(document.documentElement);
  return forestTheme((name) => page.getPropertyValue(name), colorReader());
}

/** Calls back when the page's colours change, by its own choice or the computer's. */
function onColorChange(changed: () => void): () => void {
  const observer = new MutationObserver(changed), dark = matchMedia("(prefers-color-scheme: dark)");
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  for (const sheet of document.querySelectorAll("style[data-vizzer-scheme]")) observer.observe(sheet, { attributes: true, attributeFilter: ["media"] });
  dark.addEventListener("change", changed);
  return () => { observer.disconnect(); dark.removeEventListener("change", changed); };
}

/** Waits until the frame that shows the list and "Drawing the forest" is on the screen. */
const nextPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

/** With more stories than this, drawing can take longer than an answer may (60 ms). */
const LARGE = 500;

/** From the side you still look down a little, so that the ground can be seen. */
const FROM_THE_SIDE = 0.16;
/** How far a drag of one pixel and a press of an arrow key turn and tilt, in radians. */
const DRAG = { turn: 0.0065, tilt: 0.005 }, KEY = { turn: 0.12, tilt: 0.08 };
/** A press that moves less than this, in pixels, is no drag. */
const DRAG_FROM = 4;
/** How far beside a grove's number a mouse and a finger may press, in pixels from its middle. */
const PRESS = { mouse: 14, touch: 24 };
/** How far beside a leaf a finger may press. */
const TAP = 20;
/** A grove is entered from a height that shows its trees and its ground. */
const ENTER = { least: 0.2, most: 0.75 };
const ARROWS: Record<string, readonly [turn: number, tilt: number]> = {
  ArrowLeft: [-KEY.turn, 0], ArrowRight: [KEY.turn, 0], ArrowUp: [0, KEY.tilt], ArrowDown: [0, -KEY.tilt],
};

/** How much one press of plus or minus zooms, and one pixel of scrolling or of pinching on a trackpad. */
const KEY_ZOOM = 1.2, SCROLL_ZOOM = 0.0016, PINCH_ZOOM = 0.01;
const ZOOMS: Record<string, number> = { "+": KEY_ZOOM, "=": KEY_ZOOM, "-": 1 / KEY_ZOOM, _: 1 / KEY_ZOOM };

interface Point { x: number; y: number }
/** Where a place of the land is on the map. */
function seen(camera: Camera, [x, y, z]: Point3, size: Size): Point {
  const at = project(camera, size);
  return { x: at.x(x, y), y: at.y(x, y, z) };
}
/** What Safari says while two fingers pinch on a trackpad. Other browsers send a wheel event with the control key. */
interface GestureEvent extends UIEvent { scale: number; clientX: number; clientY: number }

export type Goal = "above" | "side" | "whole";
export interface MapControls {
  look(from: Goal): void;
  /** Goes to a grove, by its place in the list. */
  enter(grove: number): void;
}
interface Props {
  forest: Forest;
  seeds: Seeds;
  hidden: boolean;
  selected: number;
  /** The stories the filters exclude. The same set as long as its stories are the same. */
  excluded: ReadonlySet<number>;
  /** The grove the owner is in, by its place in the list, or -1. */
  inside: number;
  /** The owner pressed the number of a grove. */
  onGrove(grove: number): void;
  /** The pointer came to the number of a grove, or to none (-1). */
  onNumber(grove: number): void;
  /** The land was drawn, with its numbers at these places. Called for every frame, so it may not change with the rendering. */
  onDrawn(discs: readonly Disc[]): void;
  /** The pointer came to the leaf of a story, or to none (-1). Says whether the leaf is in the lower half of the map. */
  onLeaf(story: number, low: boolean): void;
  /** The owner pressed the leaf of a story. */
  onStory(story: number): void;
  /** What is shown over the land. */
  children?: ReactNode;
  controls: Ref<MapControls>;
}

/** The land with its trees. The canvas is painted here and never by React. */
export function ForestMap({ forest, seeds, hidden, selected, excluded, inside, onGrove, onNumber, onDrawn, onLeaf, onStory, children, controls }: Props) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), planted = useRef<Planted | null>(null);
  /** A sheet over the land, for the links of the selected story and of what is pointed at: the land itself is not drawn again. */
  const over = useRef<HTMLCanvasElement>(null), pointed = useRef(-1), isBlank = useRef(true);
  const theme = useRef<ForestTheme>(null), plantedFrom = useRef<Forest>(null), plantedSeeds = useRef<Seeds>(null);
  theme.current ??= readTheme();
  const [roughness, setRoughness] = useState(theme.current.roughness);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");
  const view = useRef<View>(null), story = useRef(selected), within = useRef(inside), without = useRef(excluded), discs = useRef<Disc[]>([]), nextFrame = useRef(0);
  /** The fingers or the mouse on the map, each where it came down and where it was last, and whether they have begun to move it. */
  const pressed = useRef(new Map<number, { down: Point; last: Point }>()), moving = useRef(false);
  view.current ??= createView();
  story.current = selected;
  within.current = inside;
  without.current = excluded;

  /** Where the map is on the page now. */
  const room = (): Frame => {
    const { left, top } = box.current!.getBoundingClientRect();
    return { left, top, width: box.current!.clientWidth, height: box.current!.clientHeight, window: { width: window.innerWidth, height: window.innerHeight } };
  };
  const paint = (): Paint => ({ theme: theme.current!, labelFont: getComputedStyle(box.current!).fontFamily, inside: within.current, needed: plantedFrom.current?.groves[within.current]?.needs.map(({ grove }) => grove), excluded: without.current });
  /** Draws what lies over the land, on a sheet of the land's size. */
  const drawOver = () => {
    const sheet = over.current, land = canvas.current, context = sheet?.getContext("2d");
    const empty = pointed.current < 0 && story.current < 0;
    if (!sheet || !land || !context || !planted.current || (empty && isBlank.current)) return;
    isBlank.current = empty;
    const frame = room(), camera = view.current!.at(frame, performance.now());
    if (!camera) return;
    if (sheet.width !== land.width) sheet.width = land.width;
    if (sheet.height !== land.height) sheet.height = land.height;
    sheet.style.width = land.style.width;
    sheet.style.height = land.style.height;
    drawLinks(context, planted.current, camera, frame, window.devicePixelRatio || 1, paint(), plantedFrom.current!, pointed.current, story.current);
  };
  /** Points at the leaf of a story, or at none. */
  const point = (to: number, y = 0) => {
    if (to === pointed.current) return;
    pointed.current = to;
    if (to < 0) delete canvas.current!.dataset.faded;
    else canvas.current!.dataset.faded = "true";
    onLeaf(to, y > room().height / 2);
    drawOver();
  };
  const draw = () => {
    cancelAnimationFrame(nextFrame.current);
    nextFrame.current = 0;
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !planted.current) return;
    const frame = room(), ratio = window.devicePixelRatio || 1;
    const { canvas: sheet } = context, width = Math.round(frame.width * ratio), height = Math.round(frame.height * ratio);
    const camera = view.current!.at(frame, performance.now());
    if (!camera) return;
    if (sheet.width !== width) sheet.width = width;
    if (sheet.height !== height) sheet.height = height;
    // In whole pixels like the drawing, or the browser would stretch it a little and blur its lines.
    sheet.style.width = `${frame.width}px`;
    sheet.style.height = `${frame.height}px`;
    discs.current = drawForest(context, planted.current, camera, frame, ratio, paint());
    const { x, y } = seen(camera, held(), frame);
    sheet.dataset.held = `${x} ${y}`;
    drawOver();
    onDrawn(discs.current);
    if (view.current!.flying()) drawSoon();
  };
  /** However many events come in, the land is drawn once for each frame of the screen. */
  const drawSoon = () => { nextFrame.current ||= requestAnimationFrame(draw); };

  /** What the land turns about: the leaf of the selected story, or the middle of the grove, or its own centre. */
  const centre = (): Point3 => {
    const { land, groves } = planted.current!, grove = groves[within.current];
    return grove ? [grove.x, grove.y, grove.z] : [0, 0, heightAt(land, 0, 0)];
  };
  const held = () => leafPlace(planted.current!, story.current) ?? centre();
  const turn = (by: number, tilt: number) => {
    if (!planted.current) return;
    point(-1);
    view.current!.turn(held(), by, tilt);
    drawSoon();
  };
  /** Zooms at a point of the window. Fingers that go elsewhere meanwhile take the land along. */
  const zoom = ({ x, y }: Point, factor: number, to: Point = { x, y }) => {
    const frame = room();
    // The map may have another place on the page than in the last drawing.
    if (!planted.current || !view.current!.at(frame, performance.now())) return;
    point(-1);
    view.current!.zoom(x - frame.left, y - frame.top, factor);
    view.current!.slide(to.x - x, to.y - y);
    drawSoon();
  };
  const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Shows a grove whole. */
  const goTo = (grove: number, tilt: number, turned = view.current!.angle().turn, still = isStill()) => {
    const land = planted.current!, { x, y, z } = land.groves[grove]!;
    point(-1);
    view.current!.look({ turn: turned, tilt }, null, [x, y, z], performance.now(), still, (size, angle) => fitGrove(land, grove, size, angle));
    drawSoon();
  };
  const enter = (grove: number) => { if (planted.current?.groves[grove]) goTo(grove, clamp(view.current!.angle().tilt, ENTER.least, ENTER.most)); };
  useImperativeHandle(controls, () => ({
    enter,
    look(from) {
      if (!planted.current) return;
      point(-1);
      const now = view.current!.angle(), still = isStill();
      if (from === "whole") {
        view.current!.look(START, null, centre(), performance.now(), still);
        drawSoon();
        return;
      }
      // From above, the land lies along the page, whichever way round is nearer.
      const angle = from === "above" ? { turn: Math.round(now.turn / Math.PI) * Math.PI, tilt: ABOVE } : { turn: now.turn, tilt: FROM_THE_SIDE };
      const leaf = leafPlace(planted.current, story.current);
      if (!leaf && planted.current.groves[within.current]) { goTo(within.current, angle.tilt, angle.turn); return; }
      view.current!.look(angle, leaf, centre(), performance.now(), still);
      drawSoon();
    },
  }), []);

  const press = (event: PointerEvent) => {
    // A second finger zooms. A third one, or another mouse button, does nothing.
    if (event.button > 0 || pressed.current.size > (event.pointerType === "touch" ? 1 : 0)) return;
    const at = { x: event.clientX, y: event.clientY };
    if (pressed.current.size) moving.current = true;
    point(-1);
    onNumber(-1);
    pressed.current.set(event.pointerId, { down: at, last: at });
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  /** The number of a grove under the pointer. */
  const discAt = ({ clientX, clientY, pointerType }: PointerEvent): Disc | undefined => {
    const { left, top } = box.current!.getBoundingClientRect(), reach = pointerType === "touch" ? PRESS.touch : PRESS.mouse;
    const away = ({ x, y }: Disc) => Math.hypot(x + left - clientX, y + top - clientY);
    return discs.current.filter((disc) => disc.drawn && away(disc) <= reach).sort((a, b) => away(a) - away(b))[0];
  };
  /** The pointer goes over the land without a button pressed. */
  const hover = (event: PointerEvent) => {
    const disc = discAt(event);
    if (disc) canvas.current!.dataset.number = "true";
    else delete canvas.current!.dataset.number;
    onNumber(disc?.grove ?? -1);
    const frame = room(), x = event.clientX - frame.left, y = event.clientY - frame.top, camera = view.current!.at(frame, performance.now());
    if (!planted.current || !camera || view.current!.flying()) return;
    const leaf = disc ? -1 : leafAt(planted.current, camera, frame, x, y, { inside: within.current, excluded: without.current });
    if (leaf !== pointed.current) point(leaf, y);
  };
  const leave = () => { delete canvas.current!.dataset.number; onNumber(-1); point(-1); };
  const move = (event: PointerEvent) => {
    const finger = pressed.current.get(event.pointerId), to = { x: event.clientX, y: event.clientY };
    if (!finger) { if (event.pointerType !== "touch") hover(event); return; }
    // While another button is held, the browser does not say that the first one was released.
    if (!(event.buttons & 1)) { release(event); return; }
    const other = [...pressed.current].find(([pointer]) => pointer !== event.pointerId)?.[1].last;
    const { down, last } = finger, from = other || moving.current ? last : down;
    finger.last = to;
    if (!other && !moving.current && Math.hypot(to.x - down.x, to.y - down.y) < DRAG_FROM) return;
    moving.current = true;
    canvas.current!.dataset.dragging = "true";
    if (!other) { turn((to.x - from.x) * DRAG.turn, (to.y - from.y) * DRAG.tilt); return; }
    const before = Math.hypot(from.x - other.x, from.y - other.y), after = Math.hypot(to.x - other.x, to.y - other.y);
    zoom({ x: (from.x + other.x) / 2, y: (from.y + other.y) / 2 }, before && after ? after / before : 1, { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 });
  };
  const release = (event: PointerEvent) => {
    const finger = pressed.current.get(event.pointerId);
    if (!finger || !pressed.current.delete(event.pointerId) || pressed.current.size) return;
    // The last way the pointer went may come with its release only.
    const isPress = event.type === "pointerup" && !moving.current && Math.hypot(event.clientX - finger.down.x, event.clientY - finger.down.y) < DRAG_FROM, disc = isPress ? discAt(event) : undefined;
    moving.current = false;
    delete canvas.current!.dataset.dragging;
    if (disc) { onGrove(disc.grove); return; }
    const frame = room(), camera = view.current!.at(frame, performance.now());
    if (!isPress || !planted.current || !camera) return;
    const leaf = leafAt(planted.current, camera, frame, event.clientX - frame.left, event.clientY - frame.top,
      { inside: within.current, excluded: without.current, ...(event.pointerType === "touch" ? { reach: TAP } : {}) });
    if (leaf >= 0) onStory(leaf);
  };
  const pressKey = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key], factor = ZOOMS[event.key];
    if (!(arrow || factor) || !planted.current || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    if (arrow) { turn(...arrow); return; }
    // Keys have no pointer: they zoom at the selected leaf if it can be seen, or else at the middle of the map.
    const { left, top, width, height } = room(), camera = view.current!.at(room(), performance.now()), leaf = leafPlace(planted.current, story.current);
    const at = camera && leaf ? seen(camera, leaf, { width, height }) : null, inside = at && at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height;
    zoom(inside ? { x: left + at.x, y: top + at.y } : { x: left + width / 2, y: top + height / 2 }, factor!);
  };

  // A flight goes about one place. With another story there is another place, so it ends where it is.
  useEffect(() => { view.current!.stop(); point(-1); drawOver(); }, [selected]);
  useEffect(() => { if (excluded.has(pointed.current)) point(-1); drawSoon(); }, [excluded]);

  useEffect(() => {
    const work = new AbortController();
    const make = async () => {
      // Other lines for the same trees: the drawing stays until they are ready, already in the new colours.
      const same = plantedFrom.current === forest && plantedSeeds.current === seeds;
      if (!same) setState("drawing");
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      planted.current = await inPieces(plant(forest, seeds, roughness), work.signal);
      work.signal.throwIfAborted();
      plantedFrom.current = forest;
      plantedSeeds.current = seeds;
      view.current!.show(planted.current, same);
      if (!same) point(-1);
      // Other land or trees: the owner stays in the grove, wherever it stands now.
      if (!same && planted.current.groves[within.current]) {
        view.current!.at(room(), performance.now());
        goTo(within.current, view.current!.angle().tilt, view.current!.angle().turn, true);
      }
      draw();
      canvas.current!.dataset.ready = "true";
      setState("drawn");
    };
    make().catch((error: unknown) => {
      if (work.signal.aborted) return;
      console.error("Vizzer forest:", error);
      setState("failed");
    });
    return () => work.abort();
  }, [forest, seeds, roughness]);

  useEffect(() => {
    let changes = 0, drawnChanges = 0;
    // A theme with another typeface changes the size as well. One drawing does for both.
    const sizes = new ResizeObserver(() => {
      if (drawnChanges !== changes) return;
      const { width, height } = canvas.current!, ratio = window.devicePixelRatio || 1;
      if (width !== Math.round(box.current!.clientWidth * ratio) || height !== Math.round(box.current!.clientHeight * ratio)) draw();
    });
    sizes.observe(box.current!);
    const stopColors = onColorChange(async () => {
      const change = changes += 1;
      theme.current = readTheme();
      setRoughness(theme.current.roughness);
      // A large forest lets the page change first and follows it.
      if ((planted.current?.groves ?? []).reduce((sum, { grove }) => sum + grove.total, 0) > LARGE) await nextPaint();
      if (change !== changes) return;
      drawnChanges = change;
      draw();
    });
    // The numbers on the land take the theme's font once it is there. A drawing that is still to come will have it.
    const fontsCame = () => { if (drawnChanges === changes) draw(); };
    document.fonts.addEventListener("loadingdone", fontsCame);
    return () => { sizes.disconnect(); stopColors(); document.fonts.removeEventListener("loadingdone", fontsCame); cancelAnimationFrame(nextFrame.current); };
  }, []);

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
      zoom({ x: event.clientX, y: event.clientY }, Math.exp(-pixels * (event.ctrlKey ? PINCH_ZOOM : SCROLL_ZOOM)));
    }, options);
    const gesture = (event: Event) => {
      event.preventDefault();
      pinching = event.type !== "gestureend";
      const { scale, clientX, clientY } = event as GestureEvent;
      // On a touch screen the fingers themselves are followed.
      if (event.type === "gesturechange" && !pressed.current.size && scale > 0) zoom({ x: clientX, y: clientY }, scale / reached);
      reached = event.type === "gesturechange" ? scale : 1;
    };
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) sheet.addEventListener(type, gesture, options);
    return () => listening.abort();
  }, []);

  return <div className="forest-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="application" tabIndex={0}
      aria-label={`Forest map of ${forest.groves.length} ${forest.groves.length === 1 ? "grove" : "groves"}. Left and right arrows turn it, up and down arrows tilt it, plus and minus zoom.`}
      onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onPointerLeave={leave} onKeyDown={pressKey} />
    <canvas ref={over} className="forest-over" aria-hidden="true" />
    {children}
    {state === "drawing" && <p className="forest-wait">Drawing the forest…</p>}
    {state === "failed" && <p className="forest-wait">The forest could not be drawn. The list still holds every grove.</p>}
  </div>;
}
