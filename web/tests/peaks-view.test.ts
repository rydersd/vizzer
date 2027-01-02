/** Keeping and changing how the peaks are seen. Story: product-spec/stories/peaks-turn-and-zoom.md */
import { expect, test } from "vitest";

import { project, type Camera } from "../src/views/constellation/forest/camera";
import { cellX, cellY, heightAt } from "../src/views/constellation/forest/land";
import { finish, TAU, type Point, type Point3 } from "../src/views/constellation/forest/numbers";
import { ABOVE } from "../src/views/constellation/land-movement";
import { createView, type Frame } from "../src/views/constellation/land-view";
import { fitPeak, fitPeaks, START } from "../src/views/constellation/peaks/camera";
import { drawPeaks, VEIL } from "../src/views/constellation/peaks/draw";
import { buildPeaks } from "../src/views/constellation/peaks/model";
import { raise, stonePlace } from "../src/views/constellation/peaks/raise";

const nodes = [30, 12, 5].flatMap((count, peak) => Array.from({ length: count }, (_, i) => ({
  id: `s${peak}-${i}`, t: `Story ${i}`, g: i % 2 ? "shipped" : "ready", c: `p${peak}`, ek: `epic:${peak}-${Math.floor(i / 9)}`, e: "Epic",
})));
const raised = finish(raise(buildPeaks({ nodes, edges: [] }, (id) => id), { land: "one", stones: "one" }));
const WIDE: Frame = { left: 250, top: 100, width: 1100, height: 700, window: { width: 1400, height: 900 } };
const angles = Array.from({ length: 12 }, (_, i) => ({ turn: i * TAU / 12, tilt: [0, 0.47, ABOVE] })).flatMap(({ turn, tilt }) => tilt.map((lean) => ({ turn, tilt: lean })));
const seen = (camera: Camera, [x, y, z]: Point3): Point => {
  const at = project(camera, WIDE);
  return [at.x(x, y), at.y(x, y, z)];
};
const corners = raised.cairns.flatMap((cairn) => cairn.stones.map((laid) => ({
  peak: cairn.peak, index: laid.stone.index,
  points: laid.cut.corners.map(([x, y, z]): Point3 => [cairn.x + laid.at[0] + x, cairn.y + laid.at[1] + y, cairn.z + laid.at[2] + z]),
})));

test("a_peak_fills_the_map_and_lies_wholly_in_it", () => {
  for (const angle of angles) for (const [index, peak] of raised.peaks.entries()) {
    const camera = fitPeak(raised, index, WIDE, angle), ground: Point3[] = [];
    for (let ring = 0; ring <= 4; ring += 1) for (let i = 0; i < 72; i += 1) {
      const turn = i * TAU / 72, x = peak.x + Math.cos(turn) * peak.top * ring / 4, y = peak.y + Math.sin(turn) * peak.top * ring / 4;
      ground.push([x, y, heightAt(raised.land, x, y)]);
    }
    const points = [...ground, ...corners.filter((one) => one.peak === index).flatMap(({ points }) => points)].map((point) => seen(camera, point));
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
    expect(Math.min(...xs)).toBeGreaterThan(10);
    expect(Math.max(...xs)).toBeLessThan(WIDE.width - 10);
    expect(Math.min(...ys)).toBeGreaterThan(10);
    expect(Math.max(...ys)).toBeLessThan(WIDE.height - 10);
    expect(camera.scale).toBeGreaterThan(fitPeaks(raised, WIDE, angle).scale);
    expect(camera.scale).toBeLessThanOrEqual(9);
    if (camera.scale < 5) expect(Math.max((Math.max(...xs) - Math.min(...xs)) / WIDE.width, (Math.max(...ys) - Math.min(...ys)) / WIDE.height)).toBeGreaterThan(0.5);
  }
});

/** The actual stone-body paths, in order, with how many ground strips were already painted. */
function painted(camera: Camera) {
  let path: Point[] = [], strips = 0;
  const bodies: { path: Point[]; strips: number }[] = [];
  const context = new Proxy({
    globalAlpha: 1, fillStyle: "", beginPath() { path = []; },
    moveTo(x: number, y: number) { path.push([x, y]); }, lineTo(x: number, y: number) { path.push([x, y]); },
    quadraticCurveTo(x: number, y: number) { path.push([x, y]); },
    fill() {
      // Ground is the only thing filled with plain paper before the last stone.
      if (this.globalAlpha === 1 && this.fillStyle === "#fff") strips += 1;
      if (this.globalAlpha === VEIL.done || this.globalAlpha === VEIL.open) bodies.push({ path: [...path], strips });
    },
  }, { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
  drawPeaks(context, raised, camera, WIDE, 1, { paper: "#fff", ink: "#000", labelFont: "sans-serif" });
  return { bodies, strips };
}

const matches = (path: Point[], projected: Point[]) => path.some(([x, y]) => projected.some(([a, b]) => Math.hypot(x - a, y - b) < 0.00001));

test("the_drawn_stone_of_the_story_is_the_one_that_stays", () => {
  // A stone in a multi-stone course has a real sideways offset as well as its height.
  const cairn = raised.cairns.find((one) => one.stones.length > 6)!;
  const laid = cairn.stones.find(({ at }) => Math.hypot(at[0], at[1]) > 2)!;
  const middle: Point3 = [cairn.x + laid.at[0], cairn.y + laid.at[1], cairn.z + laid.at[2]];
  const anchor = stonePlace(raised, laid.stone.index)!;
  expect(anchor).toEqual(middle);
  expect(stonePlace(raised, -1)).toBeNull();

  const view = createView(fitPeaks, START);
  view.show(raised, false);
  const first = view.at(WIDE, 0)!, kept = seen(first, middle), shape = corners.find(({ index }) => index === laid.stone.index)!;
  const check = (scale: number) => {
    const camera = view.at(WIDE, 0)!, [x, y] = seen(camera, middle);
    expect(Math.hypot(x - kept[0], y - kept[1])).toBeLessThan(0.01);
    expect(camera.scale).toBeCloseTo(scale, 10);
    // Match a corner of the very stone the painter drew, independently of the anchor helper.
    expect(painted(camera).bodies.some(({ path }) => matches(path, shape.points.map((point) => seen(camera, point))))).toBe(true);
  };
  view.turn(anchor, 1.4, 0.6);
  check(first.scale);
  view.zoom(...kept, 1.5);
  check(first.scale * 1.5);
  view.turn(anchor, -2.8, -0.7);
  check(first.scale * 1.5);
  view.look({ turn: Math.PI, tilt: ABOVE }, anchor, middle, 0, true);
  check(first.scale * 1.5);
});

test("a_peak_never_hides_its_own_cairns_from_any_angle", () => {
  for (const angle of angles) {
    const camera = fitPeaks(raised, WIDE, angle), { bodies, strips } = painted(camera), { land } = raised;
    const byRow = Math.abs(Math.cos(angle.turn)) >= Math.abs(Math.sin(angle.turn)), down = (byRow ? Math.cos(angle.turn) : Math.sin(angle.turn)) > 0;
    const count = byRow ? land.rows : land.columns, spacing = byRow ? cellY(land) : cellX(land), half = (byRow ? land.depth : land.width) / 2;
    expect(bodies).toHaveLength(corners.length);
    // Each strip once, the ring around each number, and two cut sides at most: nothing else covers the stones.
    expect(strips).toBeGreaterThanOrEqual(count);
    expect(strips).toBeLessThanOrEqual(count + raised.peaks.length + 2);
    for (const stone of corners) {
      const peak = raised.peaks[stone.peak]!, centre = byRow ? peak.y : peak.x;
      // Every ground strip meeting the top must have been filled before any of its stones.
      const last = Array.from({ length: count }, (_, strip) => strip).filter((strip) =>
        strip * spacing - half <= centre + peak.top && (strip + 1) * spacing - half >= centre - peak.top
      ).reduce((latest, strip) => Math.max(latest, down ? count - strip : strip + 1), 0);
      const world = stone.points.map((point) => seen(camera, point)), body = bodies.find(({ path }) => matches(path, world));
      expect(body, `stone ${stone.index} at ${angle.turn}, ${angle.tilt}`).toBeDefined();
      expect(body!.strips).toBeGreaterThanOrEqual(last);
    }
  }
});
