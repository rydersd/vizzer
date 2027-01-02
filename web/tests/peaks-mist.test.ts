import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { BANKS, banksBehind, bankStrip, gather, OVER_CAIRN, shapeCloud, spotOver, THINNING, tiltStrength, whereabouts, type Spot } from "../src/views/constellation/peaks/mist";
import { MistSheet, type Resting } from "../src/views/constellation/peaks/mist-sheet";
import { random, type Point } from "../src/views/constellation/forest/numbers";

// Story: product-spec/stories/peaks-mist.md
const LAND = { width: 600, depth: 400, rows: 80, columns: 112, heights: [0, 20, 100, 40] };
const SIDES = [{ byRow: true, down: true }, { byRow: true, down: false }, { byRow: false, down: true }, { byRow: false, down: false }];

/** What a spot takes from the mist at a point, as the canvas blends between the stops. */
function taken({ x, y, wide, tall }: Spot, [px, py]: Point): number {
  const away = Math.hypot((px - x) / wide, (py - y) / tall);
  for (let i = 1; i < THINNING.length; i += 1) {
    const [from, a] = THINNING[i - 1]!, [to, b] = THINNING[i]!;
    if (away <= to + 1e-9) return a + (b - a) * (away - from) / (to - from);
  }
  return 0;
}

test("mist_thins_over_cairns_behind_it", () => {
  expect(OVER_CAIRN).toBeLessThanOrEqual(0.3);
  const next = random(7);
  for (let round = 0; round < 50; round += 1) {
    const points = Array.from({ length: 3 + Math.floor(next() * 40) }, (): Point => [next() * 300, next() * (20 + round * 4)]), spot = spotOver(points);
    for (const point of points) expect(1 - taken(spot, point)).toBeLessThanOrEqual(0.3);
    // It has all its strength again at the rim, so no edge shows.
    expect(taken(spot, [spot.x + spot.wide, spot.y])).toBeCloseTo(0);
  }
});

test("mist_drifts_to_the_right_and_comes_back_after_fading_out", () => {
  const clouds = gather("a", LAND, 7, 6);
  for (const face of SIDES) for (const cloud of clouds) {
    const right = ({ x, y }: { x: number; y: number }) => (face.byRow ? (face.down ? x : -x) : face.down ? -y : y);
    let before = whereabouts(cloud, 0, LAND, face), turns = 0;
    for (let seconds = 1; seconds <= 600; seconds += 1) {
      const now = whereabouts(cloud, seconds, LAND, face);
      if (right(now) < right(before)) {
        turns += 1;
        expect(Math.max(before.strength, now.strength)).toBeLessThan(0.1);
      }
      expect(Math.abs(now.strength - before.strength)).toBeLessThan(0.1);
      before = now;
    }
    expect(turns).toBeGreaterThan(0);
  }
});

test("each_bank_lies_on_the_edge_between_two_layers", () => {
  const clouds = gather("a", LAND, 30, 6);
  expect(new Set(clouds.map(({ bank }) => bank)).size).toBe(BANKS);
  for (const face of SIDES) for (const cloud of clouds) {
    const { x, y } = whereabouts(cloud, 5, LAND, face), strips = face.byRow ? LAND.rows : LAND.columns;
    const edge = face.byRow ? (y / LAND.depth + 0.5) * strips : (x / LAND.width + 0.5) * strips;
    expect(face.down ? strips - edge : edge).toBeCloseTo(bankStrip(cloud.bank, strips));
  }
});

test("no_bank_is_before_the_open_peak_or_over_its_top", () => {
  expect(banksBehind(undefined, LAND, SIDES[0]!)).toBe(BANKS);
  for (const face of SIDES) for (const peak of [{ x: -200, y: -120, top: 30 }, { x: 0, y: 0, top: 50 }, { x: 220, y: 130, top: 20 }]) {
    const away = (at: number, size: number) => (face.down ? 0.5 - at / size : 0.5 + at / size) * size;
    const size = face.byRow ? LAND.depth : LAND.width, strips = face.byRow ? LAND.rows : LAND.columns, top = away(face.byRow ? peak.y : peak.x, size) - peak.top;
    const depths = Array.from({ length: BANKS }, (_, bank) => bankStrip(bank, strips) / strips * size);
    expect(banksBehind(peak, LAND, face)).toBe(depths.filter((depth) => depth <= top).length);
  }
});

test("there_is_no_mist_from_straight_above", () => {
  expect(tiltStrength(Math.PI / 2)).toBe(0);
  expect(tiltStrength(0.47)).toBe(1);
});

test("the_same_land_has_the_same_weather_and_another_land_another", () => {
  expect(gather("a", LAND, 7, 6)).toEqual(gather("a", LAND, 7, 6));
  expect(gather("a", LAND, 7, 6)).not.toEqual(gather("b", LAND, 7, 6));
  for (const { z } of gather("a", LAND, 7, 6)) { expect(z).toBeGreaterThanOrEqual(20); expect(z).toBeLessThanOrEqual(50); }
  expect(shapeCloud(1)).toEqual(shapeCloud(1));
});

/* ---- work that is interrupted ---- */

vi.mock("../src/views/constellation/land-theme", () => ({ readTheme: () => ({ paper: [255, 255, 255], ink: [0, 0, 0] }) }));

/** A sheet without a browser: it takes every call and paints nothing. */
function bareSheet(): HTMLCanvasElement {
  const shown = new Set<string>(), gradient = { addColorStop() { /* No color. */ } };
  const context: unknown = new Proxy({}, { get: (_, name) => (name === "canvas" ? sheet : () => gradient), set: () => true });
  const sheet = { width: 0, height: 0, style: {}, getContext: () => context, hasAttribute: (name: string) => shown.has(name), toggleAttribute: (name: string, on: boolean) => { if (on) shown.add(name); else shown.delete(name); } };
  return sheet as unknown as HTMLCanvasElement;
}
/** Long enough that work which should have stopped would show. */
const settled = () => new Promise((done) => setTimeout(done, 120));
/** Waits for something to come true, however busy the computer is. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 4_000 });
const shows = (sheet: HTMLCanvasElement) => until(() => expect(sheet.hasAttribute("data-shown")).toBe(true));
/** Land at rest, which counts how often its outlines are asked for and how far they are read. */
function restingLand(pieces: number, fail = () => false, each: (piece: number) => void = () => undefined) {
  const read = { begun: 0, pieces: 0 };
  const drawing = { discs: [], stones: [], covers: [], *outlines() {
    read.begun += 1;
    for (let strip = 0; strip < pieces; strip += 1) {
      if (fail()) throw new Error("no room for a sheet");
      read.pieces += 1;
      each(read.pieces);
      for (const until = performance.now() + 1; performance.now() < until;);
      yield { strip, strips: pieces, polygon: [[0, 0], [9, 0], [9, 9]] as Point[] };
    }
  } };
  const camera = { turn: 0, tilt: 0.4, scale: 1, x: 0, y: 0, z: 0, shiftX: 0, shiftY: 0 };
  return { read, resting: { raised: { land: { ...LAND, byRow: [], byColumn: [] }, peaks: [], cairns: [] }, camera, size: { width: 300, height: 200 }, inside: -1, seed: "a", paper: "#fff", ink: "#000", drawing } as unknown as Resting };
}
beforeEach(() => {
  vi.stubGlobal("document", { createElement: bareSheet });
  vi.stubGlobal("requestAnimationFrame", (next: () => void) => setTimeout(next));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  vi.stubGlobal("window", globalThis);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("mist_that_failed_once_gathers_when_it_is_wanted_again", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined), state = { wanted: true, away: false, still: true };
  let broken = true;
  const { resting } = restingLand(5, () => broken), sheet = bareSheet(), mist = new MistSheet(sheet, () => state);
  mist.rest(resting);
  await until(() => expect(errors).toHaveBeenCalledTimes(1));
  expect(sheet.hasAttribute("data-shown")).toBe(false);
  broken = false;
  for (const wanted of [false, true]) { state.wanted = wanted; mist.update(); }
  await shows(sheet);
  mist.lift();
});

test.each(["wanted", "away"] as const)("gathering_stops_at_once_when_nobody_sees_it_%s", async (which) => {
  const state = { wanted: true, away: false, still: true }, sheet = bareSheet(), mist = new MistSheet(sheet, () => state);
  const change = () => { state[which] = !state[which]; mist.update(); };
  const { read, resting } = restingLand(60, undefined, (piece) => { if (piece === 20) change(); });
  mist.rest(resting);
  await until(() => expect(read.pieces).toBeGreaterThanOrEqual(20));
  await settled();
  expect(read.pieces).toBe(20);
  expect(sheet.hasAttribute("data-shown")).toBe(false);
  change();
  await shows(sheet);
  expect(read).toEqual({ begun: 2, pieces: 80 });
  mist.lift();
});

test("mist_of_another_land_never_shows", async () => {
  const state = { wanted: true, away: false, still: true }, next = restingLand(5), sheet = bareSheet(), mist = new MistSheet(sheet, () => state);
  const old = restingLand(60, undefined, (piece) => { if (piece === 20) mist.land(next.resting); });
  mist.rest(old.resting);
  await until(() => expect(old.read.pieces).toBeGreaterThanOrEqual(20));
  await settled();
  expect(old.read.pieces).toBe(20);
  expect(sheet.hasAttribute("data-shown")).toBe(false);
  mist.rest(next.resting);
  await shows(sheet);
  mist.land(old.resting);
  expect(sheet.hasAttribute("data-shown")).toBe(false);
});
