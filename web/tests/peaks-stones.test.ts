/** The sorts of stone. Story: product-spec/stories/peaks-stones.md */
import { expect, test } from "vitest";

import { clamp, TAU, type Point } from "../src/views/constellation/forest/numbers";
import { pitsOf, roomFor, SORT_NAMES, SORTS, stack, stackSized, type LaidStone, type SortName } from "../src/views/constellation/peaks/cairn";
import { drawSample } from "../src/views/constellation/peaks/draw";
import { contains } from "../src/views/constellation/peaks/point";
import type { Cairn } from "../src/views/constellation/peaks/model";

const cairn = (id: string, count: number, isDone: (i: number) => boolean = () => true): Cairn => ({
  isEpic: true, id, title: "", stones: Array.from({ length: count }, (_, index) => ({ index, id: `${index}`, title: "", done: isDone(index) })),
});
const IDS = Array.from({ length: 60 }, (_, i) => `epic:${i}`);
const sortsOf = (stones: LaidStone[]) => stones.map(({ cut }) => cut.sort);
const counted = (sorts: SortName[]) => SORT_NAMES.map((name) => sorts.filter((sort) => sort === name).length).sort((a, b) => b - a);

test("a_cairn_has_one_main_sort_and_a_few_others", () => {
  const mains = new Set<string>();
  let others = 0, clear = 0;
  for (const id of IDS) {
    const sorts = sortsOf(stack(cairn(id, 40), "one").stones), [most, second] = counted(sorts) as [number, number];
    others += new Set(sorts).size - 1;
    if (most >= second * 1.5) clear += 1;
    mains.add(SORT_NAMES.find((name) => sorts.filter((sort) => sort === name).length === most)!);
  }
  expect(mains.size, "every sort is the main one somewhere").toBe(SORT_NAMES.length);
  expect(others / IDS.length).toBeGreaterThan(2);
  expect(clear / IDS.length, "the main sort stands out from the next one").toBeGreaterThan(0.75);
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
function painted(laid: LaidStone, done: boolean, scale: number, quick = false, turn = 0.5) {
  const marks: { kind: "fill" | "stroke"; color: string; dash: number[]; points: number; path: Point[] }[] = [];
  let points = 0, dash: number[] = [], path: Point[] = [], last: Point = [0, 0];
  const to = (x: number, y: number) => { points += 1; path.push([x, y]); last = [x, y]; };
  const pen = {
    canvas: { width: 400, height: 400 }, fillStyle: "", strokeStyle: "",
    beginPath() { points = 0; path = []; }, moveTo: to,
    // Also between its ends, where a line could cross a notch.
    lineTo(x: number, y: number) { for (const t of [0.25, 0.5, 0.75]) path.push([last[0] + (x - last[0]) * t, last[1] + (y - last[1]) * t]); to(x, y); },
    quadraticCurveTo(a: number, b: number, x: number, y: number) {
      for (const t of [0.25, 0.5, 0.75]) path.push([(1 - t) ** 2 * last[0] + 2 * t * (1 - t) * a + t * t * x, (1 - t) ** 2 * last[1] + 2 * t * (1 - t) * b + t * t * y]);
      to(x, y);
    },
    setLineDash(made: number[]) { dash = made; },
    fill() { marks.push({ kind: "fill", color: pen.fillStyle, dash: [], points, path }); }, stroke() { marks.push({ kind: "stroke", color: pen.strokeStyle, dash, points, path }); },
  };
  const context = new Proxy(pen, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const one = { cairn: cairn("one", 1), stones: [{ ...laid, stone: { ...laid.stone, done } }], height: 20, foot: 20, peak: 0, x: 0, y: 0, z: 0 };
  drawSample(context, one, { turn, tilt: 0.5, scale, x: 0, y: 0, z: 0, shiftX: 0, shiftY: 0 }, { width: 400, height: 400 }, { paper: "#fff", ink: "#000", labelFont: "", quick });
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

test("lines_and_pores_stay_inside_the_outline", () => {
  for (const [name, stones] of bySort) for (const laid of stones.slice(0, 20)) for (const turn of [0.5, 2.1, 3.7, 5.3]) {
    const [body, , ...marks] = painted(laid, true, 4, false, turn), edge = body!.path;
    for (const { path } of marks) for (const [x, y] of path) {
      if (contains(edge, x, y)) continue;
      const away = Math.min(...edge.map(([ax, ay], i) => {
        const [bx, by] = edge[(i + 1) % edge.length]!, dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        return Math.hypot(x - ax - dx * t, y - ay - dy * t);
      }));
      expect(away, `${name}: a mark outside the stone, in pixels`).toBeLessThan(0.6);
    }
  }
});

test("no_sort_costs_more_than_a_block_while_the_land_turns", () => {
  const points = (name: SortName, scale: number) => { const some = bySort.get(name)!.slice(0, 60); return some.reduce((all, laid) => all + painted(laid, true, scale, true).reduce((sum, mark) => sum + mark.points, 0), 0) / some.length; };
  for (const name of SORT_NAMES) {
    for (const laid of bySort.get(name)!.slice(0, 20)) expect(painted(laid, true, 2, true).map(({ kind }) => kind), name).toEqual(["fill", "stroke"]);
    // A whole large range: a few pixels for each stone.
    expect(points(name, 0.25), name).toBeLessThan(points("block", 0.25) * 1.2);
    // Nearer, with round corners: notches and bumps only come where few stones are in view.
    expect(points(name, 1.1), name).toBeLessThan(points("block", 1.1) * 1.2);
  }
  expect(Object.values(SORTS).every(({ rings }) => rings.reduce((sum, [corners]) => sum + corners, 0) <= 17)).toBe(true);
});

/* ---- sizes ---- */

const MIX = [1, 2, 3, 4, 5, null];
/** A cairn whose stories have these sizes, in laying order: finished first, and each needs some of those before it. */
function sized(id: string, count: number, sizeAt: (i: number) => number | null, needs: (i: number) => number[] = () => []): Cairn {
  const plain = cairn(id, count, (i) => i < count * 0.6);
  return { ...plain, stones: plain.stones.map((stone, i) => ({ ...stone, id: `${id}-${i}`, size: sizeAt(i) })), needs: new Map(plain.stones.map(({ index }) => [index, needs(index)])) };
}
/** How much of the picture a stone covers from a usual height, over a whole turn: the area inside its outermost corners. */
function covers({ cut }: LaidStone): number {
  const turns = 12, tilt = 0.47;
  return Array.from({ length: turns }, (_, turn) => {
    const cos = Math.cos((turn / turns) * TAU), sin = Math.sin((turn / turns) * TAU);
    const seen = cut.corners.map(([x, y, z]): Point => [x * cos - y * sin, (x * sin + y * cos) * Math.sin(tilt) - z * Math.cos(tilt)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const side = (points: Point[]) => points.reduce<Point[]>((line, at) => {
      for (let a = line.at(-2), b = line.at(-1); a && b && (b[0] - a[0]) * (at[1] - a[1]) <= (b[1] - a[1]) * (at[0] - a[0]); a = line.at(-2), b = line.at(-1)) line.pop();
      return [...line, at];
    }, []).slice(0, -1);
    const around = [...side(seen), ...side([...seen].reverse())];
    return Math.abs(around.reduce((sum, [x, y], i) => { const [a, b] = around[(i + 1) % around.length]!; return sum + x * b - a * y; }, 0)) / 2;
  }).reduce((sum, area) => sum + area, 0) / turns;
}

test("a_bigger_story_is_a_bigger_stone_for_every_sort", () => {
  const seen = new Map<number | null, Map<SortName, number[]>>(MIX.map((size) => [size, new Map()]));
  for (const id of IDS) for (const laid of stackSized(sized(id, 24, (i) => MIX[i % 6]!), "one").stones) {
    const sorts = seen.get(laid.stone.size!)!;
    sorts.set(laid.cut.sort, [...(sorts.get(laid.cut.sort) ?? []), covers(laid)]);
  }
  const all = (size: number | null) => [...seen.get(size)!.values()].flat(), middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
  for (const size of [1, 2, 3, 4]) expect(Math.max(...all(size)), `no stone of size ${size} looks bigger than any of size ${size + 1}`).toBeLessThan(Math.min(...all(size + 1)));
  for (const [size, sorts] of seen) {
    expect([...sorts.keys()].sort(), `size ${size}: a slate of 5 is a slab`).toEqual(SORT_NAMES.filter((name) => size !== 5 || name !== "slate").sort());
    for (const [sort, areas] of sorts) expect(middle(areas) / middle(all(size)), `${sort} of size ${size}`).toBeGreaterThan(0.85);
    for (const [sort, areas] of sorts) expect(middle(areas) / middle(all(size)), `${sort} of size ${size}`).toBeLessThan(1.15);
  }
  expect(middle(all(5)) / middle(all(1)), "as strong as in the forest").toBeGreaterThan(7);
  expect(middle(all(5)) / middle(all(1))).toBeLessThan(9);
  expect(middle(all(null)) / middle(all(3)), "without a size it takes the room of a 3").toBeCloseTo(1, 1);
});

test("cairns_hold_with_any_mix_of_sizes", () => {
  let tight = 0, all = 0;
  const kinds: [name: string, size: (i: number, by: number) => number | null, needs: (i: number, by: number) => number[]][] = [
    ["mixed", (i, by) => MIX[(i * 7 + by * 5 + (i * i) % 5) % 6]!, (i, by) => (i && (i + by) % 2 ? [(i * 5 + by) % i] : [])],
    ["falling along a chain", (i) => 5 - (i % 5), (i) => (i ? [i - 1] : [])],
    ["a large one among small ones", (i, by) => (i === by % 9 ? 5 : 1), (i) => (i > 2 ? [i - 1, i - 3] : [])],
    ["tangled", (i, by) => MIX[(i * 5 + by) % 6]!, (i) => (i % 4 ? [i - 1 - ((i * 7) % 20), i - 1 - ((i * 13) % 20)].filter((needed) => needed >= 0) : [])],
    ["only large ones", () => 5, () => []],
  ];
  for (const [name, size, needs] of kinds) for (const count of [1, 2, 3, 5, 6, 7, 9, 14, 30, 80]) for (let by = 0; by < 12; by += 1) {
    const one = sized(`${name} ${count} ${by}`, count, (i) => size(i, by), (i) => needs(i, by)), made = stackSized(one, "one"), at = new Map(made.stones.map((laid) => [laid.stone.index, laid]));
    const what = `${name}, ${count} stones, no. ${by}`;
    expect(new Set(made.stones.map(({ stone }) => stone)), what).toEqual(new Set(one.stones));
    expect(made.foot, `${what}: the land sees the same cairn as without sizes`).toBe(roomFor(count).foot);
    for (const { stone, cut, at: [x, y, z] } of made.stones) {
      for (const needed of one.needs!.get(stone.index)!) expect(z, `${what}: what it needs lies lower`).toBeGreaterThan(at.get(needed)!.at[2]);
      const low = z - cut.tall;
      // Here no finished story needs an unfinished one.
      if (stone.done) expect(made.stones.some((other) => !other.stone.done && other.at[2] + other.cut.tall * 0.9 < low + cut.tall * 0.5 && Math.hypot(other.at[0] - x, other.at[1] - y) < other.cut.deep), `${what}: no finished stone lies on an unfinished one`).toBe(false);
      expect(low, `${what}: none is in the ground`).toBeGreaterThanOrEqual(-1e-9);
      // A passing trail keeps 4.3 from the room of a cairn.
      for (const [a, b] of cut.corners) expect(Math.hypot(x + a, y + b), `${what}: none lies over a passing trail`).toBeLessThan(made.foot + 4.3);
      if (low < 0.2 * cut.tall) continue;
      const under = made.stones.filter((other) => other.at[2] < z && Math.hypot(other.at[0] - x, other.at[1] - y) < (other.cut.wide + cut.wide) * 0.9);
      const gap = low - Math.max(...under.map((other) => other.at[2] + other.cut.tall));
      all += 1;
      if (gap > 0.1 * cut.tall) tight += 1;
      expect(gap, `${what}: it floats`).toBeLessThan(cut.tall * 0.5);
    }
  }
  // Needs make no pillar of a large cairn, and a plain sequence of stories becomes a slim one that is not out of scale.
  const highest = (count: number, needs: (i: number) => number[]) => Math.max(...Array.from({ length: 12 }, (_, by) => Math.max(...stackSized(sized(`high ${by}`, count, () => null, needs), "one").stones.map((laid) => laid.at[2] + laid.cut.tall)))) / roomFor(count).height;
  expect(highest(123, (i) => (i > 9 ? [i - 10] : []))).toBeLessThan(0.8);
  // A tangle as in a real project: two of three stories need one or two of the twelve before them.
  const tangle = (i: number) => (i % 3 ? [i - 1 - ((i * 7) % 12), i - 1 - ((i * 5) % 12)].filter((needed) => needed >= 0) : []);
  expect(highest(123, tangle)).toBeLessThan(0.8);
  expect(highest(20, (i) => (i ? [i - 1] : []))).toBeLessThan(1.8);
  expect(tight / all, "hardly any stone has even a small gap under it").toBeLessThan(0.02);
});

test("a_size_changes_only_the_stone_of_its_story", () => {
  for (const id of IDS.slice(0, 20)) {
    const cuts = (size: number | null, isDone = false) => new Map(stackSized({ ...sized(id, 17, (i) => (i === 12 ? size : MIX[i % 6]!)), ...(isDone ? { stones: sized(id, 17, (i) => MIX[i % 6]!).stones.map((stone) => ({ ...stone, done: true })) } : {}) }, "one").stones.map(({ stone, cut }) => [stone.index, [cut.sort, cut.wide, cut.deep, cut.tall, ...cut.corners.map(([, , z]) => z.toFixed(6))]]));
    const small = cuts(1), big = cuts(4);
    for (const [index, cut] of small) {
      if (index === 12) { expect(big.get(index)![0], "the sort stays").toBe(cut[0]); expect(big.get(index)![1]).toBeGreaterThan(cut[1] as number); }
      else expect(big.get(index)).toEqual(cut);
    }
    const before = cuts(1);
    for (const [index, cut] of cuts(1, true)) expect(cut, "nor does a status change a stone").toEqual(before.get(index));
  }
});
