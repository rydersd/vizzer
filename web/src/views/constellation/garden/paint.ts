import { clamp, hash, random, TAU } from "../forest/numbers";
import { fit, isLevel, isSame, sunShift, toScreen } from "./camera";
import { dress, SORTS, traceStone, type Dressed } from "./dress";
import { inkLine } from "./ink";
import { rimAt } from "./layout";
import { rake, type Raked } from "./rake";
import { glow, GLOW, scatterGrains, weather, WORN, type Grains } from "./sand";
import type { Camera, Layout, Look, PlacedStone, Point, Seeds, Size } from "./types";

/**
 * Paints the garden. It is kept as layers: bed, dark sides of the furrows, pale sides, grain and stones. Turning lays them
 * down again at the new angle, each side of a furrow shifted for the lamp, and lights every stone. When the garden is at
 * rest the present view is painted once more, sharp, in short pieces.
 */

export interface View { size: Size; ratio: number; look: Look }

export interface Painter {
  /** Paints the layers for a window and a look. Until it is done, drawing shows the last layers, or the bare bed. */
  prepare(view: View): Generator<void, void>;
  /** The quick picture, for every frame. The rake has come as far as `raked`, from 0 to 1. */
  draw(context: CanvasRenderingContext2D, camera: Camera, view: View, raked?: number): void;
  /** Paints this view at full detail. The next draw of the same view uses it. */
  sharpen(camera: Camera, view: View): Generator<void, void>;
  isSharp(camera: Camera, view: View): boolean;
  /** One stone, complete, for the layer on top. */
  stone(context: CanvasRenderingContext2D, camera: Camera, view: View, index: number, color?: string): void;
  dispose(): void;
}

type Context = CanvasRenderingContext2D;
type Layer = "bed" | "dark" | "pale" | "grain" | "stones";
interface Side { x: number; y: number; color: string; width: number }

/** What the furrows look like at this distance from each other; narrower ones are drawn finer. */
const USUAL_GAP = 7.6;
const DARK: Side = { x: 0.9, y: 1.7, color: "rgba(96,74,44,.40)", width: 2.9 };
const PALE: Side = { x: -0.7, y: -1.4, color: "rgba(255,249,234,.72)", width: 2.1 };
export const INK = "#17171a", PAPER = "#d9d6cd";
export const BED: Record<Look, string> = { sand: "#d3c8b3", ink: PAPER };
const FLOOR = "#ddd3c0", KERB = 9;
const SHADOW = "rgba(58,42,22,.42)", LIT_RIM = "rgba(255,250,236,.8)", FAINT_RIM = "rgba(255,250,236,.4)";
/** Stones are sharpened this many at a time, and furrows are drawn in this many parts. */
const STONES = 12, PARTS = 12;

function newSheet(view: View): Context {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(view.size.width * view.ratio));
  canvas.height = Math.max(1, Math.round(view.size.height * view.ratio));
  return canvas.getContext("2d")!;
}

function wipe(context: Context): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
}

/** Lets the context draw in the bed's units, shifted on the screen by a few of them. */
function look(context: Context, camera: Camera, { size, ratio }: View, shiftX = 0, shiftY = 0): void {
  const cos = Math.cos(camera.turn) * camera.zoom * ratio, sin = Math.sin(camera.turn) * camera.zoom * ratio;
  context.setTransform(cos, sin, -sin, cos,
    ratio * (size.width / 2 + shiftX * camera.zoom) - cos * camera.x + sin * camera.y,
    ratio * (size.height / 2 + shiftY * camera.zoom) - sin * camera.x - cos * camera.y);
}

let sharedGrains: Grains | null = null, sharedWear: HTMLCanvasElement | null = null, sharedGlow: HTMLCanvasElement[] | null = null;
const glows = () => (sharedGlow ??= glow());

/** Every line of the garden as a path, for both looks. */
interface Lines { plain: Path2D[]; rings: Path2D; dotted: Path2D; inked: Path2D; inkedRings: Path2D; joints: Path2D; floors: Path2D[]; moss: (Path2D | null)[] }

function trace(points: Point[], path: Path2D): void {
  points.forEach(([x, y], i) => { if (i) path.lineTo(x, y); else path.moveTo(x, y); });
}

function* drawLines(layout: Layout, raked: Raked): Generator<void, Lines> {
  const fine = Math.sqrt(layout.gap / USUAL_GAP), next = random(7);
  const lines: Lines = { plain: Array.from({ length: PARTS }, () => new Path2D()), rings: new Path2D(), dotted: new Path2D(), inked: new Path2D(), inkedRings: new Path2D(), joints: new Path2D(), floors: [], moss: [] };
  for (const [i, points] of raked.furrows.entries()) {
    trace(points, lines.plain[i % PARTS]!);
    inkLine(lines.inked, points, 1.15 * fine, 0.95 * fine, next, { breaks: 0.006, step: 11, drift: 0.3 });
    if (i % 8 === 7) yield;
  }
  for (const points of raked.rings) {
    trace(points, lines.rings);
    inkLine(lines.inkedRings, points, 1.75 * fine, 1.45 * fine, next, { breaks: 0.004, step: 7, drift: 0.25 });
    yield;
  }
  for (const points of raked.dotted) trace(points, lines.dotted);
  // The kerb is a line of dressed stone.
  const { width, height } = layout, sides: [number, (at: number) => [Point, Point]][] = [
    [width, (at) => [[at, -KERB], [at, 0]]], [width, (at) => [[at, height], [at, height + KERB]]],
    [height, (at) => [[-KERB, at], [0, at]]], [height, (at) => [[width, at], [width + KERB, at]]],
  ];
  for (const [length, joint] of sides) for (let at = 30 + next() * 30; at < length - 14; at += 48 + next() * 56) trace(joint(at), lines.joints);
  for (const island of layout.islands) {
    const floor = new Path2D(), { x, y } = island;
    trace(Array.from({ length: 145 }, (_, i): Point => {
      const angle = (i / 144) * TAU, reach = rimAt(island, angle, 0) + 1;
      return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach];
    }), floor);
    floor.closePath();
    lines.floors.push(floor);
    if (island.finished < 1) { lines.moss.push(null); continue; }
    const moss = new Path2D(), own = random(hash(`${island.island.id} moss`));
    for (let i = (island.radius * island.radius) / 26; i > 0; i -= 1) {
      const angle = own() * TAU, reach = Math.sqrt(own()) * (rimAt(island, angle, 0) - 3), size = 1.3 + own() * 1.5;
      const px = x + Math.cos(angle) * reach, py = y + Math.sin(angle) * reach;
      trace([[px - size, py - size * 0.5], [px, py + size * 0.4], [px + size * 0.9, py - size * 0.7]], moss);
    }
    lines.moss.push(moss);
    yield;
  }
  return lines;
}

/** Shadows are laid in groups of stones of about one size, so that each group is one shape to fill. */
interface Shadows { reach: number; set: Path2D; open: Path2D; waiting: Path2D }
function groupShadows(stones: Iterable<Dressed>): Shadows[] {
  const groups = new Map<number, Shadows>();
  for (const { placed, shade, edge } of stones) {
    const step = Math.round(Math.log2(placed.r) * 5), group = groups.get(step) ?? { reach: 2 ** (step / 5), set: new Path2D(), open: new Path2D(), waiting: new Path2D() };
    if (placed.story.state === "done") group.set.addPath(shade);
    else group[placed.story.state].addPath(edge);
    groups.set(step, group);
  }
  return [...groups.values()];
}

export function* makePainter(layout: Layout, seeds: Seeds): Generator<void, Painter> {
  const { gap, width, height } = layout, fine = gap / USUAL_GAP;
  const lines = yield* drawLines(layout, yield* rake(layout, seeds)), stones = yield* dress(layout), shadows = groupShadows(stones.values());
  let layers: { view: View; home: Camera; sheets: Record<Layer, Context> } | null = null;
  let sharp: { view: View; camera: Camera; sheet: Context } | null = null, top: Context | null = null;

  const bedding = (context: Context, { look: finish }: View) => {
    const sand = finish === "sand";
    context.fillStyle = sand ? "#8b8478" : PAPER;
    context.fillRect(-KERB, -KERB, width + 2 * KERB, height + 2 * KERB);
    context.fillStyle = BED[finish];
    context.fillRect(0, 0, width, height);
    context.strokeStyle = sand ? "#5b554b" : INK;
    context.lineWidth = sand ? 1 : 1.5;
    context.strokeRect(-KERB, -KERB, width + 2 * KERB, height + 2 * KERB);
    context.lineWidth = 1;
    context.strokeRect(0, 0, width, height);
    context.lineWidth = 0.8;
    context.stroke(lines.joints);
    if (!sand) return;
    context.fillStyle = FLOOR;
    lines.floors.forEach((floor, i) => { if (!lines.moss[i]) context.fill(floor); });
  };
  const furrow = (context: Context, path: Path2D, camera: Camera, side: Side, shifted: boolean) => {
    context.save();
    if (shifted) context.translate(...sunShift(camera, side.x * fine, side.y * fine));
    context.strokeStyle = side.color;
    context.lineWidth = side.width * fine * (path === lines.rings ? 1.12 : 1);
    context.stroke(path);
    context.restore();
  };
  const furrows = [...lines.plain, lines.rings];
  const inkRows = (context: Context) => {
    context.fillStyle = "#6b6963";
    context.fill(lines.inked);
    context.fillStyle = "#2b2a2b";
    context.fill(lines.inkedRings);
  };
  const strew = (context: Context, camera: Camera, grains: Grains, which: keyof Grains) => {
    const scale = 0.5 * fine ** 1.3, pattern = context.createPattern(grains[which], "repeat")!;
    const [x, y] = which === "shadows" ? sunShift(camera, 0.7 * scale, 1.1 * scale) : [0, 0];
    pattern.setTransform(new DOMMatrix().translate(x, y).scale(scale));
    context.save();
    context.globalAlpha = 0.8;
    context.fillStyle = pattern;
    context.fillRect(0, 0, width, height);
    context.restore();
  };
  const grow = (context: Context, sand: boolean) => {
    lines.moss.forEach((moss, i) => {
      if (!moss) return;
      context.fillStyle = sand ? "#8d9566" : "#c6c3b5";
      context.fill(lines.floors[i]!);
      context.lineWidth = 0.85;
      context.lineCap = "round";
      context.strokeStyle = sand ? "rgba(62,74,34,.55)" : "#7d7a70";
      context.stroke(moss);
    });
  };
  /** The part of each ring that is not finished. Always above the grain, so that it can be read. */
  const dots = (context: Context, sand: boolean) => {
    context.lineCap = "round";
    context.setLineDash([0.1, sand ? 5.4 * fine : 5]);
    context.strokeStyle = sand ? "rgba(82,60,32,.8)" : "#4b4a47";
    context.lineWidth = sand ? 2.1 * fine : 1.35;
    context.stroke(lines.dotted);
    context.setLineDash([]);
  };
  /** Shadows of the pebbles, and the lit far rim of each empty place. */
  const cast = (context: Context, camera: Camera, view: View) => {
    const sand = view.look === "sand", far = sand ? 0.2 : 0.13;
    context.lineJoin = "round";
    for (const { reach, set, open, waiting } of shadows) {
      if (sand) {
        look(context, camera, view, reach * 0.05, reach * 0.07);
        context.lineWidth = reach * 0.16;
        context.strokeStyle = LIT_RIM;
        context.stroke(open);
        context.strokeStyle = FAINT_RIM;
        context.stroke(waiting);
      }
      look(context, camera, view, reach * far, reach * far * 1.15);
      context.fillStyle = sand ? SHADOW : INK;
      context.fill(set);
    }
    look(context, camera, view);
  };

  /** Ripples in the sand that lies over a stone, each smaller than the one before. */
  const ripple = (context: Context, camera: Camera, { placed: { r }, drift }: Dressed, at: number[], coats: Side[]) => {
    const { lip, towards } = drift!, middle = lip[Math.floor(lip.length / 2)]!;
    for (const { x, y, color, width: wide } of coats) {
      const [shiftX, shiftY] = sunShift(camera, x * r, y * r);
      context.strokeStyle = color;
      context.lineWidth = Math.max(r * wide, 0.7 / camera.zoom);
      for (const k of at) {
        const size = 1 - k * 0.55;
        context.beginPath();
        for (const [px, py] of lip) context.lineTo(middle[0] + (px - middle[0]) * size + towards[0] * r * k + shiftX, middle[1] + (py - middle[1]) * size + towards[1] * r * k + shiftY);
        context.stroke();
      }
    }
  };
  const drift = (context: Context, camera: Camera, dressed: Dressed, sand: boolean) => {
    const { r, seed } = dressed.placed, lying = dressed.drift;
    if (!lying || r * camera.zoom < 4) return;
    context.lineCap = context.lineJoin = "round";
    if (!sand) { ripple(context, camera, dressed, [0.16, 0.36], [{ x: 0, y: 0, color: "#6b6963", width: 0.055 }]); return; }
    ripple(context, camera, dressed, [0, 0.2, 0.42], [{ x: 0.045, y: 0.085, color: "rgba(96,74,44,.5)", width: 0.13 }, { x: 0, y: 0, color: "rgba(255,249,234,.95)", width: 0.085 }]);
    if (r * camera.zoom < 9) return;
    const next = random(seed ^ 0x77), { lip, towards } = lying, colors = ["#efe6d3", "#d8c8a8", "#c4ae88", "#f6efe0"];
    for (let i = 0; i < 46; i += 1) {
      const [ax, ay] = lip[Math.floor(next() * lip.length)]!, [bx, by] = lip[Math.floor(next() * lip.length)]!, share = next() * 0.125;
      const back = (next() * next() * 0.55 - 0.12) * r, size = r * (0.018 + next() * 0.03);
      context.fillStyle = colors[i % colors.length]!;
      context.beginPath();
      context.arc(ax + (bx - ax) * share - towards[0] * back, ay + (by - ay) * share - towards[1] * back, size, 0, TAU);
      context.fill();
    }
  };

  const emptyPlace = (context: Context, camera: Camera, { body, edge, placed: { r, story } }: Dressed, sand: boolean, color?: string) => {
    const waits = story.state === "waiting";
    if (sand) {
      context.fillStyle = waits ? "rgba(110,86,52,.13)" : "rgba(110,86,52,.26)";
      context.fill(body);
    }
    const dot = clamp(r * 0.17, 0.75 / camera.zoom, Math.max(1.9, 1.25 / camera.zoom));
    context.lineCap = "round";
    context.lineWidth = waits ? dot * 0.9 : dot;
    context.setLineDash([0.01, waits ? dot * 3.7 : dot * 2.05]);
    context.strokeStyle = color ?? (waits ? "#77746d" : "#232224");
    context.stroke(edge);
    context.setLineDash([]);
  };
  const pebble = (context: Context, camera: Camera, dressed: Dressed, sand: boolean) => {
    const { body, edge, mark, nicks, placed: { x, y, r, kind, seed } } = dressed, sort = SORTS[kind].mark, near = r * camera.zoom > 5.5;
    context.fillStyle = sand ? dressed.sand : dressed.ink;
    context.fill(body);
    if (near && mark) {
      context.save();
      context.clip(body);
      if (sort === "specks") {
        context.fillStyle = sand ? "rgba(40,34,28,.55)" : "#2b2a2b";
        context.fill(mark);
      } else {
        context.lineCap = "round";
        context.strokeStyle = sort === "ring" ? "#ece9e0" : sort === "vein" ? "rgba(236,232,222,.8)" : sand ? "rgba(70,56,42,.42)" : "#55534d";
        context.lineWidth = r * dressed.vein * (sort === "ring" ? 0.15 : sort === "vein" ? 0.055 : 0.075);
        context.stroke(mark);
      }
      context.restore();
    }
    if (near && sand && sharedWear) {
      const pattern = context.createPattern(sharedWear, "repeat")!;
      pattern.setTransform(new DOMMatrix().translate(x, y).rotate(seed % 360).scale(r / dressed.coarse).translate(seed % WORN, seed % 271));
      context.globalAlpha = dressed.wear;
      context.fillStyle = pattern;
      context.fill(body);
      context.globalAlpha = 1;
    } else if (near && !sand && nicks) {
      context.save();
      context.clip(body);
      context.strokeStyle = parseInt(SORTS[kind].ink.slice(1, 3), 16) < 112 ? "#a9a69c" : "#2b2a2b";
      context.lineWidth = Math.max(0.5 / camera.zoom, r * 0.045);
      context.lineCap = "round";
      context.stroke(nicks);
      context.restore();
    }
    if (sand) return;
    context.lineJoin = "round";
    context.strokeStyle = INK;
    context.lineWidth = Math.max(r * 0.11, 0.8 / camera.zoom);
    context.stroke(edge);
  };
  /** Everything about a stone that turns with the garden. */
  const body = (context: Context, camera: Camera, dressed: Dressed, sand: boolean, color?: string) => {
    if (dressed.placed.story.state === "done") pebble(context, camera, dressed, sand);
    else emptyPlace(context, camera, dressed, sand, color);
    drift(context, camera, dressed, sand);
  };
  /** Light from the lamp, which does not turn. */
  const light = (context: Context, camera: Camera, { size, ratio }: View, { placed: { x, y, r }, lean, shine }: Dressed) => {
    const [px, py] = toScreen(camera, size, x, y), reach = (r * camera.zoom * GLOW.side) / 2 / GLOW.reach;
    if (px < -reach || py < -reach || px > size.width + reach || py > size.height + reach) return;
    const cos = Math.cos(lean) * ratio, sin = Math.sin(lean) * ratio;
    context.setTransform(cos, sin, -sin, cos, px * ratio, py * ratio);
    context.drawImage(glows()[Math.min(GLOW.strengths - 1, Math.floor(shine * GLOW.strengths))]!, -reach, -reach, reach * 2, reach * 2);
  };

  const inSight = (camera: Camera, { size }: View): Dressed[] => {
    const reach = Math.hypot(size.width, size.height) / 2 / camera.zoom + 40;
    const isNear = (x: number, y: number, r: number) => Math.hypot(x - camera.x, y - camera.y) < reach + r;
    return layout.islands.flatMap((island) => (isNear(island.x, island.y, island.radius) ? island.stones : []))
      .filter(({ x, y, r }) => isNear(x, y, r)).map((placed: PlacedStone) => stones.get(placed.story.index)!);
  };

  /** Lays a picture that was painted for one camera under another one. */
  const lay = (context: Context, picture: Context, from: Camera, fromView: View, camera: Camera, { size, ratio }: View, shiftX = 0, shiftY = 0) => {
    const [x, y] = toScreen(camera, size, from.x, from.y), scale = (camera.zoom / from.zoom) * ratio, turn = camera.turn - from.turn;
    const cos = Math.cos(turn) * scale, sin = Math.sin(turn) * scale;
    context.setTransform(cos, sin, -sin, cos, (x + shiftX * camera.zoom) * ratio, (y + shiftY * camera.zoom) * ratio);
    context.drawImage(picture.canvas, -fromView.size.width / 2, -fromView.size.height / 2, fromView.size.width, fromView.size.height);
  };

  /** The layers at another angle, place or size. */
  const assemble = (context: Context, camera: Camera, view: View, raked: number) => {
    const { home, sheets, view: made } = layers!, sand = made.look === "sand", shown = { ...view, look: made.look };
    const put = (layer: Layer, side?: Side) => lay(context, sheets[layer], home, made, camera, view, (side?.x ?? 0) * fine, (side?.y ?? 0) * fine);
    put("bed");
    context.save();
    if (raked < 1) {
      // The rake goes to and fro, one band after another.
      const band = 64, bands = Math.ceil(height / band), done = raked * (bands + 1.5), area = new Path2D();
      for (let i = 0; i < bands; i += 1) {
        const share = clamp((done - i) / 2.5, 0, 1), eased = share * share * (3 - 2 * share);
        if (eased) area.rect(i % 2 ? width * (1 - eased) : 0, i * band, width * eased, band + 0.4);
      }
      look(context, camera, view);
      context.clip(area);
    }
    put("dark", sand ? DARK : undefined);
    if (sand) put("pale", PALE);
    context.restore();
    put("grain");
    cast(context, camera, shown);

    top = top && top.canvas.width === context.canvas.width && top.canvas.height === context.canvas.height ? top : newSheet(view);
    wipe(top);
    const near = inSight(camera, view);
    // Close up few stones are in sight, so they are drawn afresh and stay sharp while the garden turns.
    if (camera.zoom > home.zoom * 1.5) {
      look(top, camera, view);
      dots(top, sand);
      for (const dressed of near) body(top, camera, dressed, sand);
    } else lay(top, sheets.stones, home, made, camera, view);
    if (sand) {
      top.globalCompositeOperation = "source-atop";
      for (const dressed of near) if (dressed.placed.story.state === "done") light(top, camera, view, dressed);
      top.globalCompositeOperation = "source-over";
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(top.canvas, 0, 0);
  };

  const needed = function* (view: View): Generator<void, Grains | null> {
    if (view.look !== "sand") return null;
    sharedGrains ??= yield* scatterGrains();
    sharedWear ??= yield* weather();
    return sharedGrains;
  };

  return {
    *prepare(view) {
      const home = fit(layout, view.size), sand = view.look === "sand", grains = yield* needed(view);
      const sheets = Object.fromEntries((["bed", "dark", "pale", "grain", "stones"] as const).map((layer) => {
        const context = newSheet(view);
        look(context, home, view);
        context.lineJoin = context.lineCap = "round";
        return [layer, context];
      })) as Record<Layer, Context>;
      bedding(sheets.bed, view);
      yield;
      if (grains) {
        for (const path of furrows) {
          furrow(sheets.dark, path, home, DARK, false);
          furrow(sheets.pale, path, home, PALE, false);
          yield;
        }
        for (const which of ["fine", "shadows", "coarse"] as const) { strew(sheets.grain, home, grains, which); yield; }
      } else inkRows(sheets.dark);
      grow(sheets.grain, sand);
      dots(sheets.stones, sand);
      yield;
      let count = 0;
      for (const dressed of stones.values()) {
        body(sheets.stones, home, dressed, sand);
        if (++count % STONES === 0) yield;
      }
      layers = { view, home, sheets };
      sharp = null;
    },
    draw(context, camera, view, raked = 1) {
      wipe(context);
      if (!layers) {
        look(context, camera, view);
        bedding(context, view);
        return;
      }
      const ready = raked === 1 && sharp?.view === view && isLevel(sharp.camera, camera, view.size) ? sharp : null;
      // A view moved without turning shows the last sharp picture over the quick one.
      if (!ready || !isSame(ready.camera, camera, view.size)) assemble(context, camera, view, raked);
      if (ready) lay(context, ready.sheet, ready.camera, ready.view, camera, view);
    },
    *sharpen(camera, view) {
      const context = newSheet(view), sand = view.look === "sand", grains = yield* needed(view);
      look(context, camera, view);
      bedding(context, view);
      yield;
      context.lineJoin = context.lineCap = "round";
      if (grains) {
        for (const path of furrows) {
          furrow(context, path, camera, DARK, true);
          furrow(context, path, camera, PALE, true);
          yield;
        }
        for (const which of ["fine", "shadows", "coarse"] as const) { strew(context, camera, grains, which); yield; }
      } else { inkRows(context); yield; }
      grow(context, sand);
      dots(context, sand);
      yield;
      cast(context, camera, view);
      yield;
      let count = 0;
      for (const dressed of inSight(camera, view)) {
        body(context, camera, dressed, sand);
        if (sand && dressed.placed.story.state === "done") {
          context.save();
          context.clip(dressed.body);
          light(context, camera, view, dressed);
          context.restore();
          look(context, camera, view);
        }
        if (++count % STONES === 0) yield;
      }
      sharp = { view, camera, sheet: context };
    },
    isSharp: (camera, view) => !!sharp && sharp.view === view && isSame(sharp.camera, camera, view.size),
    stone(context, camera, view, index, color) {
      const dressed = stones.get(index);
      if (!dressed) return;
      const { placed: { r, story }, edge, shade } = dressed, sand = view.look === "sand", done = story.state === "done", far = done ? (sand ? 0.2 : 0.13) : 0.05;
      look(context, camera, view, r * far, r * far * (done ? 1.15 : 1.4));
      if (done) {
        context.fillStyle = sand ? SHADOW : INK;
        context.fill(shade);
      } else if (sand) {
        context.lineWidth = r * 0.16;
        context.strokeStyle = story.state === "waiting" ? FAINT_RIM : LIT_RIM;
        context.stroke(edge);
      }
      look(context, camera, view);
      body(context, camera, dressed, sand, color);
      if (done && sand) {
        context.save();
        context.clip(dressed.body);
        light(context, camera, view, dressed);
        context.restore();
        look(context, camera, view);
      }
      if (!done || !color) return;
      context.lineJoin = "round";
      context.strokeStyle = color;
      context.lineWidth = Math.max(r * 0.2, 1.8 / camera.zoom);
      context.stroke(edge);
    },
    dispose() { layers = null; sharp = null; top = null; },
  };
}

/** A stone's outline by itself, for the stepping stones and the key. */
export function stonePath(outline: Point[], x: number, y: number, reach: number, turn: number): Path2D {
  const path = new Path2D();
  traceStone(path, outline, x, y, reach, turn);
  return path;
}
