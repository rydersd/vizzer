import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";

import { useLandControls, type Point } from "../land-controls";
import { ABOVE } from "../land-movement";
import { createView, type Frame, type View } from "../land-view";
import { fitCamera, fitGrove, project, START, type Camera, type Size } from "./camera";
import { drawForest, drawLinks, prepareLines, type Disc, type Paint, ringsFor } from "./draw";
import { heightAt } from "./land";
import type { Forest } from "./model";
import { clamp, type Point3 } from "./numbers";
import { inPieces, leafPlace, plant, type Planted, type Seeds } from "./plant";
import { leafAt } from "./point";
import { css, fade, type ForestTheme } from "./theme";
import { drawWater, flow, waterOf } from "./water";
import { drawLeaves, LeafRecording } from "./wind";
import { Movement } from "./movement";
import { readTheme } from "../land-theme";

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
const isLarge = (forest: Forest | null) => !!forest && forest.groves.reduce((sum, { total }) => sum + total, 0) > LARGE;
/** A forest at rest is drawn with all its marks, with the blades on their own sheet. */
const SETTLED = 140;

/** The last forest that was drawn in this visit. Coming back to it shows it at once. */
let kept: { forest: Forest; seeds: Seeds; planted: Planted } | null = null;
const keptFor = (forest: Forest, seeds: Seeds, roughness: number): Planted | null =>
  (kept?.forest === forest && kept.seeds.land === seeds.land && kept.seeds.trees === seeds.trees && kept.planted.roughness === roughness ? kept.planted : null);

/** From the side you still look down a little, so that the ground can be seen. */
const FROM_THE_SIDE = 0.16;
/** How far beside a grove's number a mouse and a finger may press, in pixels from its middle. */
const PRESS = { mouse: 14, touch: 24 };
/** How far beside a leaf a finger may press. */
const TAP = 20;
/** A grove is entered from a height that shows its trees and its ground. */
const ENTER = { least: 0.2, most: 0.75 };

/** Where a place of the land is on the map. */
function seen(camera: Camera, [x, y, z]: Point3, size: Size): Point {
  const at = project(camera, size);
  return { x: at.x(x, y), y: at.y(x, y, z) };
}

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
  /** The stories they leave, or none while nothing is excluded. */
  found: ReadonlySet<number>;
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
export function ForestMap({ forest, seeds, hidden, selected, excluded, found, inside, onGrove, onNumber, onDrawn, onLeaf, onStory, children, controls }: Props) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), planted = useRef<Planted | null>(null);
  const waterSheet = useRef<HTMLCanvasElement>(null), leavesSheet = useRef<HTMLCanvasElement>(null);
  /** A sheet over the land, for the links of the selected story and of what is pointed at: the land itself is not drawn again. */
  const over = useRef<HTMLCanvasElement>(null), pointed = useRef(-1), isBlank = useRef(true);
  const theme = useRef<ForestTheme>(null), plantedFrom = useRef<Forest>(null), plantedSeeds = useRef<Seeds>(null);
  theme.current ??= readTheme();
  const [roughness, setRoughness] = useState(theme.current.roughness);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">(() => (keptFor(forest, seeds, roughness) ? "drawn" : "drawing"));
  const view = useRef<View<Planted>>(null), story = useRef(selected), within = useRef(inside), without = useRef(excluded), ringed = useRef(found), discs = useRef<Disc[]>([]), nextFrame = useRef(0);
  /** The excluded stories in the last drawing. */
  const drawnWithout = useRef<ReadonlySet<number>>(null);
  /** When the land next rests, and whether it is currently moving or being made. */
  const settling = useRef(0), quick = useRef(false), making = useRef(true), hiddenNow = useRef(hidden);
  const animation = useRef(new Movement()), air = useRef(0), clock = useRef(0);
  const recording = useRef<LeafRecording | null>(null);
  hiddenNow.current = hidden;
  view.current ??= createView(fitCamera, START);
  story.current = selected;
  within.current = inside;
  without.current = excluded;
  ringed.current = found;

  /** Where the map is on the page now. */
  const room = (): Frame => {
    const { left, top } = box.current!.getBoundingClientRect();
    return { left, top, width: box.current!.clientWidth, height: box.current!.clientHeight, window: { width: window.innerWidth, height: window.innerHeight } };
  };
  const paint = (): Paint => ({ theme: theme.current!, labelFont: getComputedStyle(box.current!).fontFamily, inside: within.current, needed: plantedFrom.current?.groves[within.current]?.needs.map(({ grove }) => grove), excluded: without.current, found: ringed.current, quick: quick.current });
  /** Draws what lies over the land, on a sheet of the land's size. */
  const drawOver = () => {
    const sheet = over.current, land = canvas.current, context = sheet?.getContext("2d");
    const empty = pointed.current < 0 && story.current < 0 && !ringsFor(ringed.current);
    if (!sheet || !land || !context || !planted.current || (empty && isBlank.current)) return;
    isBlank.current = empty;
    const frame = room(), camera = view.current!.at(frame, performance.now());
    if (!camera) return;
    if (sheet.width !== land.width) sheet.width = land.width;
    if (sheet.height !== land.height) sheet.height = land.height;
    sheet.style.width = land.style.width;
    sheet.style.height = land.style.height;
    drawLinks(context, planted.current, camera, frame, window.devicePixelRatio || 1, paint(), plantedFrom.current!, pointed.current, story.current, discs.current);
  };
  /** Points at the leaf of a story, or at none. */
  const point = (to: number, y = 0) => {
    if (to === pointed.current) return;
    pointed.current = to;
    for (const sheet of [canvas.current, waterSheet.current, leavesSheet.current]) {
      if (!sheet) continue;
      if (to < 0) delete sheet.dataset.faded;
      else sheet.dataset.faded = "true";
    }
    onLeaf(to, y > room().height / 2);
    drawOver();
  };
  /** Nobody sees the land: the page is in the background, or a story fills it. */
  const isAway = () => document.hidden || document.documentElement.hasAttribute("data-story-page");
  const allowed = () => !!canvas.current && !hiddenNow.current && !making.current && !isAway() && !canvas.current.dataset.dragging && !isStill();
  const stop = () => {
    animation.current.stop();
    clearTimeout(settling.current);
    settling.current = 0;
  };
  const drawLand = (separate: boolean) => {
    stop();
    cancelAnimationFrame(nextFrame.current);
    nextFrame.current = 0;
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !planted.current || hiddenNow.current || document.hidden) return;
    const frame = room(), ratio = window.devicePixelRatio || 1;
    const { canvas: sheet } = context, width = Math.round(frame.width * ratio), height = Math.round(frame.height * ratio);
    const camera = view.current!.at(frame, performance.now());
    if (!camera) return;
    for (const layer of [sheet, waterSheet.current!, leavesSheet.current!]) {
      if (layer.width !== width) layer.width = width;
      if (layer.height !== height) layer.height = height;
      // In whole pixels like the drawing, or the browser would stretch it a little and blur its lines.
      layer.style.width = `${frame.width}px`;
      layer.style.height = `${frame.height}px`;
    }
    const waterContext = waterSheet.current!.getContext("2d")!, leafContext = leavesSheet.current!.getContext("2d")!;
    const land = planted.current.land, water = waterOf(land), color = css(fade(theme.current!, "water", 0.9));
    flow(water, camera, frame, 0, isStill());
    drawWater(waterContext, water, frame, ratio, color);
    leafContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    leafContext.clearRect(0, 0, frame.width, frame.height);
    air.current = 0;
    const record = separate && allowed() ? new LeafRecording(frame) : null;
    recording.current = record;
    drawnWithout.current = without.current;
    discs.current = drawForest(context, planted.current, camera, frame, ratio, { ...paint(), ...(record ? { record, quick: false } : {}) });
    if (record) drawLeaves(leafContext, record, land, frame, ratio, clock.current, 0);
    const { x, y } = seen(camera, held(), frame);
    sheet.dataset.held = `${x} ${y}`;
    drawOver();
    onDrawn(discs.current);
    if (view.current!.flying()) move();
    else if (record) {
      animation.current.start((dt) => {
        if (!allowed() || recording.current !== record) { animation.current.stop(); return; }
        clock.current += dt;
        flow(water, camera, frame, dt);
        drawWater(waterContext, water, frame, ratio, color);
        const before = air.current;
        air.current = clamp(before + (pointed.current >= 0 || story.current >= 0 ? -dt * 4 : dt), 0, 1);
        if (air.current > 0 || before > 0) drawLeaves(leafContext, record, land, frame, ratio, clock.current, air.current);
      });
    } else settleSoon();
  };
  const draw = () => drawLand(false);
  /** However many events come in, the land is drawn once for each frame of the screen. */
  const drawSoon = () => {
    stop();
    if (!hiddenNow.current && !document.hidden) nextFrame.current ||= requestAnimationFrame(draw);
  };
  /** Small forests also settle, but only large ones use the quick drawing. */
  const settleSoon = () => {
    clearTimeout(settling.current);
    settling.current = 0;
    if (making.current || hiddenNow.current || document.hidden) return;
    if (!quick.current && !allowed()) return;
    settling.current = window.setTimeout(() => {
      settling.current = 0;
      quick.current = false;
      drawLand(allowed());
    }, SETTLED);
  };
  const move = () => { quick.current = isLarge(plantedFrom.current); drawSoon(); };
  /** After a choice outside the land, the page answers first and a large forest follows it. */
  const follow = () => { stop(); if (isLarge(plantedFrom.current)) void nextPaint().then(() => { if (canvas.current) move(); }); else move(); };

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
    move();
  };
  /** Zooms at a point of the window. Fingers that go elsewhere meanwhile take the land along. */
  const zoom = ({ x, y }: Point, factor: number, to: Point = { x, y }) => {
    const frame = room();
    // The map may have another place on the page than in the last drawing.
    if (!planted.current || !view.current!.at(frame, performance.now())) return;
    point(-1);
    view.current!.zoom(x - frame.left, y - frame.top, factor);
    view.current!.slide(to.x - x, to.y - y);
    move();
  };
  const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Shows a grove whole. */
  const goTo = (grove: number, tilt: number, turned = view.current!.angle().turn, still = isStill()) => {
    const land = planted.current!, { x, y, z } = land.groves[grove]!;
    point(-1);
    // The map may have another size than in the last drawing.
    view.current!.at(room(), performance.now());
    view.current!.look({ turn: turned, tilt }, null, [x, y, z], performance.now(), still, (size, angle) => fitGrove(land, grove, size, angle));
    follow();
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
        follow();
        return;
      }
      // From above, the land lies along the page, whichever way round is nearer.
      const angle = from === "above" ? { turn: Math.round(now.turn / Math.PI) * Math.PI, tilt: ABOVE } : { turn: now.turn, tilt: FROM_THE_SIDE };
      const leaf = leafPlace(planted.current, story.current);
      if (!leaf && planted.current.groves[within.current]) { goTo(within.current, angle.tilt, angle.turn); return; }
      view.current!.look(angle, leaf, centre(), performance.now(), still);
      follow();
    },
  }), []);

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
  const release = (event: PointerEvent, isPress: boolean) => {
    const disc = isPress ? discAt(event) : undefined;
    if (disc) { onGrove(disc.grove); return; }
    // Ending a drag also brings the view up to this moment.
    const frame = room(), camera = view.current!.at(frame, performance.now());
    if (!isPress) { settleSoon(); return; }
    if (!planted.current || !camera) return;
    const leaf = leafAt(planted.current, camera, frame, event.clientX - frame.left, event.clientY - frame.top,
      { inside: within.current, excluded: without.current, ...(event.pointerType === "touch" ? { reach: TAP } : {}) });
    if (leaf >= 0) onStory(leaf);
  };
  const keyCentre = (): Point => {
    // Keys have no pointer: they zoom at the selected leaf if it can be seen, or else at the middle of the map.
    const { left, top, width, height } = room(), camera = view.current!.at(room(), performance.now()), leaf = leafPlace(planted.current!, story.current);
    const at = camera && leaf ? seen(camera, leaf, { width, height }) : null, inside = at && at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height;
    return inside ? { x: left + at.x, y: top + at.y } : { x: left + width / 2, y: top + height / 2 };
  };

  // A flight goes about one place. With another story there is another place, so it ends where it is.
  useEffect(() => { view.current!.stop(); point(-1); drawOver(); }, [selected]);
  useEffect(() => { if (excluded.has(pointed.current)) point(-1); if (drawnWithout.current !== excluded) follow(); }, [excluded]);

  useLayoutEffect(() => {
    const work = new AbortController(), again = keptFor(forest, seeds, roughness);
    making.current = true;
    stop();
    const show = (land: Planted, same: boolean) => {
      making.current = false;
      planted.current = land;
      plantedFrom.current = forest;
      plantedSeeds.current = seeds;
      kept = { forest, seeds, planted: land };
      view.current!.show(land, same);
    };
    if (again && !planted.current) {
      show(again, false);
      quick.current = isLarge(forest);
      draw();
      canvas.current!.dataset.ready = "true";
      return;
    }
    const make = async () => {
      // Other lines for the same trees: the drawing stays until they are ready, already in the new colours.
      const same = plantedFrom.current === forest && plantedSeeds.current === seeds;
      if (!same) setState("drawing");
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      const land = await inPieces(plant(forest, seeds, roughness), work.signal);
      await inPieces(prepareLines(land, isLarge(forest)), work.signal);
      work.signal.throwIfAborted();
      show(land, same);
      quick.current = false;
      if (!same) point(-1);
      // Other land or trees: the owner stays in the grove, wherever it stands now.
      if (!same && land.groves[within.current]) {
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
    return () => { work.abort(); stop(); };
  }, [forest, seeds, roughness]);

  const wasHidden = useRef(hidden);
  useLayoutEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const changed = () => {
      stop();
      cancelAnimationFrame(nextFrame.current);
      nextFrame.current = 0;
      if (motion.matches || isAway()) view.current!.stop();
      if (!hiddenNow.current && !isAway() && !making.current) {
        quick.current = false;
        draw();
      }
    };
    motion.addEventListener("change", changed);
    document.addEventListener("visibilitychange", changed);
    const pages = new MutationObserver(changed);
    pages.observe(document.documentElement, { attributes: true, attributeFilter: ["data-story-page"] });
    if (document.hidden) changed();
    return () => {
      motion.removeEventListener("change", changed);
      document.removeEventListener("visibilitychange", changed);
      pages.disconnect();
      cancelAnimationFrame(nextFrame.current);
      nextFrame.current = 0;
      stop();
    };
  }, []);
  useLayoutEffect(() => {
    if (wasHidden.current === hidden) return;
    wasHidden.current = hidden;
    stop();
    cancelAnimationFrame(nextFrame.current);
    nextFrame.current = 0;
    if (hidden) view.current!.stop();
    if (!hidden && !document.hidden && !making.current) {
      quick.current = false;
      draw();
    }
  }, [hidden]);

  useEffect(() => {
    let changes = 0, drawnChanges = 0;
    // A theme with another typeface changes the size as well. One drawing does for both.
    const sizes = new ResizeObserver(() => {
      if (drawnChanges !== changes) return;
      const { width, height } = canvas.current!, ratio = window.devicePixelRatio || 1;
      if (width !== Math.round(box.current!.clientWidth * ratio) || height !== Math.round(box.current!.clientHeight * ratio)) {
        // A story opens beside the land. In a large forest its panel is shown first, and the land takes its new size in the next frame.
        if (isLarge(plantedFrom.current)) move();
        else draw();
      }
    });
    sizes.observe(box.current!);
    const stopColors = onColorChange(async () => {
      const change = changes += 1;
      theme.current = readTheme();
      setRoughness(theme.current.roughness);
      // A large forest lets the page change first and follows it.
      if (isLarge(plantedFrom.current)) await nextPaint();
      if (change !== changes) return;
      drawnChanges = change;
      draw();
    });
    // The numbers on the land take the theme's font once it is there. A drawing that is still to come will have it.
    const fontsCame = () => { if (drawnChanges === changes) draw(); };
    document.fonts.addEventListener("loadingdone", fontsCame);
    return () => { sizes.disconnect(); stopColors(); document.fonts.removeEventListener("loadingdone", fontsCame); cancelAnimationFrame(nextFrame.current); stop(); };
  }, []);

  const landControls = useLandControls(canvas, {
    turn, zoom, keyCentre, ready: () => !!planted.current,
    press: () => { point(-1); onNumber(-1); }, release, hover, leave,
  });

  return <div className="forest-map" ref={box} data-hidden={hidden || undefined}>
    <div className="forest-sheets">
      <canvas ref={waterSheet} className="forest-water" aria-hidden="true" />
      <canvas ref={canvas} role="application" tabIndex={0}
        aria-label={`Forest map of ${forest.groves.length} ${forest.groves.length === 1 ? "grove" : "groves"}. Left and right arrows turn it, up and down arrows tilt it, plus and minus zoom.`}
        {...landControls} />
      <canvas ref={leavesSheet} className="forest-leaves" aria-hidden="true" />
    </div>
    <canvas ref={over} className="forest-over" aria-hidden="true" />
    {children}
    {state === "drawing" && <p className="forest-wait">Drawing the forest…</p>}
    {state === "failed" && <p className="forest-wait">The forest could not be drawn. The list still holds every grove.</p>}
  </div>;
}
