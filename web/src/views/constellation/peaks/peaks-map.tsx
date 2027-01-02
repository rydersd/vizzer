import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";

import { project, type Camera, type Size } from "../forest/camera";
import { heightAt } from "../forest/land";
import { clamp, type Point3 } from "../forest/numbers";
import { inPieces } from "../forest/plant";
import { css } from "../forest/theme";
import { readTheme } from "../land-theme";
import { useLandControls, type Point } from "../land-controls";
import { ABOVE } from "../land-movement";
import { createView, type Frame, type View } from "../land-view";
import { fitPeak, fitPeaks, START } from "./camera";
import { drawBand, drawPeaks, drawLinks, prepareFinish, prepareLines, type Disc, type Drawing, type Paint } from "./draw";
import { MistSheet } from "./mist-sheet";
import { stoneAt } from "./point";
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

/** With more stories than this, drawing can take longer than an answer may (60 ms). */
const LARGE = 500;
const isLarge = (peaks: Peaks | null) => !!peaks && peaks.states.size > LARGE;
/** A large range that has not moved for this long, in milliseconds, is drawn with all its marks. */
const SETTLED = 140;
/** That drawing is painted in this many bands, one in each frame, so that the page stays free. */
const BANDS = 4;
/** Before that, its points are worked out for this long in each frame, in milliseconds. */
const PIECE = 8;

/** The last range that was drawn in this visit. Coming back to it shows it at once. */
let kept: { peaks: Peaks; seeds: Seeds; raised: Raised } | null = null;
const keptFor = (peaks: Peaks, seeds: Seeds): Raised | null => (kept?.peaks === peaks && kept.seeds.land === seeds.land && kept.seeds.stones === seeds.stones ? kept.raised : null);

/** From the side there is still a little ground to see, as in the forest. */
const FROM_THE_SIDE = 0.16;
const ENTER = { least: 0.2, most: 0.75 };
const PRESS = { mouse: 14, touch: 24 };
/** The page is in the background, or a story fills it. */
const isAway = () => document.hidden || document.documentElement.hasAttribute("data-story-page");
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
  /** Whether mist drifts between the peaks. */
  mist: boolean;
  selected: number;
  excluded: ReadonlySet<number>;
  inside: number;
  marked: number;
  /** The peak that is pointed at, here or in the list. The trails to what it needs are colored; otherwise those of the chosen peak. */
  aimed: number;
  onPeak(peak: number): void;
  onAim(peak: number): void;
  onStone(story: number, low: boolean): void;
  onStory(story: number, opener: HTMLCanvasElement): void;
  children?: ReactNode;
  controls: Ref<MapControls>;
}

/** The land with its cairns. The canvas is painted here and never by React. */
export function PeaksMap({ peaks, seeds, hidden, mist, selected, excluded, inside, marked, aimed, onPeak, onAim, onStone, onStory, children, controls }: Props) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), raised = useRef<Raised | null>(null);
  const over = useRef<HTMLCanvasElement>(null), pointed = useRef(-1), raisedFrom = useRef<Peaks>(null);
  const attention = useRef<string>(null);
  attention.current ??= css(readTheme().attention);
  const drawing = useRef<Drawing | null>(null), last = useRef<{ camera: Camera; frame: Frame; ratio: number; paint: Paint; attention: string } | null>(null);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">(() => (keptFor(peaks, seeds) ? "drawn" : "drawing"));
  const view = useRef<View<Raised>>(null), story = useRef(selected), within = useRef(inside), without = useRef(excluded), nextFrame = useRef(0), ready = useRef(false);
  // Entering or leaving changes the text below the map, so fit after the new layout is on the page.
  const nextLook = useRef<(() => void) | null>(null);
  /** The excluded stories in the last drawing. */
  const drawnWithout = useRef<ReadonlySet<number>>(null);
  /** The timer that gives a large range all its marks once it rests, and the frame of the band that is next. */
  const settling = useRef(0), nextBand = useRef(0);
  const mistCanvas = useRef<HTMLCanvasElement>(null), mistSheet = useRef<MistSheet | null>(null), wantsMist = useRef(mist);
  /** The seed of the land on the sheet. */
  const weather = useRef(seeds.land);
  wantsMist.current = mist && !hidden;
  /** Another range or other stones were made, and the chosen peak is not shown on them yet. */
  const isNew = useRef(false);
  view.current ??= createView(fitPeaks, START);
  /** The peak whose ways are colored, by its id: the range on the sheet may be older than the list. */
  const entry = useRef(marked), way = useRef<string>(undefined);
  entry.current = marked;
  way.current = peaks.peaks[aimed >= 0 ? aimed : inside]?.id;
  story.current = selected;
  within.current = inside;
  without.current = excluded;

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
  /** The links belong to the camera that actually painted the sheet, even between animation frames. */
  const drawOver = () => {
    const sheet = over.current, land = canvas.current, context = sheet?.getContext("2d"), drawn = last.current;
    if (!sheet || !land || !context || !drawn || !raised.current || !raisedFrom.current) return;
    const { camera, frame, ratio, paint, attention } = drawn;
    if (sheet.width !== land.width) sheet.width = land.width;
    if (sheet.height !== land.height) sheet.height = land.height;
    sheet.style.width = land.style.width;
    sheet.style.height = land.style.height;
    // The open story's stone has its ring already, so its entry does not make the land step back.
    const highlight = pointed.current >= 0 ? pointed.current : entry.current === story.current ? -1 : entry.current;
    if (highlight >= 0) land.dataset.faded = "true";
    else delete land.dataset.faded;
    drawLinks(context, raised.current, camera, frame, ratio, paint, attention, raisedFrom.current, highlight, story.current, raisedFrom.current.peaks.findIndex(({ id }) => id === way.current));
    const { x, y } = seen(camera, held(), frame);
    land.dataset.held = `${x} ${y}`;
  };
  const point = (to: number, y = 0) => {
    if (to === pointed.current) return;
    pointed.current = to;
    onStone(to, y > room().height / 2);
    drawOver();
  };
  const leave = () => { delete canvas.current!.dataset.number; delete canvas.current!.dataset.stone; onAim(-1); point(-1); };
  /** What mist needs to know of the land on the sheet. */
  const place = () => {
    const { camera, frame: { width, height }, paint: { inside = -1, paper, ink } } = last.current!;
    return { raised: raised.current!, camera, size: { width, height }, inside, seed: weather.current, paper, ink };
  };
  /** The land has come to rest, with all its marks. */
  const gatherMist = () => { if (last.current && drawing.current && !nextFrame.current) mistSheet.current?.rest({ ...place(), drawing: drawing.current }); };
  const pauseBands = () => { clearTimeout(settling.current); cancelAnimationFrame(nextBand.current); settling.current = nextBand.current = 0; };
  /** Paints the drawing that is on the sheet again, band by band, now with all its marks. A new zoom needs new points first. */
  const finish = (part = 0, points = raised.current && last.current && prepareFinish(raised.current, last.current.camera)) => {
    nextBand.current = 0;
    const context = canvas.current?.getContext("2d"), drawn = last.current;
    if (!context || !drawn || !raised.current || !points) return;
    const next = (to: number) => { nextBand.current = requestAnimationFrame(() => finish(to, points)); };
    // The drawing that is on its way stops this one. If there is no room for it, the one on the sheet is finished after all.
    if (nextFrame.current) { nextBand.current = requestAnimationFrame(() => finish()); return; }
    const until = performance.now() + PIECE;
    while (!points.next().done) if (performance.now() > until) { next(part); return; }
    drawBand(context, raised.current, drawn.camera, drawn.frame, drawn.ratio, { ...drawn.paint, quick: false }, { part, of: BANDS });
    if (part + 1 < BANDS) next(part + 1);
    else gatherMist();
  };
  const draw = () => {
    cancelAnimationFrame(nextFrame.current);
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
    const paint = { paper: page.getPropertyValue("--bg").trim(), ink: page.getPropertyValue("--ink").trim(), labelFont: getComputedStyle(box.current).fontFamily, inside: within.current, excluded: without.current, quick: isLarge(raisedFrom.current) };
    drawnWithout.current = without.current;
    drawing.current = drawPeaks(context, raised.current, camera, frame, ratio, paint);
    last.current = { camera, frame, ratio, paint, attention: attention.current! };
    drawOver();
    sheet.dataset.camera = `${camera.turn} ${camera.tilt} ${camera.scale}`;
    if (ready.current && !sheet.dataset.ready) {
      sheet.dataset.ready = "true";
      setState("drawn");
    }
    pauseBands();
    mistSheet.current?.land(place());
    settling.current = window.setTimeout(() => { if (paint.quick) nextBand.current = requestAnimationFrame(() => finish()); else gatherMist(); }, SETTLED);
    if (view.current!.flying()) drawSoon();
  };
  /** However many events come in, the land is drawn once for each frame of the screen. */
  const drawSoon = () => { nextFrame.current ||= requestAnimationFrame(draw); };
  /** After a choice outside the land, the page answers first and a large range follows it. */
  const follow = () => { if (isLarge(raisedFrom.current)) void nextPaint().then(() => { if (canvas.current) drawSoon(); }); else drawSoon(); };

  const turn = (by: number, tilt: number) => {
    if (!raised.current) return;
    leave();
    takeOver();
    view.current!.turn(held(), by, tilt);
    drawSoon();
  };
  /** The midpoint between two fingers moves with them while they zoom. */
  const zoom = ({ x, y }: Point, factor: number, to: Point = { x, y }) => {
    const frame = room();
    if (!raised.current || !view.current!.at(frame, performance.now())) return;
    leave();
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
      leave();
      within.current = peak;
      nextLook.current = () => {
        if (raised.current?.peaks[peak]) goTo(peak, clamp(view.current!.angle().tilt, ENTER.least, ENTER.most));
      };
      follow();
    },
    look(from) {
      leave();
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
      follow();
    },
  }), []);

  /** A number's painted disc takes precedence; its extra reach only counts when there is no stone. */
  const pick = ({ clientX, clientY, pointerType }: PointerEvent) => {
    // What is on the sheet counts: another filter or peak may already be chosen and not drawn yet.
    const { inside = -1, excluded } = last.current?.paint ?? {};
    const { left, top } = room(), x = clientX - left, y = clientY - top, touch = pointerType === "touch";
    const away = (disc: Disc) => Math.hypot(disc.x - x, disc.y - y);
    const disc = drawing.current?.discs.filter((disc) => away(disc) <= (touch ? PRESS.touch : PRESS.mouse)).sort((a, b) => away(a) - away(b))[0];
    if (disc && away(disc) <= disc.radius + 3.5) return { disc, stone: -1, y };
    const stone = drawing.current ? stoneAt(drawing.current, x, y, { inside, reach: touch ? 20 : 8, excluded }) : -1;
    return { disc: stone < 0 ? disc : undefined, stone, y };
  };
  const landControls = useLandControls(canvas, {
    turn, zoom, keyCentre, ready: () => ready.current && !!raised.current,
    press: leave,
    release(event, isPress) {
      if (!isPress || !ready.current || !drawing.current) return;
      const { disc, stone } = pick(event);
      if (disc) onPeak(disc.peak);
      else if (stone >= 0 || story.current >= 0) {
        view.current!.stop();
        onStory(stone === story.current ? -1 : stone, canvas.current!);
      }
    },
    hover(event) {
      if (!ready.current || view.current!.flying()) { leave(); return; }
      const { disc, stone, y } = pick(event);
      canvas.current!.toggleAttribute("data-number", !!disc);
      onAim(disc?.peak ?? -1);
      canvas.current!.toggleAttribute("data-stone", stone >= 0);
      point(stone, y);
    },
    leave,
  });

  useLayoutEffect(drawOver, [marked, aimed, inside]);

  // Before the land is first drawn, so that it finds its mist.
  useLayoutEffect(() => {
    const sheet = mistSheet.current = new MistSheet(mistCanvas.current!, () => ({ wanted: wantsMist.current, away: isAway(), still: still() }));
    const motion = matchMedia("(prefers-reduced-motion: reduce)"), changed = () => sheet.update(), pages = new MutationObserver(changed);
    motion.addEventListener("change", changed);
    document.addEventListener("visibilitychange", changed);
    pages.observe(document.documentElement, { attributes: true, attributeFilter: ["data-story-page"] });
    return () => { motion.removeEventListener("change", changed); document.removeEventListener("visibilitychange", changed); pages.disconnect(); sheet.lift(); mistSheet.current = null; };
  }, []);
  useEffect(() => mistSheet.current?.update(), [mist, hidden]);

  // A flight goes about one place; another selected story takes over where it is now.
  useEffect(() => { settle(); view.current!.stop(); leave(); drawOver(); }, [selected]);
  useEffect(() => { if (excluded.has(pointed.current)) leave(); if (drawnWithout.current && drawnWithout.current !== excluded) follow(); }, [excluded]);

  useLayoutEffect(() => {
    const work = new AbortController(), again = keptFor(peaks, seeds);
    const show = (land: Raised) => {
      raised.current = land;
      raisedFrom.current = peaks;
      weather.current = seeds.land;
      kept = { peaks, seeds, raised: land };
      last.current = null;
      drawing.current = null;
      view.current!.show(land, false);
      isNew.current = ready.current = true;
    };
    if (again && !raised.current) {
      show(again);
      draw();
      return;
    }
    const make = async () => {
      setState("drawing");
      leave();
      ready.current = false;
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      const made = await inPieces(raise(peaks, seeds), work.signal);
      await inPieces(prepareLines(made, isLarge(peaks), fitPeaks(made, room()).scale || 1), work.signal);
      work.signal.throwIfAborted();
      // Drawn at once, so that a newer choice never finds a range that was swapped in and not shown yet.
      show(made);
      draw();
    };
    make().catch((error: unknown) => {
      if (work.signal.aborted) return;
      console.error("Vizzer peaks:", error);
      setState("failed");
    });
    return () => work.abort();
  }, [peaks, seeds]);

  useEffect(() => {
    const sizes = new ResizeObserver(() => {
      const sheet = canvas.current!, ratio = window.devicePixelRatio || 1;
      if (sheet.width !== Math.round(box.current!.clientWidth * ratio) || sheet.height !== Math.round(box.current!.clientHeight * ratio)) drawSoon();
    });
    sizes.observe(box.current!);
    const stopColors = onColorChange(() => { attention.current = css(readTheme().attention); follow(); });
    document.fonts.addEventListener("loadingdone", drawSoon);
    return () => { sizes.disconnect(); stopColors(); document.fonts.removeEventListener("loadingdone", drawSoon); cancelAnimationFrame(nextFrame.current); nextFrame.current = 0; pauseBands(); };
  }, []);

  const count = peaks.peaks.length;
  return <div className="peaks-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="application" tabIndex={0}
      aria-label={`Map of ${count} ${count === 1 ? "peak" : "peaks"} with cairns. Left and right arrows turn it, up and down arrows tilt it, plus and minus zoom.`}
      {...landControls} />
    <canvas ref={mistCanvas} className="peaks-mist" aria-hidden="true" />
    <canvas ref={over} className="peaks-over" aria-hidden="true" />
    {children}
    {state === "drawing" && <p className="peaks-wait">Drawing the peaks…</p>}
    {state === "failed" && <p className="peaks-wait">The peaks could not be drawn. The list still holds every one.</p>}
  </div>;
}
