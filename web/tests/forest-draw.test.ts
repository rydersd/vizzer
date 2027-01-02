/** Fitting and painting the forest. Stories: product-spec/stories/forest-map.md, forest-filters.md */
import { expect, test } from "vitest";

import { fitCamera, project, START, type Angle, type Camera, type Size } from "../src/views/constellation/forest/camera";
import { drawLeaves, LeafRecording } from "../src/views/constellation/forest/wind";
import { drawForest, drawLinks, joined, TINT, type Disc } from "../src/views/constellation/forest/draw";
import type { LeafState } from "../src/views/constellation/forest/model";
import { finish } from "../src/views/constellation/forest/numbers";
import { plant, type Planted } from "../src/views/constellation/forest/plant";
import { css, fade, forestTheme } from "../src/views/constellation/forest/theme";
import { sampleForest } from "./forest-sample";

// The drawing makes its paths from text; here a path only remembers it.
class TextPath {
  constructor(readonly text = "") {}
  moveTo() {}
  lineTo() {}
  quadraticCurveTo() {}
  closePath() {}
  arc() {}
  addPath() {}
}
Object.assign(globalThis, { Path2D: TextPath });

const COLORS: Record<string, string> = { "--bg": "#f7f4ec", "--ink": "#1b1b1b", "--owner-override": "#b3260f", "--active": "#1f6fa8", "--ready": "#3f7d3a", "--shipped": "#a8741a" };
const PLAIN: Record<string, string> = { "--bg": "#f7f4ec", "--ink": "#1b1b1b", "--owner-override": "#b3260f" };
const themeOf = (colors: Record<string, string>) => forestTheme((name) => colors[name] ?? "");
const SIZE: Size = { width: 1200, height: 700 };

function painted(sizes: number[], state?: LeafState, size = SIZE, colors = COLORS, roughness = 0.5) {
  const forest = sampleForest(sizes);
  if (state) for (const grove of forest.groves) for (const tree of grove.trees) for (const leaf of tree.leaves) leaf.state = state;
  return paintedFrom(finish(plant(forest, { land: "a", trees: "a" }, roughness)), START, size, colors);
}

function recordingContext() {
  const calls: unknown[][] = [];
  const now: Record<string, unknown> = {};
  const context = new Proxy({}, {
    get: (_, name: string) => (name in now ? now[name] : (...args: unknown[]) => { calls.push([name, ...args, name.startsWith("fill") || name === "stroke" ? now.globalAlpha : null]); }),
    set: (_, name: string, value) => { now[name] = value; calls.push(["=", name, value]); return true; },
  }) as CanvasRenderingContext2D;
  return { context, calls };
}

function paintedFrom(planted: Planted, angle: Angle, size = SIZE, colors = COLORS, excluded?: ReadonlySet<number>, camera: Camera = fitCamera(planted, size, angle), quick = false, record?: LeafRecording) {
  const { context, calls } = recordingContext();
  const discs = drawForest(context, planted, camera, size, 2, { theme: themeOf(colors), labelFont: "sans-serif", excluded, quick, record });
  return { planted, calls, discs };
}

test("the_whole_land_fits_the_window", () => {
  const { planted } = painted([30, 12, 5]);
  for (const size of [SIZE, { width: 420, height: 700 }, { width: 700, height: 300 }]) {
    const { x, y } = project(fitCamera(planted, size), size), { width, depth } = planted.land;
    const inside = (px: number, py: number) => {
      expect(px).toBeGreaterThanOrEqual(27.9); expect(px).toBeLessThanOrEqual(size.width - 27.9);
      expect(py).toBeGreaterThanOrEqual(21.9); expect(py).toBeLessThanOrEqual(size.height - 21.9);
    };
    for (const u of [-width / 2, width / 2]) for (const v of [-depth / 2, depth / 2]) inside(x(u, v), y(u, v, 0));
    for (const tree of planted.trees) inside(x(tree.x, tree.y), y(tree.x, tree.y, tree.z + tree.grown.height));
  }
});

test("every_grove_has_one_numbered_disc_inside_the_window", () => {
  const { calls, discs } = painted([30, 12, 5, 20, 8, 3, 14]);
  expect(calls.filter(([name]) => name === "fillText").map(([, text]) => text).sort()).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
  discs.forEach((a, i) => {
    expect(a.x).toBeGreaterThan(a.radius); expect(a.x).toBeLessThan(SIZE.width - a.radius);
    expect(a.y).toBeGreaterThan(a.radius); expect(a.y).toBeLessThan(SIZE.height - a.radius);
    for (const b of discs.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius);
  });
});

test("finished_open_and_waiting_leaves_are_drawn_differently", () => {
  // In a theme without usable colours too, so colour is never the only sign.
  const count = (state: LeafState, colors: Record<string, string>, strength: number) => {
    const { calls } = painted([9], state, SIZE, colors);
    return {
      paths: calls.filter(([name, path]) => name === "fill" && path instanceof TextPath).length,
      tinted: calls.filter(([name, path, alpha]) => name === "fill" && path instanceof TextPath && (alpha as number) > strength * 0.6 && (alpha as number) <= strength).length,
      dotted: calls.filter(([name, dash]) => name === "setLineDash" && (dash as number[]).length > 0).length,
    };
  };
  for (const [colors, strength] of [[COLORS, TINT.color], [PLAIN, TINT.ink]] as const) {
    expect(count("done", colors, strength)).toEqual({ paths: 18, tinted: 9, dotted: 0 });
    expect(count("open", colors, strength)).toEqual({ paths: 9, tinted: 0, dotted: 0 });
    const waiting = count("waiting", colors, strength);
    expect([waiting.paths, waiting.tinted]).toEqual([9, 0]);
    expect(waiting.dotted).toBeGreaterThan(0);
  }
});

test("leaves_and_banks_take_their_colors_and_nothing_takes_the_attention_color", () => {
  const { calls } = painted([30, 12, 5], "done"), theme = themeOf(COLORS);
  const used = new Set(calls.filter(([name, what]) => name === "=" && (what === "fillStyle" || what === "strokeStyle")).map(([, , color]) => color));
  for (const shade of theme.leaves.oak) expect(used).toContain(css(shade));
  const banks = Array.from({ length: 101 }, (_, i) => css(fade(theme, "water", i / 100)));
  expect(banks.some((color) => used.has(color))).toBe(true);
  expect(used).not.toContain(css(theme.attention));
});

test("a_willow_strand_fades_unless_it_carries_a_leaf_that_stays", () => {
  // The fourth grove has willows.
  const planted = finish(plant(sampleForest([1, 1, 1, 25]), { land: "a", trees: "a" }, 0.5)), fitted = fitCamera(planted, SIZE, START);
  const willow = planted.trees.find(({ grown }) => grown.kind === "willow")!, strands = willow.grown.limbs.filter((limb) => limb.carries);
  expect(strands.length).toBeGreaterThan(6);
  expect(strands.flatMap((limb) => limb.carries!).sort((a, b) => a - b), "each story hangs on one, or on another story there").toEqual(Array.from({ length: 25 }, (_, index) => index));
  const strengths = (excluded?: ReadonlySet<number>, camera = fitted) => {
    const { calls } = paintedFrom(planted, START, SIZE, COLORS, excluded, camera), view = project(camera, SIZE);
    return strands.map(({ path: [[x, y, z]] }) => {
      const [px, py] = [view.x(willow.x + x, willow.y + y), view.y(willow.x + x, willow.y + y, willow.z + z)];
      const start = calls.findIndex(([name, a, b]) => name === "moveTo" && a === px && b === py);
      return calls.slice(start).find(([name]) => name === "stroke")![1];
    });
  };
  const full = strengths()[0] as number;
  expect(new Set(strengths())).toEqual(new Set([full]));
  const shown = strengths(new Set(Array.from({ length: 25 }, (_, index) => index).filter((index) => index !== 11)));
  strands.forEach(({ carries }, i) => { if (carries!.includes(11)) expect(shown[i]).toBe(full); else expect(shown[i]).toBeLessThan(full * 0.3); });
  expect(new Set(strengths(new Set([99]))), "a filter that leaves this tree alone").toEqual(new Set([full]));
  // Close by, a strand is thick enough to have two sides. Nothing of it is drawn in full then either.
  const near = { ...fitted, scale: 8, x: willow.x, y: willow.y, z: willow.z + willow.grown.height / 2, shiftX: 0, shiftY: 0 };
  const all = new Set(Array.from({ length: 25 }, (_, index) => index)), strokes = (excluded?: ReadonlySet<number>) => paintedFrom(planted, START, SIZE, COLORS, excluded, near).calls.filter(([name, strength]) => name === "stroke" && (strength as number) < full * 0.3).length;
  expect(strokes()).toBe(0);
  expect(strokes(all)).toBeGreaterThanOrEqual(strands.length * 2);
});

test("roughness_changes_the_lines_and_moves_nothing", () => {
  const [clean, rough] = [0, 1].map((roughness) => painted([30, 12, 5], undefined, SIZE, COLORS, roughness).planted);
  const places = ({ land, groves, trees }: typeof clean & object) => ({
    heights: land.heights, rivers: land.rivers, groves,
    trees: trees.map(({ grown, ...at }) => ({ ...at, trunk: grown.trunk, limbs: grown.limbs, leaves: grown.leaves.map(({ art, ...leaf }) => leaf) })),
  });
  expect(places(rough!)).toEqual(places(clean!));
  expect(rough!.trees[0]!.grown.leaves[0]!.art).not.toEqual(clean!.trees[0]!.grown.leaves[0]!.art);
  expect(rough!.land.byRow).not.toEqual(clean!.land.byRow);
});

test("hills_and_trunks_hide_what_is_behind_them", () => {
  // Whatever is nearer has to be painted later, because its paper covers what is behind it.
  const { planted } = painted([30, 12, 5, 20]), { land, trees } = planted, line = land.columns + 1;
  for (const tilt of [0.16, 0.56, 1.1]) for (let eighth = 0; eighth < 8; eighth += 1) {
    const angle = { turn: 0.1 + (eighth * Math.PI) / 4, tilt }, { calls } = paintedFrom(planted, angle), view = project(fitCamera(planted, SIZE, angle), SIZE);
    const key = (x: number, y: number) => `${x.toFixed(4)} ${y.toFixed(4)}`, ground = new Map<string, number>(), foot = new Map<string, number>();
    land.heights.forEach((z, k) => {
      const x = ((k % line) / land.columns - 0.5) * land.width, y = (Math.floor(k / line) / land.rows - 0.5) * land.depth;
      ground.set(key(view.x(x, y), view.y(x, y, z)), view.far(x, y));
    });
    trees.forEach(({ x, y, z, grown }, i) => { const [a, b, c] = grown.trunk[0]!.at; foot.set(key(view.x(x + a, y + b), view.y(x + a, y + b, z + c)), i); });
    /** The paper shapes in the order they are painted: pieces of ground, and trunks. */
    const order: ({ tree: number } | { points: [number, number, number][] })[] = [];
    let shape: [number, number][] = [];
    for (const [name, x, y] of calls as [string, number, number][]) {
      if (name === "beginPath") shape = [];
      else if (name === "moveTo" || name === "lineTo") shape.push([x, y]);
      else if (name === "fill" && shape.length) {
        const first = shape[0]!, last = shape.at(-1)!, trunk = foot.get(key((first[0] + last[0]) / 2, (first[1] + last[1]) / 2));
        const points = shape.flatMap(([a, b]): [number, number, number][] => { const far = ground.get(key(a, b)); return far === undefined ? [] : [[a, b, far]]; });
        if (trunk !== undefined) order.push({ tree: trunk });
        else if (points.length === shape.length) order.push({ points });
      }
    }
    expect(order.filter((one) => "tree" in one).length, "every trunk is found").toBe(trees.length);
    expect(order.filter((one) => "points" in one).length).toBe(Math.abs(Math.cos(angle.turn)) >= Math.abs(Math.sin(angle.turn)) ? land.rows : land.columns);
    const reach = Math.max(...trees.map(({ grown }) => grown.half + Math.max(...grown.leaves.map(({ size }) => size)) * 2)) * 1.5 + 12;
    const wrong: string[] = [];
    order.forEach((one, when) => {
      if (!("tree" in one)) return;
      const { x, y } = trees[one.tree]!, across = view.x(x, y), far = view.far(x, y);
      for (const other of order.slice(0, when)) {
        if ("tree" in other) {
          const before = trees[other.tree]!;
          // Two trees in one line of sight.
          if (Math.abs(view.x(before.x, before.y) - across) < 12 && view.far(before.x, before.y) <= far - 12) wrong.push(`tree ${other.tree} before tree ${one.tree}`);
        } else if (other.points.some(([a, , depth]) => Math.abs(a - across) < 3 && depth <= far - reach)) wrong.push(`ground in front of tree ${one.tree} before it`);
      }
    });
    expect(wrong, `turned ${angle.turn.toFixed(2)}, tilted ${tilt}`).toEqual([]);
  }
});

test("drawing_twice_gives_the_same_calls", () => {
  expect(painted([12, 5]).calls).toEqual(painted([12, 5]).calls);
});

test("an_empty_window_draws_nothing_and_does_not_fail", () => {
  expect(painted([5], undefined, { width: 0, height: 0 }).discs).toEqual([]);
});

test("a_quick_drawing_keeps_every_leaf_disc_and_limb_in_place", () => {
  const { planted } = painted([40, 25, 30, 12, 20, 9, 16]), excluded = new Set([1, 2, 3]), near = fitCamera(planted, SIZE, START);
  // As far away as a forest of 1,500 stories is.
  const camera = { ...near, scale: near.scale * 0.35 };
  type Calls = Pick<ReturnType<typeof paintedFrom>, "calls">;
  const both = (from: Camera) => [false, true].map((quick) => paintedFrom(planted, START, SIZE, COLORS, excluded, from, quick)) as [ReturnType<typeof paintedFrom>, ReturnType<typeof paintedFrom>];
  const [full, quick] = both(camera);
  expect(quick.discs).toEqual(full.discs);
  // Small leaves share a path, in which each starts at its own twig. Each is turned and scaled on its own in the full drawing.
  const twigs = ({ calls }: Calls) => calls.filter(([name, scale]) => name === "setTransform" && scale !== 2).map(([, , , , , x, y]) => [x as number / 2, y as number / 2] as const);
  const starts = quick.calls.filter(([name]) => name === "moveTo").map(([, x, y]) => [x as number, y as number] as const);
  expect(twigs(full)).toHaveLength(152);
  expect(twigs(quick)).toEqual([]);
  for (const [x, y] of twigs(full)) expect(Math.min(...starts.map(([a, b]) => Math.hypot(a - x, b - y)))).toBeLessThan(0.5);
  // Large ones are drawn as they are at rest.
  const [nearFull, nearQuick] = both({ ...near, scale: near.scale * 3 }), leaves = ({ calls }: Calls) => calls.filter(([name, path]) => name === "fill" && path instanceof TextPath);
  expect(leaves(nearFull).length).toBeGreaterThan(0);
  expect(leaves(nearQuick)).toEqual(leaves(nearFull));
  // Every limb ends where it did.
  const ends = ({ calls }: Calls) => calls.filter(([name], i) => name === "quadraticCurveTo" && calls[i + 1]?.[0] !== name).map(([, , , x, y]) => [x as number, y as number] as const);
  const found = ends(quick), missing = ends(full).filter(([x, y]) => !found.some(([a, b]) => Math.hypot(a - x, b - y) < 0.01));
  expect(found.length).toBeGreaterThan(200);
  expect(missing.length, "only the hatching on thick limbs is left out").toBeLessThan(ends(full).length * 0.25);
  const marks = ({ calls }: Calls) => calls.filter(([name]) => name === "stroke" || name === "fill").length;
  expect(marks(quick)).toBeLessThan(marks(full) * 0.65);
});

test("pieces_of_ground_lines_join_only_where_they_touch", () => {
  type Piece = Parameters<typeof joined>[0][number];
  const piece = (x1: number, y1: number, x2: number, y2: number, z = 5): Piece => [x1, y1, z, x2, y2, z, 6];
  // In any order and direction: one line of three pieces, a ring, a fork, and a line at another height over the same place.
  const pieces = [piece(1, 0, 2, 0), piece(1, 0, 0, 0), piece(3, 0, 2, 0), piece(10, 0, 11, 0), piece(11, 1, 11, 0), piece(11, 1, 10, 0), piece(20, 0, 21, 0), piece(21, 0, 22, 1), piece(21, 0, 22, -1), piece(3, 0, 4, 0, 9)];
  const lines = joined(pieces), key = (a: readonly number[], b: readonly number[]) => [a.join(), b.join()].sort().join(" ");
  const sides = lines.flatMap((line) => line.slice(1).map((point, i) => key(line[i]!, point)));
  expect(sides.sort(), "every piece once and nothing else").toEqual(pieces.map(([x1, y1, z1, x2, y2, z2]) => key([x1, y1, z1], [x2, y2, z2])).sort());
  expect(lines.map((line) => line.length).sort()).toEqual([2, 2, 3, 4, 4]);
});

test("recorded_leaves_have_their_covers_in_paint_order", () => {
  const { planted } = painted([30, 12, 5, 20]), camera = fitCamera(planted, SIZE);
  const record = new LeafRecording(SIZE);
  const { calls: whole } = paintedFrom(planted, START, SIZE, COLORS, undefined, camera);
  const { calls: split } = paintedFrom(planted, START, SIZE, COLORS, undefined, camera, false, record);
  const leaves = record.operations.flatMap((op) => op.type === "leaves" ? op.leaves : []);
  expect(leaves).toHaveLength(planted.trees.reduce((sum, tree) => sum + tree.grown.leaves.length, 0));
  expect(record.operations[0]?.type).toBe("leaves");
  expect(record.operations.some((op) => op.type === "cover")).toBe(true);
  expect(split.filter(([name, path]) => name === "fill" && path instanceof TextPath && path.text)).toHaveLength(0);
  const { context, calls } = recordingContext();
  drawLeaves(context, record, planted.land, SIZE, 2, 55, 0);
  // At rest, each blade has the same path, transform, colour and strength as in the original painter's order.
  const blades = (drawing: unknown[][]) => {
    let transform: unknown[] = [], color: unknown;
    return drawing.flatMap(([name, ...args]) => {
      if (name === "setTransform") transform = args;
      if (name === "=" && args[0] === "fillStyle") color = args[1];
      if (name === "fill" && args[0] instanceof TextPath && args[0].text) return [[transform, color, ...args]];
      return [];
    });
  };
  expect(blades(whole).length).toBeGreaterThanOrEqual(leaves.length);
  expect(blades(calls)).toEqual(blades(whole));
  const geometry = (drawing: unknown[][]) => drawing.filter(([name, path]) => ["beginPath", "moveTo", "lineTo", "quadraticCurveTo", "closePath", "stroke", "arc", "fillText"].includes(name as string) || (name === "fill" && !(path instanceof TextPath)));
  expect(geometry(split)).toEqual(geometry(whole));
  expect(whole.some(([name, field, value]) => name === "=" && field === "globalCompositeOperation" && value === "destination-out")).toBe(true);

  const near = { ...camera, scale: camera.scale * 5 }, cropped = new LeafRecording(SIZE);
  paintedFrom(planted, START, SIZE, COLORS, undefined, near, false, cropped);
  const zoomed = blades(paintedFrom(planted, START, SIZE, COLORS, undefined, near).calls);
  const visible = new Set(cropped.operations.flatMap((op) => op.type === "leaves" ? op.leaves.map((mark) => mark.line) : []));
  expect(visible.size).toBeLessThan(leaves.length);
  // A mark from the one-piece drawing can be discarded only if its blade is outside the sheet.
  expect(zoomed.length).toBeGreaterThan(visible.size);
  for (const [transform, , path] of zoomed) {
    const mark = leaves.find((leaf) => leaf.line === path || leaf.fill === path)!;
    if (visible.has(mark.line)) continue;
    const [longX, longY, wideX, wideY, x, y] = transform as number[];
    const { stalk, blades: shapes, outline } = mark.drawn.art.sketch;
    const points = [stalk, ...shapes, ...outline].flatMap((line) => line.map(([px, py]) => [(longX! * px + wideX! * py + x!) / 2, (longY! * px + wideY! * py + y!) / 2]));
    expect(points.every(([px]) => px! < 0) || points.every(([px]) => px! > SIZE.width) || points.every(([, py]) => py! < 0) || points.every(([, py]) => py! > SIZE.height)).toBe(true);
  }

  const ordered = new LeafRecording(SIZE), group = record.operations.find((op) => op.type === "leaves")!;
  const mark = group.leaves[0]!;
  const sheet = [[0, 0], [SIZE.width, 0], [SIZE.width, SIZE.height], [0, SIZE.height]] as const;
  ordered.cover(sheet, 1); // There are no leaves behind it yet.
  ordered.leaf(group.tree, { ...mark, transform: [1, 0, 0, 1, -10000, -10000] });
  expect(ordered.operations).toHaveLength(0);
  ordered.leaf(group.tree, mark);
  ordered.cover(sheet, 0.4);
  ordered.cover(sheet, 0.4);
  ordered.cover(sheet, 1);
  ordered.leaf(group.tree, mark);
  expect(ordered.operations.map((op) => op.type === "cover" ? op.alpha : op.type)).toEqual(["leaves", 0.4, 1, "leaves"]);
});

/** A forest in which every story has its own number, as in a project. */
function numberedForest() {
  const forest = sampleForest([30, 12, 5]);
  let next = 0;
  for (const grove of forest.groves) for (const tree of grove.trees) for (const leaf of tree.leaves) leaf.index = next++;
  return forest;
}
/** The rings on the sheet over the land: their colour, and how strong they are. */
function ringsOn(found: number[], { inside = -1, pointed = -1, selected = -1 } = {}, discs: Disc[] = []) {
  const forest = numberedForest(), planted = finish(plant(forest, { land: "a", trees: "a" }, 0.5)), { context, calls } = recordingContext(), theme = themeOf(COLORS);
  drawLinks(context, planted, fitCamera(planted, SIZE, START), SIZE, 2, { theme, labelFont: "sans-serif", inside, found: new Set(found) }, forest, pointed, selected, discs);
  const rings: { color: unknown; strength: unknown }[] = [], circles: { x: number; y: number; radius: number; cut: boolean }[] = [];
  let color: unknown, radius = 0, at = [0, 0];
  for (const [name, ...rest] of calls) {
    if (name === "=" && rest[0] === "strokeStyle") color = rest[1];
    if (name === "beginPath") radius = 0;
    if (name === "arc") [at, radius] = [[rest[0], rest[1]] as number[], rest[2] as number];
    if ((name === "stroke" || name === "fill") && radius >= 8) circles.push({ x: at[0]!, y: at[1]!, radius, cut: name === "fill" });
    if (name === "stroke" && radius >= 8) rings.push({ color, strength: rest[0] });
  }
  return { rings, circles, ink: css(theme.ink), attention: css(theme.attention) };
}
const leavesOf = (grove: number) => numberedForest().groves[grove]!.trees.flatMap((tree) => tree.leaves.map(({ index }) => index));

test("a_match_is_ringed_in_ink_and_the_selected_one_only_in_the_attention_color", () => {
  const [first, second, third] = leavesOf(0) as [number, number, number], { rings, ink, attention } = ringsOn([first, second, third]);
  expect(rings).toEqual([ink, ink, ink].map((color) => ({ color, strength: 1 })));
  const chosen = ringsOn([first, second, third], { selected: second }).rings.map(({ color }) => color);
  expect(chosen.filter((color) => color === ink)).toHaveLength(2);
  expect(chosen.filter((color) => color === attention)).toHaveLength(1);
  expect(ringsOn([first, second, third], { pointed: first }).rings.every(({ strength }) => (strength as number) < 0.5), "they step back with the land").toBe(true);
});

test("in_a_grove_only_its_own_matches_are_ringed", () => {
  const found = [...leavesOf(0).slice(0, 4), ...leavesOf(1).slice(0, 3)];
  expect(ringsOn(found).rings).toHaveLength(7);
  expect(ringsOn(found, { inside: 1 }).rings).toHaveLength(3);
});

test("a_match_behind_the_number_of_a_grove_is_ringed_around_it", () => {
  const [story] = leavesOf(0) as [number], [own] = ringsOn([story]).circles as [{ x: number; y: number; radius: number }];
  const disc = { grove: 0, x: own.x + 1, y: own.y, radius: 11, drawn: true }, [ring, cut] = ringsOn([story], {}, [disc]).circles;
  expect(cut).toMatchObject({ x: disc.x, y: disc.y, cut: true });
  expect(cut!.radius, "with the paper around the number").toBeGreaterThan(disc.radius + 3);
  expect(ring).toMatchObject({ x: disc.x, y: disc.y, cut: false });
  expect(ring!.radius, "outside the cut, so that it can be seen").toBeGreaterThan(cut!.radius);
  // Beside the number it stays at its leaf.
  expect(ringsOn([story], {}, [{ ...disc, x: own.x + 20 }]).circles[0]).toMatchObject({ x: own.x, y: own.y });
});
