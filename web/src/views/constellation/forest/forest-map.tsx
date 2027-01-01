import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react";

import { ABOVE } from "../land-movement";
import { project } from "./camera";
import { drawForest } from "./draw";
import { heightAt } from "./land";
import type { Forest } from "./model";
import type { Point3 } from "./numbers";
import { inPieces, leafPlace, plant, type Planted, type Seeds } from "./plant";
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
const ARROWS: Record<string, readonly [turn: number, tilt: number]> = {
  ArrowLeft: [-KEY.turn, 0], ArrowRight: [KEY.turn, 0], ArrowUp: [0, KEY.tilt], ArrowDown: [0, -KEY.tilt],
};

export type Side = "above" | "side";
export interface MapControls { look(from: Side): void }

/** The land with its trees. The canvas is painted here and never by React. */
export function ForestMap({ forest, seeds, hidden, selected, controls }: { forest: Forest; seeds: Seeds; hidden: boolean; selected: number; controls: Ref<MapControls> }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), planted = useRef<Planted | null>(null);
  const theme = useRef<ForestTheme>(null), plantedFrom = useRef<Forest>(null), plantedSeeds = useRef<Seeds>(null);
  theme.current ??= readTheme();
  const [roughness, setRoughness] = useState(theme.current.roughness);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");
  const view = useRef<View>(null), story = useRef(selected), nextFrame = useRef(0), drag = useRef<{ pointer: number; x: number; y: number; moving: boolean } | null>(null);
  view.current ??= createView();
  story.current = selected;

  const draw = () => {
    cancelAnimationFrame(nextFrame.current);
    nextFrame.current = 0;
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !planted.current) return;
    const { left, top } = box.current.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    const frame: Frame = { left, top, width: box.current.clientWidth, height: box.current.clientHeight, window: { width: window.innerWidth, height: window.innerHeight } };
    const { canvas: sheet } = context, width = Math.round(frame.width * ratio), height = Math.round(frame.height * ratio);
    const camera = view.current!.at(frame, performance.now());
    if (!camera) return;
    if (sheet.width !== width) sheet.width = width;
    if (sheet.height !== height) sheet.height = height;
    // In whole pixels like the drawing, or the browser would stretch it a little and blur its lines.
    sheet.style.width = `${frame.width}px`;
    sheet.style.height = `${frame.height}px`;
    drawForest(context, planted.current, camera, frame, ratio, { theme: theme.current!, labelFont: getComputedStyle(box.current).fontFamily });
    const [x, y, z] = held(), seen = project(camera, frame);
    sheet.dataset.held = `${seen.x(x, y)} ${seen.y(x, y, z)}`;
    if (view.current!.flying()) drawSoon();
  };
  /** However many events come in, the land is drawn once for each frame of the screen. */
  const drawSoon = () => { nextFrame.current ||= requestAnimationFrame(draw); };

  /** What the land turns about: the leaf of the selected story, or its own centre. */
  const centre = (): Point3 => [0, 0, heightAt(planted.current!.land, 0, 0)];
  const held = () => leafPlace(planted.current!, story.current) ?? centre();
  const turn = (by: number, tilt: number) => {
    if (!planted.current) return;
    view.current!.turn(held(), by, tilt);
    drawSoon();
  };
  useImperativeHandle(controls, () => ({
    look(from) {
      if (!planted.current) return;
      const now = view.current!.angle(), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      // From above, the land lies along the page, whichever way round is nearer.
      const angle = from === "above" ? { turn: Math.round(now.turn / Math.PI) * Math.PI, tilt: ABOVE } : { turn: now.turn, tilt: FROM_THE_SIDE };
      view.current!.look(angle, leafPlace(planted.current, story.current), centre(), performance.now(), still);
      drawSoon();
    },
  }), []);

  const press = (event: PointerEvent) => {
    if (!event.isPrimary || event.button > 0 || drag.current) return;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    const from = drag.current;
    if (from?.pointer !== event.pointerId) return;
    // While another button is held, the browser does not say that the first one was released.
    if (!(event.buttons & 1)) { release(event); return; }
    const across = event.clientX - from.x, down = event.clientY - from.y;
    if (!from.moving && Math.hypot(across, down) < DRAG_FROM) return;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: true };
    canvas.current!.dataset.dragging = "true";
    turn(across * DRAG.turn, down * DRAG.tilt);
  };
  const release = (event: PointerEvent) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    delete canvas.current!.dataset.dragging;
  };
  const pressKey = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    turn(...arrow);
  };

  // A flight goes about one place. With another story there is another place, so it ends where it is.
  useEffect(() => view.current!.stop(), [selected]);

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

  return <div className="forest-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="application" tabIndex={0}
      aria-label={`Forest map of ${forest.groves.length} ${forest.groves.length === 1 ? "grove" : "groves"}. Left and right arrows turn it, up and down arrows tilt it.`}
      onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onKeyDown={pressKey} />
    {state === "drawing" && <p className="forest-wait">Drawing the forest…</p>}
    {state === "failed" && <p className="forest-wait">The forest could not be drawn. The list still holds every grove.</p>}
  </div>;
}
