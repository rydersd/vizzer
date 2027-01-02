/** Hiking trails: where they run. Story: product-spec/stories/peaks-trails.md */
import { expect, test } from "vitest";

import { heightAt, type Ground } from "../src/views/constellation/forest/land";
import { finish, resample, type Point } from "../src/views/constellation/forest/numbers";
import { project as placeOn } from "../src/views/constellation/forest/camera";
import { fitPeaks, START } from "../src/views/constellation/peaks/camera";
import { drawLinks } from "../src/views/constellation/peaks/draw";
import { buildPeaks } from "../src/views/constellation/peaks/model";
import { raise } from "../src/views/constellation/peaks/raise";
import { findTrails, TRAIL, type Stop, type Trails } from "../src/views/constellation/peaks/trails";

const away = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);
const long = (line: Point[]) => line.slice(1).reduce((sum, point, i) => sum + away(line[i]!, point), 0);
/** How far a place is from the nearest stretch of a line. */
const beside = (at: Point, line: Point[]) => Math.min(...line.slice(1).map((b, i) => {
  const a = line[i]!, dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return away(at, [a[0] + dx * t, a[1] + dy * t]);
}));

/** A project with peaks of these sizes; each peak has cairns of up to nine stones and a few loose ones, and needs the next peak. */
function project(sizes: number[], isDone: (i: number) => boolean = (i) => i % 2 === 0) {
  const nodes = sizes.flatMap((count, peak) => Array.from({ length: count }, (_, i) => ({
    id: `s${peak}-${i}`, t: `Story ${i}`, g: isDone(i) ? "shipped" : "ready", c: `p${peak}`,
    ...(i % 5 === 4 ? {} : { ek: `epic:${peak}-${Math.floor(i / 9)}`, e: "Epic" }),
  })));
  const first = sizes.map((_, peak) => nodes.findIndex(({ c }) => c === `p${peak}`));
  // Two peaks that need each other, and every other one needs the one before it.
  const edges = sizes.length > 1 ? [[first[0]!, first[1]!], ...first.slice(1).map((at, i) => [at, first[i]!])] : [];
  return buildPeaks({ nodes, edges } as unknown as Parameters<typeof buildPeaks>[0], (id) => id);
}
const SIZES = [[30, 12, 5], [1], [2, 1], [60, 45, 3, 3, 1, 1, 24, 9], [150, 8, 8], Array.from({ length: 14 }, (_, i) => 3 + i * 4)];
const ranges = SIZES.flatMap((sizes, i) => ["one", "two", "three", "four"].map((land) => ({ name: `${i} ${land}`, raised: finish(raise(project(sizes), { land, stones: "one" })) })));

/** Ground of one shape, and stops on it. */
function slope(height: (x: number, y: number) => number): Ground {
  const ground: Ground = { width: 600, depth: 500, columns: 100, rows: 84, heights: [] };
  for (let j = 0; j <= ground.rows; j += 1) for (let i = 0; i <= ground.columns; i += 1) ground.heights.push(height(i * 6 - 300, (j * 500) / 84 - 250));
  return ground;
}
const stop = (x: number, y: number, foot = 12): Stop => ({ x, y, foot, isGoal: true });
const find = (ground: Ground, peaks: Stop[][], needs: [number, number][] = []): Trails => finish(findTrails(ground, peaks, needs));

test("every_peak_and_cairn_can_be_reached", () => {
  for (const { name, raised } of ranges) {
    const { cairns, trails: { runs } } = raised, goals = cairns.filter((cairn, i) => cairn.stones.length > 1 || cairns.findIndex(({ peak }) => peak === cairn.peak) === i);
    // Two runs meet where one ends on a point of the other; a run reaches a cairn where it ends at its foot.
    const group = [...runs.keys()].map((i) => i), top = (i: number): number => (group[i] === i ? i : top(group[i]!)), meet = (a: number, b: number) => { group[top(a)] = top(b); };
    const ends = runs.map((run) => [run[0]!, run.at(-1)!]);
    runs.forEach((run, a) => ends.forEach((some, b) => { if (a !== b && some.some((end) => run.some((point) => away(point, end) < 0.01))) meet(a, b); }));
    const at = (cairn: (typeof cairns)[number]) => [...runs.keys()].filter((i) => ends[i]!.some((end) => away(end, [cairn.x, cairn.y]) < cairn.foot + 1.6));
    for (const cairn of cairns) { const [first, ...others] = at(cairn); for (const other of others) meet(first!, other); }
    if (goals.length === 1) { expect(runs, name).toEqual([]); continue; }
    const reached = goals.map((goal) => at(goal)[0]);
    for (const [i, one] of reached.entries()) expect(one, `${name}: cairn ${i} of ${goals[i]!.stones.length} stones has a trail`).toBeDefined();
    expect(new Set(reached.map((one) => top(one!))).size, `${name}: one network`).toBe(1);
    for (const run of runs) for (const end of [run[0]!, run.at(-1)!]) {
      const isMet = runs.some((other) => other !== run && other.some((point) => away(point, end) < 0.01)) || cairns.some((cairn) => away(end, [cairn.x, cairn.y]) < cairn.foot + 1.6);
      expect(isMet, `${name}: no trail ends in the open`).toBe(true);
    }
  }
});

test("no_trail_passes_under_a_stone", () => {
  for (const { name, raised: { cairns, trails: { runs } } } of ranges) for (const run of runs) {
    const fine = resample(run, 0.5), all = long(run);
    let along = 0;
    fine.forEach((point, i) => {
      if (i) along += away(fine[i - 1]!, point);
      for (const cairn of cairns) {
        const from = away(point, [cairn.x, cairn.y]);
        if (from >= cairn.foot + TRAIL / 2) continue;
        // Only where a trail arrives at a cairn does it come closer, and it stops at the stones.
        const end = along < all / 2 ? run[0]! : run.at(-1)!;
        expect(away(end, [cairn.x, cairn.y]), `${name}: it passes too close`).toBeLessThan(cairn.foot + 1.6);
        expect(Math.min(along, all - along), `${name}: it runs along the stones`).toBeLessThan(TRAIL * 1.5);
        expect(from, `${name}: it stops at the stones`).toBeGreaterThan(cairn.foot + 0.2);
      }
    });
  }
});

test("trails_stay_on_the_land_and_bend_gently", () => {
  for (const { name, raised: { land, trails: { runs } } } of ranges) for (const run of runs) for (const [i, [x, y]] of run.entries()) {
    expect(Math.abs(x) < land.width / 2 - TRAIL && Math.abs(y) < land.depth / 2 - TRAIL, name).toBe(true);
    if (!i || i === run.length - 1) continue;
    const a = run[i - 1]!, b = run[i + 1]!, turn = Math.acos(Math.max(-1, Math.min(1, ((x - a[0]) * (b[0] - x) + (y - a[1]) * (b[1] - y)) / (away(a, [x, y]) * away([x, y], b)))));
    expect(turn, `${name}: no sharp corner inside a run`).toBeLessThan(1.2);
  }
});

test("a_trail_goes_round_steep_ground", () => {
  // A steep round hill between the two: straight over it is the shortest way.
  const hill = slope((x, y) => 120 * Math.max(0, 1 - Math.hypot(x, y) / 110)), { runs } = find(hill, [[stop(-200, 0)], [stop(200, 0)]]);
  const walked = runs.flat(), steepest = Math.max(...runs.flatMap((run) => resample(run, 4).slice(1).map((point, i, all) => { const from = i ? all[i - 1]! : run[0]!; return Math.abs(heightAt(hill, ...point) - heightAt(hill, ...from)) / Math.max(1, away(from, point)); })));
  const isJoined = (line: Point[]) => [stop(-200, 0), stop(200, 0)].every(({ x, y, foot }) => [line[0]!, line.at(-1)!].some((end) => away(end, [x, y]) < foot + 1.6));
  expect(runs.map(isJoined)).toEqual([true]);
  expect(Math.max(...walked.map(([x, y]) => heightAt(hill, x, y)))).toBeLessThan(60);
  expect(steepest).toBeLessThan(0.55);
  expect(runs.reduce((sum, run) => sum + long(run), 0), "and not by a detour without end").toBeLessThan(700);
  const flat = find(slope(() => 0), [[stop(-200, 0)], [stop(200, 0)]]).runs;
  expect(flat.reduce((sum, run) => sum + long(run), 0), "on level ground it is nearly straight").toBeLessThan(430);
});

test("a_new_trail_joins_an_older_one", () => {
  // Three stops in a fork: the second way leaves the first instead of running beside it.
  const { runs } = find(slope(() => 0), [[stop(-240, 0)], [stop(200, -30)], [stop(200, 40)]], [[2, 0]]), ways = find(slope(() => 0), [[stop(-240, 0)], [stop(200, -30)], [stop(200, 40)]], [[2, 0]]).ways;
  expect(runs.reduce((sum, run) => sum + long(run), 0)).toBeLessThan(640);
  const way = ways.get("2 0")!;
  expect(long(way)).toBeLessThan(440 * 2.2);
  // The way walks on trails that were there before it: on the points of other runs, for most of its length.
  const older = find(slope(() => 0), [[stop(-240, 0)], [stop(200, -30)], [stop(200, 40)]]).runs.flat();
  expect(way.filter((point) => older.some((one) => away(one, point) < 0.01)).length / way.length).toBeGreaterThan(0.6);
});

test("every_needed_capability_has_a_way", () => {
  for (const { name, raised } of ranges) raised.peaks.forEach(({ peak }, from) => {
    const first = (at: number) => raised.cairns.find((cairn) => cairn.peak === at)!;
    for (const { grove: to } of peak.needs) {
      const way = raised.trails.ways.get(`${from} ${to}`);
      expect(way, `${name}: ${from} needs ${to}`).toBeDefined();
      for (const [cairn, end] of [[first(from), way![0]!], [first(to), way!.at(-1)!]] as const) expect(away(end, [cairn.x, cairn.y]), `${name}: it ends at the stones`).toBeLessThan(cairn.foot + 1.6);
      for (const point of resample(way!, 6)) {
        // Inside the ring of another cairn on the way, a way passes the cairn itself.
        if (raised.cairns.some((cairn) => away(point, [cairn.x, cairn.y]) < cairn.foot + TRAIL)) continue;
        expect(Math.min(...raised.trails.runs.map((run) => beside(point, run))), `${name}: it follows the trails`).toBeLessThan(1);
      }
    }
  });
});

test("a_status_change_moves_no_trail", () => {
  for (const sizes of [SIZES[0]!, SIZES[3]!]) {
    const before = finish(raise(project(sizes), { land: "one", stones: "one" })), after = finish(raise(project(sizes, (i) => i % 3 === 0), { land: "one", stones: "one" }));
    expect(before.trails.runs.length).toBeGreaterThan(0);
    expect(after.trails).toEqual(before.trails);
    expect(after.land).toEqual(before.land);
    expect(finish(raise(project(sizes), { land: "one", stones: "two" })).trails, "nor do other stones").toEqual(before.trails);
  }
});

test("the_way_to_what_a_peak_needs_is_drawn_from_cairn_to_cairn", () => {
  const SIZE = { width: 1000, height: 700 }, peaks = buildPeaks({
    nodes: [0, 1, 2].flatMap((peak) => Array.from({ length: 9 }, (_, i) => ({ id: `s${peak}-${i}`, t: "", g: peak === 1 ? "shipped" : "ready", c: `p${peak}`, ek: `epic:${peak}`, e: "Epic" }))),
    // Each needs the other two; only the middle one is finished.
    edges: [[0, 9], [0, 18], [9, 0], [9, 18], [18, 0], [18, 9]],
  } as unknown as Parameters<typeof buildPeaks>[0], (id) => id);
  const raised = finish(raise(peaks, { land: "one", stones: "one" })), camera = fitPeaks(raised, SIZE, START), { x, y } = placeOn(camera, SIZE);
  const drawnFor = (aimed: number) => {
    const strokes: { color: string; dash: number[]; points: Point[] }[] = [];
    let points: Point[] = [], dash: number[] = [];
    const pen = { strokeStyle: "", beginPath() { points = []; }, moveTo(a: number, b: number) { points.push([a, b]); }, lineTo(a: number, b: number) { points.push([a, b]); },
      setLineDash(to: number[]) { dash = to; }, stroke() { strokes.push({ color: pen.strokeStyle, dash, points }); } };
    const context = new Proxy(pen, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
    drawLinks(context, raised, camera, SIZE, 1, { paper: "#fff", ink: "#000", labelFont: "sans-serif" }, "#c00", peaks, -1, -1, aimed);
    return strokes;
  };
  expect(drawnFor(-1)).toEqual([]);
  const isAtFoot = (at: Point, peak: number) => raised.cairns.some((cairn) => cairn.peak === peak && away(at, [cairn.x, cairn.y]) < cairn.foot + 1.6);
  for (const [at, { peak }] of raised.peaks.entries()) {
    expect(peak.needs).toHaveLength(2);
    const strokes = drawnFor(at), colored = strokes.filter(({ color }) => color === "#c00"), ordered = [...peak.needs].sort((a, b) => Number(b.done) - Number(a.done));
    expect(colored.map(({ dash }) => dash)).toEqual(ordered.map(({ done }) => (done ? [] : [7, 4])));
    // Paper lies under each dashed way, so that a solid one does not show through its gaps.
    for (const [i, { dash, points }] of strokes.entries()) if (dash.length) expect(strokes[i - 1]).toEqual({ color: "#fff", dash: [], points });
    for (const [i, { points }] of colored.entries()) {
      const way = raised.trails.ways.get(`${at} ${ordered[i]!.grove}`)!;
      expect(isAtFoot(way[0]!, at) && isAtFoot(way.at(-1)!, ordered[i]!.grove), "from a cairn here to a cairn there").toBe(true);
      expect(points, "on the ground").toEqual(way.map(([a, b]) => [x(a, b), y(a, b, heightAt(raised.land, a, b))]));
    }
  }
});
