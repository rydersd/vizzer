import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent, type Ref } from "react";

import { project, type Camera, type Size } from "../forest/camera";
import { heightAt } from "../forest/land";
import { clamp, type Point3 } from "../forest/numbers";
import { inPieces } from "../forest/plant";
import { useLandControls, type Point } from "../land-controls";
import { ABOVE } from "../land-movement";
import { createView, type Frame, type View } from "../land-view";
import { fitPeak, fitPeaks, START } from "./camera";
import { drawPeaks, type Disc } from "./draw";
import type { Peaks } from "./model";
import { raise, stonePlace, type Raised, type Seeds } from "./raise";

/** Calls back when the page's colours change, by its own choice or the computer's. */
function onColorChange(changed: () => void): () => void {
  const observer = new MutationObserver(changed), dark = matchMedia("(prefers-color-scheme: dark)");
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  for (const sheet of document.querySelectorAll("style[data-vizzer-scheme]")) observer.observe(sheet, { attributes: true, attributeFilter: ["media"] });
  dark.addEventListener("change", changed);
  return () => { observer.disconnect(); dark.removeEventListener("change", changed); };
}

/** Waits until the frame that shows the list and "Drawing the peaks" is on the screen. */
const nextPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

/** From the side there is still a little ground to see, as in the forest. */
const FROM_THE_SIDE = 0.16;
const ENTER = { least: 0.2, most: 0.75 };
const PRESS = { mouse: 14, touch: 24 };
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function seen(camera: Camera, [x, y, z]: Point3, size: Size): Point {
  const at = project(camera, size);
  return { x: at.x(x, y), y: at.y(x, y, z) };
}

export interface MapControls {
  look(from: "above" | "side" | "whole"): void;
  enter(peak: number): void;
}

interface Props {
  peaks: Peaks;
  seeds: Seeds;
  hidden: boolean;
  selected: number;
  inside: number;
  onPeak(peak: number): void;
  controls: Ref<MapControls>;
}

/** The land with its cairns. The canvas is painted here and never by React. */
export function PeaksMap({ peaks, seeds, hidden, selected, inside, onPeak, controls }: Props) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), raised = useRef<Raised | null>(null);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");
  const view = useRef<View<Raised>>(null), story = useRef(selected), within = useRef(inside), discs = useRef<Disc[]>([]), nextFrame = useRef(0), ready = useRef(false);
  // Entering or leaving changes the text below the map, so fit after the new layout is on the page.
  const nextLook = useRef<(() => void) | null>(null);
  /** Another range or other stones were made, and the chosen peak is not shown on them yet. */
  const isNew = useRef(false);
  view.current ??= createView(fitPeaks, START);
  story.current = selected;
  within.current = inside;

  const room = (): Frame => {
    const { left, top } = box.current!.getBoundingClientRect();
    return { left, top, width: box.current!.clientWidth, height: box.current!.clientHeight, window: { width: window.innerWidth, height: window.innerHeight } };
  };

  /** What the range turns about when no story is selected. */
  const centre = (): Point3 => {
    const { land, peaks } = raised.current!, peak = peaks[within.current];
    return peak ? [peak.x, peak.y, peak.z] : [0, 0, heightAt(land, 0, 0)];
  };
  const held = () => stonePlace(raised.current!, story.current) ?? centre();

  /** Goes where the last button or number said. The land has to be there, and room to show it. */
  const settle = () => {
    if (!ready.current || !(isNew.current || nextLook.current) || !view.current!.at(room(), performance.now())) return;
    const look = nextLook.current;
    nextLook.current = null;
    // A new range or new stones keep the chosen peak and the angle.
    if (isNew.current && raised.current!.peaks[within.current]) goTo(within.current, view.current!.angle().tilt, view.current!.angle().turn, true);
    isNew.current = false;
    look?.();
  };
  /** The owner moves the land by hand. On land that is about to be replaced, that only takes the place of a waiting button. */
  const takeOver = () => { if (ready.current) settle(); else nextLook.current = null; };
  const draw = () => {
    nextFrame.current = 0;
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !raised.current) return;
    const frame = room(), ratio = window.devicePixelRatio || 1;
    settle();
    const camera = view.current!.at(frame, performance.now());
    if (!camera) return;
    const { canvas: sheet } = context, width = Math.round(frame.width * ratio), height = Math.round(frame.height * ratio);
    if (sheet.width !== width) sheet.width = width;
    if (sheet.height !== height) sheet.height = height;
    sheet.style.width = `${frame.width}px`;
    sheet.style.height = `${frame.height}px`;
    const page = getComputedStyle(document.documentElement);
    const paint = { paper: page.getPropertyValue("--bg").trim(), ink: page.getPropertyValue("--ink").trim(), labelFont: getComputedStyle(box.current).fontFamily, inside: within.current };
    discs.current = drawPeaks(context, raised.current, camera, frame, ratio, paint);
    const { x, y } = seen(camera, held(), frame);
    sheet.dataset.held = `${x} ${y}`;
    sheet.dataset.camera = `${camera.turn} ${camera.tilt} ${camera.scale}`;
    if (ready.current && !sheet.dataset.ready) {
      sheet.dataset.ready = "true";
      setState("drawn");
    }
    if (view.current!.flying()) drawSoon();
  };
  /** However many events come in, the land is drawn once for each frame of the screen. */
  const drawSoon = () => { nextFrame.current ||= requestAnimationFrame(draw); };

  const turn = (by: number, tilt: number) => {
    if (!raised.current) return;
    takeOver();
    view.current!.turn(held(), by, tilt);
    drawSoon();
  };
  /** The midpoint between two fingers moves with them while they zoom. */
  const zoom = ({ x, y }: Point, factor: number, to: Point = { x, y }) => {
    const frame = room();
    if (!raised.current || !view.current!.at(frame, performance.now())) return;
    takeOver();
    view.current!.zoom(x - frame.left, y - frame.top, factor);
    view.current!.slide(to.x - x, to.y - y);
    drawSoon();
  };
  const keyCentre = (): Point => {
    const frame = room(), camera = view.current!.at(frame, performance.now()), stone = stonePlace(raised.current!, story.current);
    const at = camera && stone ? seen(camera, stone, frame) : null;
    return at && at.x >= 0 && at.x <= frame.width && at.y >= 0 && at.y <= frame.height
      ? { x: frame.left + at.x, y: frame.top + at.y }
      : { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
  };

  /** Shows the top and cairns of one peak whole. */
  const goTo = (peak: number, tilt: number, turn = view.current!.angle().turn, jump = still()) => {
    const land = raised.current!, { x, y, z } = land.peaks[peak]!;
    view.current!.look({ turn, tilt }, null, [x, y, z], performance.now(), jump, (size, angle) => fitPeak(land, peak, size, angle));
  };
  useImperativeHandle(controls, () => ({
    enter(peak) {
      within.current = peak;
      nextLook.current = () => {
        if (raised.current?.peaks[peak]) goTo(peak, clamp(view.current!.angle().tilt, ENTER.least, ENTER.most));
      };
      drawSoon();
    },
    look(from) {
      if (from === "whole") within.current = -1;
      nextLook.current = () => {
        const now = view.current!.angle();
        if (from === "whole") {
          view.current!.look(START, null, centre(), performance.now(), still());
          return;
        }
        // From above, the range lies along the page, whichever way round is nearer.
        const angle = from === "above" ? { turn: Math.round(now.turn / Math.PI) * Math.PI, tilt: ABOVE } : { turn: now.turn, tilt: FROM_THE_SIDE };
        const stone = stonePlace(raised.current!, story.current);
        if (!stone && raised.current!.peaks[within.current]) { goTo(within.current, angle.tilt, angle.turn); return; }
        view.current!.look(angle, stone, centre(), performance.now(), still());
      };
      drawSoon();
    },
  }), []);

  const discAt = ({ clientX, clientY, pointerType }: PointerEvent): Disc | undefined => {
    const { left, top } = box.current!.getBoundingClientRect(), reach = pointerType === "touch" ? PRESS.touch : PRESS.mouse;
    const away = ({ x, y }: Disc) => Math.hypot(x + left - clientX, y + top - clientY);
    return discs.current.filter((disc) => away(disc) <= reach).sort((a, b) => away(a) - away(b))[0];
  };
  const leave = () => { delete canvas.current!.dataset.number; };
  const landControls = useLandControls(canvas, {
    turn, zoom, keyCentre, ready: () => ready.current && !!raised.current,
    press: leave,
    release(event, isPress) {
      const disc = isPress && discAt(event);
      if (disc) onPeak(disc.peak);
    },
    hover(event) {
      if (discAt(event)) canvas.current!.dataset.number = "true";
      else leave();
    },
    leave,
  });

  // A flight goes about one place; another selected story takes over where it is now.
  useEffect(() => { settle(); view.current!.stop(); drawSoon(); }, [selected]);

  useEffect(() => {
    const work = new AbortController();
    const make = async () => {
      setState("drawing");
      ready.current = false;
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      const made = await inPieces(raise(peaks, seeds), work.signal);
      work.signal.throwIfAborted();
      raised.current = made;
      view.current!.show(made, false);
      isNew.current = ready.current = true;
      drawSoon();
    };
    make().catch((error: unknown) => {
      if (work.signal.aborted) return;
      console.error("Vizzer peaks:", error);
      setState("failed");
    });
    return () => work.abort();
  }, [peaks, seeds]);

  useEffect(() => {
    const sizes = new ResizeObserver(drawSoon);
    sizes.observe(box.current!);
    const stopColors = onColorChange(drawSoon);
    document.fonts.addEventListener("loadingdone", drawSoon);
    return () => { sizes.disconnect(); stopColors(); document.fonts.removeEventListener("loadingdone", drawSoon); cancelAnimationFrame(nextFrame.current); nextFrame.current = 0; };
  }, []);

  const count = peaks.peaks.length;
  return <div className="peaks-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="application" tabIndex={0}
      aria-label={`Map of ${count} ${count === 1 ? "peak" : "peaks"} with cairns. Left and right arrows turn it, up and down arrows tilt it, plus and minus zoom.`}
      {...landControls} />
    {state === "drawing" && <p className="peaks-wait">Drawing the peaks…</p>}
    {state === "failed" && <p className="peaks-wait">The peaks could not be drawn. The list still holds every one.</p>}
  </div>;
}
