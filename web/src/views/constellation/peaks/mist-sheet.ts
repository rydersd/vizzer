import { project, type Camera, type Size } from "../forest/camera";
import { Movement } from "../forest/movement";
import { blend, type Rgb } from "../forest/theme";
import type { Point } from "../forest/numbers";
import { readTheme } from "../land-theme";
import { facing, type Disc, type Drawing } from "./draw";
import { BANKS, banksBehind, bankStrip, gather, PICTURE, shapeCloud, spotOver, THINNING, tiltStrength, whereabouts, type Cloud } from "./mist";
import type { Raised } from "./raise";

/**
 * Mist on a sheet of its own over the land. The land is never painted again for it: once the land rests, the outlines
 * of each layer are cut out once, and every picture after that only moves the clouds and takes the nearer layers away.
 */

/** The land as it rests on its sheet. */
export interface Resting { raised: Raised; camera: Camera; size: Size; inside: number; seed: string; drawing: Drawing; paper: string; ink: string }

const SHAPES = 6;
/** So much of the land behind it a cloud hides at its thickest. */
const THICKEST = 0.84;
/** Mist may take this long in each frame of the screen while it gathers, in milliseconds. */
const PIECE = 3;

/** Runs work a little in each frame, so that whatever a person does comes first. */
function calmly<T>(work: Generator<void, T>, signal: AbortSignal): Promise<T> {
  return new Promise((done, failed) => {
    const go = () => {
      try {
        const until = performance.now() + PIECE;
        do {
          signal.throwIfAborted();
          const step = work.next();
          if (step.done) { done(step.value); return; }
        } while (performance.now() < until);
        requestAnimationFrame(go);
      } catch (error) { failed(error); }
    };
    requestAnimationFrame(go);
  });
}
/** Towards the edge of the map it fades out over this many pixels. */
const EDGE = 48;
/** So far, in pixels, the pen reaches past the outline of a hill and of a stone. Mist stays behind that too. */
const INK = { ground: 0.75, stone: 3 };

/** Mist is a little lighter than the paper, and in a dark theme far darker than the text. */
function mistColors(): { mist: Rgb; ink: Rgb } {
  const { paper, ink } = readTheme(), sum = ([r, g, b]: Rgb) => r + g + b;
  return { ink, mist: sum(paper) < sum(ink) ? blend(paper, ink, 0.16) : blend(paper, [255, 255, 255], 0.8) };
}
/** Every stop of a gradient has the same color, or its clear end would turn grey. */
const see = (color: Rgb, cover: number) => `rgba(${color.map(Math.round).join(",")},${cover})`;

/** Mist is soft, so its sheets have no more pixels than this. There are six besides the one that shows. */
const PIXELS = 1_600_000;
const shareFor = ({ width, height }: Size) => Math.min(1, Math.sqrt(PIXELS / Math.max(1, width * height)));
const pixelsOf = ({ width, height }: Size, share: number) => ({ width: Math.max(1, Math.round(width * share)), height: Math.max(1, Math.round(height * share)) });

/** An empty sheet on which one unit is a pixel of the page. */
function sheetOf(size: Size, share = 1): CanvasRenderingContext2D {
  const context = Object.assign(document.createElement("canvas"), pixelsOf(size, share)).getContext("2d");
  if (!context) throw new Error("No canvas for the mist");
  context.scale(share, share);
  return context;
}

/** The pictures of the clouds, in the colors of the page. */
function* paintShapes({ mist, ink }: { mist: Rgb; ink: Rgb }): Generator<void, HTMLCanvasElement[]> {
  const pictures: HTMLCanvasElement[] = [];
  for (let which = 0; which < SHAPES; which += 1) {
    const context = sheetOf(PICTURE), { puffs, strokes } = shapeCloud(which);
    for (const { x, y, radius, flat, thick } of puffs) {
      context.setTransform(flat, 0, 0, thick, x, y);
      const soft = context.createRadialGradient(0, 0, 0, 0, 0, radius);
      for (const [at, share] of [[0, 0.42], [0.5, 0.2], [1, 0]] as const) soft.addColorStop(at, see(mist, share));
      context.fillStyle = soft;
      context.fillRect(-radius, -radius, 2 * radius, 2 * radius);
      yield;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = "destination-in";
    context.fillStyle = `rgba(0,0,0,${THICKEST})`;
    context.fillRect(0, 0, PICTURE.width, PICTURE.height);
    context.globalCompositeOperation = "source-over";
    for (const { points } of strokes) {
      const last = points.length - 1, thick = (j: number) => 0.65 * Math.sin(j / last * Math.PI);
      context.beginPath();
      points.forEach(([x, y], j) => { if (j) context.lineTo(x, y - thick(j)); else context.moveTo(x, y); });
      for (let j = last; j >= 0; j -= 1) context.lineTo(points[j]![0], points[j]![1] + thick(j));
      const fade = context.createLinearGradient(points[0]![0], 0, points[last]![0], 0);
      for (const [at, share] of [[0, 0], [0.3, 0.36], [0.7, 0.36], [1, 0]] as const) fade.addColorStop(at, see(ink, share));
      context.fillStyle = fade;
      context.fill();
    }
    pictures.push(context.canvas);
    yield;
  }
  return pictures;
}

/** What the land takes away from the mist: each layer hides all banks behind it, and a cairn keeps it thin. */
interface Cuts { layers: HTMLCanvasElement[]; thin: HTMLCanvasElement }

function* cutOut({ size, drawing }: Resting): Generator<void, Cuts> {
  const share = shareFor(size), layers: CanvasRenderingContext2D[] = [];
  for (let i = 0; i < BANKS; i += 1) { layers.push(sheetOf(size, share)); layers[i]!.lineJoin = "round"; yield; }
  const thin = sheetOf(size, share);
  const path = (context: CanvasRenderingContext2D, points: readonly Point[]) => {
    points.forEach(([x, y], i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
    context.closePath();
  };
  // All ground of a layer is one path. Filled strip by strip, mist would show in the seams.
  const grounds = layers.map(() => [] as Point[][]), cairns = new Map<object, { layer: number; stones: Point[][] }>(), sides: Point[][] = [];
  let layer = -1;
  for (const { strip, strips, polygon, cairn, isSide } of drawing.outlines()) {
    while (layer + 1 < BANKS && strip >= bankStrip(layer + 1, strips)) layer += 1;
    if (cairn) {
      const standing = cairns.get(cairn);
      if (standing) standing.stones.push(polygon); else cairns.set(cairn, { layer, stones: [polygon] });
    }
    else if (isSide) sides.push(polygon);
    else if (layer >= 0) grounds[layer]!.push(polygon);
    yield;
  }
  const cut = (context: CanvasRenderingContext2D, polygons: Point[][], ink: number) => {
    context.beginPath();
    for (const polygon of polygons) path(context, polygon);
    context.fill();
    context.lineWidth = 2 * ink;
    context.stroke();
  };
  for (let i = 0; i < BANKS; i += 1) { cut(layers[i]!, grounds[i]!, INK.ground); yield; }
  for (const side of sides) { cut(layers[BANKS - 1]!, [side], INK.ground); yield; }
  for (const { layer, stones } of cairns.values()) {
    // The outlines of stones all run the same way round, so none cuts a hole in another.
    if (layer >= 0) { cut(layers[layer]!, stones, INK.stone); yield; }
    const points = stones.flat();
    const { x, y, wide, tall } = spotOver(points, INK.stone);
    thin.setTransform(wide * share, 0, 0, tall * share, x * share, y * share);
    const spot = thin.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, taken] of THINNING) spot.addColorStop(at, `rgba(0,0,0,${taken})`);
    thin.fillStyle = spot;
    thin.fillRect(-1, -1, 2, 2);
    yield;
  }
  // No cloud ends at the edge of the map as if it were cut.
  thin.setTransform(share, 0, 0, share, 0, 0);
  const { width, height } = size, across = Math.min(EDGE, width / 4), down = Math.min(EDGE, height / 4);
  for (const [x, y, toX, toY, w, h] of [[0, 0, across, 0, across, height], [width, 0, width - across, 0, across, height], [0, 0, 0, down, width, down], [0, height, 0, height - down, width, down]] as const) {
    const edge = thin.createLinearGradient(x, y, toX, toY);
    edge.addColorStop(0, "rgba(0,0,0,1)");
    edge.addColorStop(1, "rgba(0,0,0,0)");
    thin.fillStyle = edge;
    thin.fillRect(Math.min(x, toX), Math.min(y, toY), w, h);
  }
  // The numbers lie on top of everything.
  thin.fillStyle = "#000";
  for (const { x, y, radius } of drawing.discs as Disc[]) { thin.beginPath(); thin.arc(x, y, radius + 2, 0, 7); thin.fill(); }
  return { layers: layers.map(({ canvas }) => canvas), thin: thin.canvas };
}

interface Ready extends Resting { key: string; cuts: Cuts; clouds: Cloud[]; shapes: HTMLCanvasElement[] }

const keyOf = ({ camera, size, inside, paper, ink, seed }: Omit<Resting, "raised" | "drawing">) => JSON.stringify([camera, size.width, size.height, inside, paper, ink, seed]);

export class MistSheet {
  private readonly movement = new Movement();
  private seconds = 0;
  private resting: Resting | null = null;
  private ready: Ready | null = null;
  private work: AbortController | null = null;
  private shapes: { key: string; pictures: HTMLCanvasElement[] } | null = null;

  /** `state` says whether mist is wanted and whether it may move now. */
  constructor(private readonly sheet: HTMLCanvasElement, private readonly state: () => { wanted: boolean; away: boolean; still: boolean }) {}

  /** The land is about to change on its sheet. Mist that no longer fits lifts at once. */
  land(next: Omit<Resting, "drawing">): void {
    if (this.ready?.raised === next.raised && this.ready.key === keyOf(next)) return;
    this.lift();
  }

  lift(): void {
    this.work?.abort();
    this.work = this.resting = this.ready = null;
    this.update();
  }

  /** The land rests, so mist may gather. */
  rest(resting: Resting): void {
    if (this.ready) return;
    this.work?.abort();
    this.work = null;
    this.resting = resting;
    this.update();
  }

  /** Brings the sheet in line with what is wanted now. */
  update(): void {
    const { wanted, away, still } = this.state();
    if (this.work && (!wanted || away)) { this.work.abort(); this.work = null; }
    if (wanted && !away && this.resting && !this.ready && !this.work) void this.gather(this.resting);
    const isShown = wanted && !!this.ready;
    this.sheet.toggleAttribute("data-shown", isShown);
    if (isShown && !away && !still) this.movement.start((passed) => { this.seconds += passed; this.paint(); });
    else this.movement.stop();
  }

  private async gather(resting: Resting): Promise<void> {
    const work = this.work = new AbortController();
    try {
      const { raised, paper, ink, size, seed } = resting, colors = `${paper} ${ink}`;
      if (this.shapes?.key !== colors) this.shapes = { key: colors, pictures: await calmly(paintShapes(mistColors()), work.signal) };
      const cuts = await calmly(cutOut(resting), work.signal);
      work.signal.throwIfAborted();
      this.ready = { ...resting, key: keyOf(resting), cuts, shapes: this.shapes.pictures, clouds: gather(seed, raised.land, raised.peaks.length, SHAPES) };
      this.work = null;
      Object.assign(this.sheet, pixelsOf(size, shareFor(size)));
      this.sheet.style.width = `${size.width}px`;
      this.sheet.style.height = `${size.height}px`;
      this.paint();
      this.update();
    } catch (error) {
      if (work.signal.aborted) return;
      // The land is whole without it, and the next time it is wanted it may work.
      this.work = null;
      console.error("Vizzer peaks, mist:", error);
    }
  }

  private paint(): void {
    const context = this.sheet.getContext("2d"), now = this.ready;
    if (!context || !now) return;
    const { raised: { land, peaks }, camera, size, inside, cuts, clouds, shapes } = now, view = project(camera, size), face = facing(camera.turn);
    const tilt = tiltStrength(camera.tilt), banks = tilt ? banksBehind(peaks[inside], land, face) : 0;
    const share = shareFor(size);
    context.setTransform(share, 0, 0, share, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
    context.clearRect(0, 0, size.width, size.height);
    for (let bank = 0; bank < banks; bank += 1) {
      context.globalCompositeOperation = "source-over";
      for (const cloud of clouds) {
        if (cloud.bank !== bank) continue;
        const { x, y, strength } = whereabouts(cloud, this.seconds, land, face), wide = cloud.width * camera.scale, tall = wide * PICTURE.height / PICTURE.width;
        context.globalAlpha = strength * tilt;
        context.drawImage(shapes[cloud.shape]!, view.x(x, y) - wide / 2, view.y(x, y, cloud.z) - tall / 2, wide, tall);
      }
      context.globalCompositeOperation = "destination-out";
      context.globalAlpha = 1;
      context.drawImage(cuts.layers[bank]!, 0, 0, size.width, size.height);
    }
    if (!banks) return;
    for (let layer = banks; layer < BANKS; layer += 1) context.drawImage(cuts.layers[layer]!, 0, 0, size.width, size.height);
    context.drawImage(cuts.thin, 0, 0, size.width, size.height);
  }
}
