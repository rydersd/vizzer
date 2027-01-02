/** Finding the stones on the painted sheet. Story: product-spec/stories/peaks-point-at-a-stone.md */
import { expect, test } from "vitest";
import { project } from "../src/views/constellation/forest/camera";
import { finish, type Point } from "../src/views/constellation/forest/numbers";
import { fitPeak, fitPeaks } from "../src/views/constellation/peaks/camera";
import { drawBand, drawPeaks, VEIL } from "../src/views/constellation/peaks/draw";
import { buildPeaks } from "../src/views/constellation/peaks/model";
import { bounds, stoneAt, type StoneMark } from "../src/views/constellation/peaks/point";
import { raise, stonePlace } from "../src/views/constellation/peaks/raise";

const rectangle = (left: number, top: number, right: number, bottom: number): Point[] => [[left, top], [right, top], [right, bottom], [left, bottom]];
const mark = (index: number, peak: number, polygon: Point[], after = 0): StoneMark => ({ index, peak, polygon, bounds: bounds(polygon), after });

test("the_stone_drawn_last_under_the_pointer_is_found", () => {
  const first = mark(5, 0, rectangle(0, 0, 40, 40)), last = mark(2, 1, rectangle(15, 15, 25, 25));
  const sheet = { stones: [first, last], covers: [] };
  expect(stoneAt(sheet, 20, 20)).toBe(2);
  expect(stoneAt({ ...sheet, stones: [last, first] }, 20, 20)).toBe(5);
  expect(stoneAt(sheet, 12, 20), "inside the first beats being beside the last").toBe(5);
  expect(stoneAt(sheet, 45, 20)).toBe(5);
  expect(stoneAt(sheet, 52, 20)).toBe(-1);
  expect(stoneAt(sheet, 52, 20, { reach: 20 })).toBe(5);
  expect(stoneAt(sheet, 20, 20, { inside: 0 })).toBe(5);
  const beside = mark(3, 1, rectangle(50, 5, 60, 35));
  expect(stoneAt({ stones: [beside, first], covers: [] }, 48, 20), "nearest outline, even drawn earlier").toBe(3);
});

test("its_own_peak_never_hides_a_stone_and_another_one_does", () => {
  const polygon = rectangle(0, 0, 20, 20), cover = { polygon, bounds: bounds(polygon) };
  const own = mark(1, 0, rectangle(4, 4, 16, 16), 1), behind = mark(2, 1, rectangle(4, 4, 16, 16));
  const sheet = { stones: [behind, own], covers: [cover] };
  expect(stoneAt(sheet, 10, 10)).toBe(1);
  expect(stoneAt(sheet, 10, 10, { inside: 1 }), "the other peak's paper lies over it").toBe(-1);
  expect(stoneAt({ ...sheet, covers: [] }, 10, 10, { inside: 1 })).toBe(2);
  expect(stoneAt(sheet, 10, 10, { inside: 0 })).toBe(1);
  // The same rule applies to a near miss: the hidden outline must not answer to a finger.
  expect(stoneAt({ ...sheet, stones: [behind] }, 22, 10, { reach: 20 })).toBe(-1);
  // What still shows of a stone answers, even where its hidden side is nearer.
  const half = rectangle(0, 0, 20, 10), sheets = { stones: [behind], covers: [{ polygon: half, bounds: bounds(half) }] };
  expect(stoneAt(sheets, 10, 1, { reach: 12 })).toBe(2);
  expect(stoneAt(sheets, 10, 1, { reach: 8 })).toBe(-1);
});

test("the_found_outline_is_the_painted_one", () => {
  const model = buildPeaks({ nodes: [{ id: "stone", t: "Stone", g: "ready", c: "peak" }], edges: [] }, (id) => id);
  const raised = finish(raise(model, { land: "one", stones: "two" })), size = { width: 900, height: 700 };
  const paint = { paper: "#fff", ink: "#000", labelFont: "sans-serif" };
  for (const scale of [0.5, 5]) {
    const camera = { ...fitPeak(raised, 0, size, { turn: 0.7, tilt: 0.9 }), scale };
    let path: Point[] = [], body: Point[] = [];
    const context = new Proxy({
      globalAlpha: 1,
      beginPath() { path = []; },
      moveTo(x: number, y: number) { path.push([x, y]); },
      lineTo(x: number, y: number) { path.push([x, y]); },
      quadraticCurveTo(ax: number, ay: number, bx: number, by: number) {
        // Sample the actual curve passed to the canvas independently of the finder.
        const [x, y] = path.at(-1)!;
        for (let i = 1; i <= 20; i += 1) {
          const t = i / 20, u = 1 - t;
          path.push([u * u * x + 2 * u * t * ax + t * t * bx, u * u * y + 2 * u * t * ay + t * t * by]);
        }
      },
      fill() { if (this.globalAlpha === VEIL.open) body = [...path]; },
    }, { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
    const drawing = drawPeaks(context, raised, camera, size, 1, paint), projected = project(camera, size);
    const [x, y, z] = stonePlace(raised, 0)!, middle: Point = [projected.x(x, y), projected.y(x, y, z)];
    expect(body.length).toBeGreaterThan(3);
    expect(drawing.stones).toHaveLength(1);
    const outline = drawing.stones[0]!.polygon;
    for (const [px, py] of body) {
      // Half a pixel inside the pen's actual shape is inside, and half a pixel outside is out.
      const distance = Math.hypot(px - middle[0], py - middle[1]), dx = (px - middle[0]) / distance * 0.3, dy = (py - middle[1]) / distance * 0.3;
      expect(stoneAt(drawing, px - dx, py - dy, { reach: 0 })).toBe(0);
      expect(stoneAt(drawing, px + dx, py + dy, { reach: 0 })).toBe(-1);
    }
    expect(bounds(outline).right).toBeCloseTo(bounds(body).right, 0);
    expect(bounds(outline).left).toBeCloseTo(bounds(body).left, 0);
  }
});

test("an_excluded_stone_does_not_hide_the_one_behind_it", () => {
  const behind = mark(5, 0, rectangle(0, 0, 40, 40)), front = mark(2, 0, rectangle(10, 10, 30, 30));
  const sheet = { stones: [behind, front], covers: [] };
  expect(stoneAt(sheet, 20, 20)).toBe(2);
  expect(stoneAt(sheet, 20, 20, { excluded: new Set([2]) })).toBe(5);
  expect(stoneAt(sheet, 20, 20, { excluded: new Set([2, 5]) })).toBe(-1);
});

test("only_an_excluded_stone_is_faint_and_its_outline_too", () => {
  const nodes = ["a", "b", "c", "d"].map((id, i) => ({ id, t: id, g: i % 2 ? "shipped" : "ready", c: "peak" }));
  const raised = finish(raise(buildPeaks({ nodes, edges: [] }, (id) => id), { land: "one", stones: "two" })), size = { width: 900, height: 700 };
  const bodies = [VEIL.open, VEIL.done].flatMap((veil) => [veil, veil * 0.16]), seen: { body: number; line?: number }[] = [];
  const ink = (alpha: number) => {
    const last = seen.at(-1);
    if (bodies.some((body) => Math.abs(body - alpha) < 1e-9)) seen.push({ body: alpha });
    else if (last) last.line ??= alpha;
  };
  const context = new Proxy({ globalAlpha: 1, fill() { ink(this.globalAlpha); }, stroke() { ink(this.globalAlpha); } },
    { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
  const { stones } = drawPeaks(context, raised, { ...fitPeak(raised, 0, size, { turn: 0.7, tilt: 0.9 }), scale: 5 }, size, 1, { paper: "#fff", ink: "#000", labelFont: "sans-serif", excluded: new Set([1, 2]) });
  expect(seen).toHaveLength(4);
  const painted = new Map(stones.map(({ index }, i) => [index, seen[i]!]));
  for (const [index, strength] of [[0, 1], [1, 0.16], [2, 0.16], [3, 1]] as const) {
    expect(painted.get(index)!.body).toBeCloseTo((index % 2 ? VEIL.done : VEIL.open) * strength, 9);
    expect(painted.get(index)!.line).toBeCloseTo(strength, 9);
  }
});

// Story: product-spec/stories/peaks-large-projects.md
test("a_quick_drawing_keeps_every_stone_and_number_in_place", () => {
  const nodes = Array.from({ length: 90 }, (_, i) => ({ id: `s${i}`, t: `s${i}`, g: i % 3 ? "ready" : "shipped", c: `peak ${i % 4}` }));
  const raised = finish(raise(buildPeaks({ nodes, edges: [] }, (id) => id), { land: "one", stones: "two" })), size = { width: 1200, height: 700 };
  const excluded = new Set([1, 2, 3]), near = fitPeaks(raised, size), veils = [VEIL.open, VEIL.done].flatMap((veil) => [veil, veil * 0.16]);
  for (const [scale, turn] of [[1, 0.4], [3, 0.4], [1, 1.9]] as const) {
    const drawing = (quick: boolean) => {
      const bodies: { alpha: number; path: Point[] }[] = [], calls = { stroke: 0, fill: 0 };
      let path: Point[] = [];
      const context = new Proxy({
        globalAlpha: 1,
        beginPath() { path = []; },
        moveTo(x: number, y: number) { path.push([x, y]); },
        lineTo(x: number, y: number) { path.push([x, y]); },
        quadraticCurveTo(x: number, y: number, a: number, b: number) { path.push([x, y], [a, b]); },
        stroke() { calls.stroke += 1; },
        fill() { calls.fill += 1; if (veils.some((veil) => Math.abs(veil - this.globalAlpha) < 1e-9)) bodies.push({ alpha: this.globalAlpha, path }); },
      }, { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
      const { discs, stones } = drawPeaks(context, raised, { ...near, turn, scale: near.scale * scale }, size, 1, { paper: "#fff", ink: "#000", labelFont: "sans-serif", excluded, quick });
      return { discs, bodies, calls, stones: stones.map(({ index, peak, polygon }) => ({ index, peak, polygon })) };
    };
    const full = drawing(false), quick = drawing(true);
    expect(full.bodies.length).toBeGreaterThan(20);
    expect(quick.discs).toEqual(full.discs);
    expect(quick.bodies, "the same outlines, one behind the other, and as faint").toEqual(full.bodies);
    expect(quick.stones, "and the finder knows them").toEqual(full.stones);
    expect(quick.stones).toHaveLength(quick.bodies.length);
    if (scale === 1) expect(quick.stones.map(({ index }) => index).sort((a, b) => a - b), "every story is there").toEqual(nodes.map((_, i) => i));
    expect(quick.calls.stroke + quick.calls.fill).toBeLessThan(full.calls.stroke + full.calls.fill);
  }
});

// Story: product-spec/stories/peaks-large-projects.md
test("the_bands_of_a_drawing_show_all_of_it_once", () => {
  const nodes = Array.from({ length: 90 }, (_, i) => ({ id: `s${i}`, t: `s${i}`, g: i % 3 ? "ready" : "shipped", c: `peak ${i % 4}` }));
  const raised = finish(raise(buildPeaks({ nodes, edges: [] }, (id) => id), { land: "one", stones: "two" })), size = { width: 1200, height: 701 }, ratio = 2, of = 4;
  const paint = { paper: "#fff", ink: "#000", labelFont: "sans-serif" }, near = fitPeaks(raised, size);
  // Also close up from straight above, and so far away that a pen is wider than a stone.
  for (const [scale, turn, tilt] of [[1, 0.4, near.tilt], [3, 1.9, near.tilt], [9, 0, Math.PI / 2], [0.03, 0.4, near.tilt]] as const) {
    const camera = { ...near, turn, tilt, scale: near.scale * scale };
    const marks = (draw: (context: CanvasRenderingContext2D) => void) => {
      const painted: { kind: string; path: string; top: number; bottom: number }[] = [], clips: number[][] = [];
      let lines: Point[][] = [], box: number[] = [];
      const on = (...points: Point[]) => lines.at(-1)!.push(...points);
      const mark = (kind: string, reach: number) => {
        for (const line of lines) { const { top, bottom } = bounds(line); painted.push({ kind: `${kind} ${reach}`, path: JSON.stringify(line), top: top - reach, bottom: bottom + reach }); }
      };
      draw(new Proxy({
        canvas: { width: size.width * ratio, height: size.height * ratio }, globalAlpha: 1, lineWidth: 1,
        beginPath() { lines = []; },
        moveTo(x: number, y: number) { lines.push([[x, y]]); },
        lineTo(x: number, y: number) { on([x, y]); },
        arc(x: number, y: number, r: number) { lines.push([[x, y - r], [x, y + r]]); },
        quadraticCurveTo(x: number, y: number, a: number, b: number) { on([x, y], [a, b]); },
        rect(...all: number[]) { box = all; },
        clip() { clips.push(box); },
        stroke() { mark("stroke", this.lineWidth / 2); },
        fill() { mark("fill", 0); },
      }, { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D);
      return { painted, clips };
    };
    const whole = marks((context) => { drawPeaks(context, raised, camera, size, ratio, paint); });
    expect(whole.clips).toEqual([]);
    let below = 0;
    for (let part = 0; part < of; part += 1) {
      const { painted, clips } = marks((context) => { drawBand(context, raised, camera, size, ratio, paint, { part, of }); });
      const [left, top, width, height] = clips[0]!;
      expect(clips).toHaveLength(1);
      expect([left, top, width], "it begins where the last one ended").toEqual([0, below, size.width * ratio]);
      expect(Number.isInteger(height)).toBe(true);
      below = top! + height!;
      // Everything that reaches into the band is painted there, in the order of the whole drawing.
      const shows = ({ top: from, bottom: to }: { top: number; bottom: number }) => to * ratio >= top! && from * ratio <= below;
      const key = ({ kind, path }: { kind: string; path: string }) => `${kind} ${path}`;
      expect(painted.filter(shows).map(key)).toEqual(whole.painted.filter(shows).map(key));
      if (scale >= 1) expect(painted.length, "and the rest is left out").toBeLessThan(whole.painted.length);
    }
    expect(below).toBe(size.height * ratio);
  }
});
