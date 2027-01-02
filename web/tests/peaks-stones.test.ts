/** The sorts of stone. Story: product-spec/stories/peaks-stones.md */
import { expect, test } from "vitest";

import { TAU } from "../src/views/constellation/forest/numbers";
import { pitsOf, SORT_NAMES, SORTS, stack, type LaidStone, type SortName } from "../src/views/constellation/peaks/cairn";
import { drawSample } from "../src/views/constellation/peaks/draw";
import type { Cairn } from "../src/views/constellation/peaks/model";

const cairn = (id: string, count: number, isDone: (i: number) => boolean = () => true): Cairn => ({
  isEpic: true, id, title: "", stones: Array.from({ length: count }, (_, index) => ({ index, id: `${index}`, title: "", done: isDone(index) })),
});
const IDS = Array.from({ length: 60 }, (_, i) => `epic:${i}`);
const sortsOf = (stones: LaidStone[]) => stones.map(({ cut }) => cut.sort);
const counted = (sorts: SortName[]) => SORT_NAMES.map((name) => sorts.filter((sort) => sort === name).length).sort((a, b) => b - a);

test("a_cairn_has_one_main_sort_and_a_few_others", () => {
  const mains = new Set<string>();
  let others = 0;
  for (const id of IDS) {
    const sorts = sortsOf(stack(cairn(id, 40), "one").stones), [most, second] = counted(sorts) as [number, number];
    others += new Set(sorts).size - 1;
    expect(most, `${id}: a main sort`).toBeGreaterThanOrEqual(second);
    mains.add(SORT_NAMES.find((name) => sorts.filter((sort) => sort === name).length === most)!);
  }
  expect(mains.size, "every sort is the main one somewhere").toBe(SORT_NAMES.length);
  expect(others / IDS.length).toBeGreaterThan(2);
  // Over all cairns, the main sort makes up a good part, and no cairn is all of one sort.
  const shares = IDS.map((id) => counted(sortsOf(stack(cairn(id, 40), "one").stones))[0]! / 40);
  expect(shares.reduce((a, b) => a + b, 0) / shares.length).toBeGreaterThan(0.35);
  expect(Math.max(...shares)).toBeLessThan(1);
});

test("sort_never_changes_with_status", () => {
  for (const id of IDS.slice(0, 20)) {
    const before = stack(cairn(id, 17, () => false), "one"), after = stack(cairn(id, 17, (i) => i < 9), "one");
    expect(after.stones.map(({ at, cut }) => [at, cut])).toEqual(before.stones.map(({ at, cut }) => [at, cut]));
    expect(sortsOf(stack(cairn(id, 17), "two").stones), "new stones are other stones").not.toEqual(sortsOf(before.stones));
  }
});

/** The stones of each sort, out of many cairns. */
const bySort = new Map<SortName, LaidStone[]>(SORT_NAMES.map((name) => [name, []]));
for (const id of IDS) for (const laid of stack(cairn(id, 40), "one").stones) bySort.get(laid.cut.sort)!.push(laid);

test("each_sort_has_its_own_shape", () => {
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
  const flat = (name: SortName) => middle(bySort.get(name)!.map(({ cut }) => cut.tall / cut.wide));
  expect(flat("slate")).toBeLessThan(flat("slab") * 0.6);
  expect(flat("slab")).toBeLessThan(flat("cobble"));
  expect(flat("cobble")).toBeLessThan(flat("crag"));
  for (const [name, stones] of bySort) {
    expect(stones.length, name).toBeGreaterThan(20);
    for (const { cut } of stones) {
      expect(cut.corners.length, `${name}: no more corners than a block has`).toBeLessThanOrEqual(17);
      expect(cut.corners.flat().every(Number.isFinite)).toBe(true);
      expect(pitsOf(cut).length > 0, name).toBe(name === "lava");
    }
  }
  // Pores lie on the rock: inside the block it was cut from, and all around it.
  const pits = pitsOf(bySort.get("lava")![0]!.cut), { wide, deep, tall } = bySort.get("lava")![0]!.cut, reach = Math.max(wide, deep, tall) * 1.3;
  for (const { ring } of pits) for (const [x, y, z] of ring) expect(Math.hypot(x, y, z)).toBeLessThan(reach);
  expect(new Set(pits.map(({ faces: [x, y] }) => Math.floor(((Math.atan2(y, x) + TAU) % TAU) / (TAU / 4)))).size).toBe(4);
});

/** What the painter does for one stone: each fill and stroke, with its color and points. */
function painted(laid: LaidStone, done: boolean, scale: number, quick = false) {
  const marks: { kind: "fill" | "stroke"; color: string; dash: number[]; points: number }[] = [];
  let points = 0, dash: number[] = [];
  const pen = {
    canvas: { width: 400, height: 400 }, fillStyle: "", strokeStyle: "",
    beginPath() { points = 0; }, moveTo() { points += 1; }, lineTo() { points += 1; }, quadraticCurveTo() { points += 1; },
    setLineDash(to: number[]) { dash = to; },
    fill() { marks.push({ kind: "fill", color: pen.fillStyle, dash: [], points }); }, stroke() { marks.push({ kind: "stroke", color: pen.strokeStyle, dash, points }); },
  };
  const context = new Proxy(pen, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const one = { cairn: cairn("one", 1), stones: [{ ...laid, stone: { ...laid.stone, done } }], height: 20, foot: 20, peak: 0, x: 0, y: 0, z: 0 };
  drawSample(context, one, { turn: 0.5, tilt: 0.5, scale, x: 0, y: 0, z: 0, shiftX: 0, shiftY: 0 }, { width: 400, height: 400 }, { paper: "#fff", ink: "#000", labelFont: "", quick });
  return marks;
}

test("unfinished_stones_are_outline_only_for_every_sort", () => {
  for (const [name, stones] of bySort) for (const laid of stones.slice(0, 20)) {
    const open = painted(laid, false, 4), done = painted(laid, true, 4);
    expect(open.map(({ kind }) => kind), name).toEqual(["fill", "stroke"]);
    expect(open[0]!.color).toBe("#fff");
    expect(open[1]!.dash.length, `${name}: dotted`).toBe(2);
    expect(done.every(({ dash }) => !dash.length), `${name}: never dotted`).toBe(true);
    expect(done[1]!.kind, `${name}: a thick outline`).toBe("fill");
    const inside = done.slice(2).reduce((sum, { points }) => sum + points, 0);
    if (name === "cobble") expect(inside, "a cobble is smooth").toBe(0);
    if (name === "lava") expect(done.at(-1)!.kind, "small pores are ink").toBe("fill");
    if (name === "crag" || name === "slate" || name === "slab") expect(inside, name).toBeGreaterThan(0);
  }
});

test("no_sort_costs_more_than_a_block_while_the_land_turns", () => {
  const points = (name: SortName, scale: number) => { const some = bySort.get(name)!.slice(0, 60); return some.reduce((all, laid) => all + painted(laid, true, scale, true).reduce((sum, mark) => sum + mark.points, 0), 0) / some.length; };
  for (const name of SORT_NAMES) {
    for (const laid of bySort.get(name)!.slice(0, 20)) expect(painted(laid, true, 2, true).map(({ kind }) => kind), name).toEqual(["fill", "stroke"]);
    // A whole large range: a few pixels for each stone.
    expect(points(name, 0.25), name).toBeLessThan(points("block", 0.25) * 1.2);
  }
  expect(Object.values(SORTS).every(({ rings }) => rings.reduce((sum, [corners]) => sum + corners, 0) <= 17)).toBe(true);
});
