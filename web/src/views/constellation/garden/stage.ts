import { clamp, lerp, TAU } from "../forest/numbers";
import { inPieces } from "../forest/plant";
import { angleTo, fit, isSame, moveBy, pin, pivot, sunShift, toBed, toScreen, turnAbout, zoomAbout, ZOOMS } from "./camera";
import { rimAt } from "./layout";
import { linksOf, signsOf, walksFrom, type Link, type Step } from "./links";
import { BED, INK, stonePath, type Painter, type View } from "./paint";
import { outside } from "./rake";
import { RIM_STEPS, type Camera, type GardenModel, type Layout, type Look, type PlacedIsland, type PlacedStone, type Point, type Size } from "./types";

/** The garden on its two canvases: the garden itself below, and numbers, links and stepping stones above. React never paints here. */

/** What the pointer or the keyboard is at. */
export type Spot = { story: number } | { island: number } | null;

export interface Asks {
  point(spot: Spot): void;
  /** A story was chosen, or null to close the chosen one. */
  choose(story: number | null): void;
  enter(island: string | null): void;
  /** True while the view is not the whole garden, straight. */
  away(isAway: boolean): void;
}

export interface Garden { model: GardenModel; layout: Layout; painter: Painter }

const RED = "#b3260f", SIGN = "#f1ece1";
/** A press that moves less than this is a click. */
const CLICK = 4, DOUBLE_MS = 450;
const RAKE_MS = 2000, FLY_MS = 480, REST_MS = 110;
const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Stage {
  private garden: Garden | null = null;
  private view: View;
  private camera: Camera = { x: 0, y: 0, zoom: 1, turn: 0 };
  private chosen: PlacedStone | null = null;
  private focus: PlacedIsland | null = null;
  /** The id of the island asked for. It may only be in the garden that is being made. */
  private wanted: string | null = null;
  private spot: Spot = null;
  private frame = 0;
  private flight = 0;
  private rest = 0;
  private sharpenSoon = 0;
  private sharpening: AbortController | null = null;
  private painting: AbortController | null = null;
  private rakedFrom: number | null = null;
  private readonly held = new Map<number, Point>();
  private travelled = 0;
  /** Where and when a click last opened a story. */
  private opened: { at: number; x: number; y: number } | null = null;
  private pinch: { away: number; angle: number; x: number; y: number } | null = null;
  /** The press began far enough from the middle of the turn for the sand to follow the hand. */
  private byHand = false;
  private labels: { x: number; y: number; reach: number; place: number }[] = [];
  private readonly walks = new Map<number, Map<number, { step: Step; path: Path2D }[]>>();
  /** The island whose stepping stones are being worked out. */
  private laying: { place: number; work: AbortController } | null = null;
  private readonly stop = new AbortController();
  private isAway = false;

  constructor(private readonly base: HTMLCanvasElement, private readonly over: HTMLCanvasElement, look: Look, private readonly asks: Asks) {
    this.view = { size: { width: 1, height: 1 }, ratio: 1, look };
    const { signal } = this.stop, on = <K extends keyof HTMLElementEventMap>(name: K, act: (event: HTMLElementEventMap[K]) => void) => over.addEventListener(name, act, { signal, passive: false });
    on("pointerdown", this.press);
    on("pointermove", this.movePointer);
    on("pointerup", this.release);
    on("pointercancel", this.release);
    on("lostpointercapture", this.release);
    on("pointerleave", () => { if (!this.held.size) this.pointAt(null); });
    // The story panel may open right under the pointer, so the second press of a double click is caught for the whole page.
    addEventListener("pointerdown", (event) => {
      const { opened, chosen } = this;
      if (opened && chosen && event.timeStamp - opened.at < DOUBLE_MS && Math.hypot(event.clientX - opened.x, event.clientY - opened.y) < 6) this.enterAt(chosen.island);
      this.opened = null;
    }, { signal, capture: true });
    on("wheel", this.wheel);
    on("keydown", this.key);
  }

  get isShown(): boolean { return this.garden !== null; }

  dispose(): void {
    this.stop.abort();
    this.sharpening?.abort();
    this.painting?.abort();
    this.laying?.work.abort();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.flight);
    clearTimeout(this.rest);
    clearTimeout(this.sharpenSoon);
    this.garden?.painter.dispose();
  }

  /** Shows a new garden once its layers are painted, and rakes it in. */
  async show(garden: Garden, signal: AbortSignal): Promise<void> {
    // A window or finish that changes meanwhile makes the layers out of date before anyone sees them.
    for (let made: View | null = null; made !== this.view;) {
      made = this.view;
      await inPieces(garden.painter.prepare(made), signal);
      signal.throwIfAborted();
    }
    this.painting?.abort();
    this.laying?.work.abort();
    this.laying = null;
    clearTimeout(this.rest);
    const isFirst = !this.garden, old = this.garden, { view } = this;
    this.garden = garden;
    old?.painter.dispose();
    this.walks.clear();
    this.quiet();
    this.spot = null;
    if (isFirst || !this.chosen && !this.focus) this.camera = fit(garden.layout, view.size);
    this.choose(this.chosen?.story.index ?? null);
    this.focus = this.islandOf(garden);
    if (this.focus) this.camera = this.closeTo(this.focus);
    this.rakedFrom = isStill() ? null : performance.now();
    this.draw();
  }

  /** Paints the layers again for another window or look. The last ones are shown until then. */
  private repaint(): void {
    this.painting?.abort();
    if (!this.garden) return;
    const work = this.painting = new AbortController(), { painter } = this.garden;
    this.sharpening?.abort();
    inPieces(painter.prepare(this.view), work.signal).then(() => this.request(), (error: unknown) => {
      if (!work.signal.aborted) console.error("Vizzer garden:", error);
    });
  }

  setLook(look: Look): void {
    if (look === this.view.look) return;
    this.view = { ...this.view, look };
    this.repaint();
  }

  resize(size: Size, ratio: number): void {
    const old = this.view, { garden } = this;
    if (old.size.width === size.width && old.size.height === size.height && old.ratio === ratio) return;
    const wasWhole = garden && isSame(this.camera, fit(garden.layout, old.size), old.size);
    this.view = { ...old, size, ratio };
    for (const canvas of [this.base, this.over]) {
      canvas.width = Math.round(size.width * ratio);
      canvas.height = Math.round(size.height * ratio);
    }
    if (!garden) return;
    if (wasWhole && !this.chosen) this.camera = fit(garden.layout, size);
    else {
      // The story panel opens at the right: what is left of the garden stays exactly where it was.
      this.camera = pin(this.camera, size, toBed(this.camera, old.size, 0, 0), [0, 0]);
      this.bringIntoSight();
    }
    this.draw();
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => this.repaint(), REST_MS);
  }

  /** Moves the chosen pebble out from under the story panel, and only as far as that takes. */
  private bringIntoSight(): void {
    if (!this.chosen) return;
    const { size } = this.view, [x, y] = toScreen(this.camera, size, this.chosen.x, this.chosen.y), edge = Math.min(40, size.width / 4, size.height / 4);
    const to: Point = [clamp(x, edge, size.width - edge), clamp(y, edge, size.height - edge)];
    if (to[0] !== x || to[1] !== y) this.camera = pin(this.camera, size, [this.chosen.x, this.chosen.y], to);
  }

  choose(story: number | null): void {
    this.chosen = story === null ? null : this.garden?.layout.stones.get(story) ?? null;
    this.request();
  }

  point(spot: Spot): void {
    this.spot = spot;
    this.request();
  }

  /** Goes closer to an island, or back to the whole garden. */
  enter(id: string | null, flies = true): void {
    const { garden } = this;
    this.wanted = id;
    if (!garden) return;
    this.focus = this.islandOf(garden);
    const to = this.focus ? this.closeTo(this.focus) : fit(garden.layout, this.view.size);
    if (flies) this.fly(to);
    else { this.camera = to; this.request(); }
  }

  private islandOf({ layout }: Garden): PlacedIsland | null {
    return layout.islands.find(({ island }) => island.id === this.wanted) ?? null;
  }

  private enterAt(place: number): void {
    this.asks.enter(this.garden!.layout.islands[place]!.island.id);
  }

  /** The camera that shows one island at the present angle. */
  private closeTo(island: PlacedIsland): Camera {
    const { size } = this.view, { turn } = this.camera;
    let left = 0, right = 0, top = 0, bottom = 0;
    for (let i = 0; i < RIM_STEPS; i += 1) {
      const angle = (i / RIM_STEPS) * TAU, reach = rimAt(island, angle, island.rims.length - 1), x = Math.cos(angle + turn) * reach, y = Math.sin(angle + turn) * reach;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const [x, y] = sunShift(this.camera, (left + right) / 2, (top + bottom) / 2);
    return { x: island.x + x, y: island.y + y, turn, zoom: clamp(Math.min((size.width - 60) / (right - left + 30), (size.height - 40) / (bottom - top + 30)), 0.1, ZOOMS.most / 2) };
  }

  private fly(to: Camera): void {
    cancelAnimationFrame(this.flight);
    const from = this.camera, start = performance.now(), by = angleTo(from.turn, to.turn);
    const step = (now: number) => {
      const share = isStill() ? 1 : clamp((now - start) / FLY_MS, 0, 1), eased = 1 - (1 - share) ** 3;
      const zoom = Math.exp(lerp(Math.log(from.zoom), Math.log(to.zoom), eased));
      // Moves in step with the zoom, so that the way there looks straight.
      const moved = Math.abs(to.zoom - from.zoom) < 1e-6 ? eased : (1 / zoom - 1 / from.zoom) / (1 / to.zoom - 1 / from.zoom);
      this.camera = share === 1 ? to : { x: lerp(from.x, to.x, moved), y: lerp(from.y, to.y, moved), zoom, turn: from.turn + by * eased };
      if (share < 1) this.flight = requestAnimationFrame(step);
      this.draw();
    };
    step(start);
  }

  private moveTo(camera: Camera): void {
    this.camera = camera;
    this.tellAway();
    this.request();
  }

  /** At once and not with the next frame, so that an Escape right after a turn finds it. */
  private tellAway(): boolean {
    const { garden, camera, view: { size } } = this, isWhole = !garden || isSame(camera, fit(garden.layout, size), size);
    if (this.isAway === isWhole) this.asks.away(this.isAway = !isWhole);
    return isWhole;
  }

  /* Drawing. */

  private request(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.draw());
  }

  /** Ends the raking, the flight and the sharpening: a hand is on the garden. */
  private quiet(): void {
    cancelAnimationFrame(this.flight);
    this.sharpening?.abort();
    this.sharpening = null;
    this.rakedFrom = null;
  }

  private draw(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { garden, view, camera } = this, base = this.base.getContext("2d")!, over = this.over.getContext("2d")!;
    if (!garden) return;
    const { painter } = garden;
    const raked = this.rakedFrom === null ? 1 : clamp((performance.now() - this.rakedFrom) / RAKE_MS, 0, 1);
    painter.draw(base, camera, view, raked);
    if (raked < 1) this.request();
    else this.rakedFrom = null;
    this.drawOver(over, garden);

    const isWhole = this.tellAway();
    this.sharpening?.abort();
    this.sharpening = null;
    clearTimeout(this.sharpenSoon);
    if (raked === 1 && !isWhole && !painter.isSharp(camera, view)) this.sharpenSoon = window.setTimeout(() => this.sharpen(), REST_MS);
  }

  private sharpen(): void {
    const { garden, camera, view } = this, work = this.sharpening = new AbortController();
    if (!garden) return;
    inPieces(garden.painter.sharpen(camera, view), work.signal).then(() => { if (!work.signal.aborted) this.request(); }, (error: unknown) => {
      if (!work.signal.aborted) console.error("Vizzer garden:", error);
    });
  }

  private flat(context: CanvasRenderingContext2D): void {
    context.setTransform(this.view.ratio, 0, 0, this.view.ratio, 0, 0);
  }

  private onBed(context: CanvasRenderingContext2D): void {
    const { camera, view: { size, ratio } } = this, [x, y] = toScreen(camera, size, 0, 0), cos = Math.cos(camera.turn) * camera.zoom * ratio, sin = Math.sin(camera.turn) * camera.zoom * ratio;
    context.setTransform(cos, sin, -sin, cos, x * ratio, y * ratio);
  }

  private drawOver(context: CanvasRenderingContext2D, garden: Garden): void {
    const { layout, painter, model } = garden, { camera, view, spot, chosen } = this, { size } = view;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.over.width, this.over.height);
    const pointed = spot && "island" in spot ? spot.island : null, traced = spot && "story" in spot ? layout.stones.get(spot.story) ?? null : null;
    const shown = pointed ?? (chosen || traced || !this.focus ? null : layout.islands.indexOf(this.focus));
    if (shown !== null) this.drawWalks(context, garden, shown, pointed !== null);
    this.drawNumbers(context, layout, shown, pointed);

    const told = [...new Set([chosen, traced])].filter((stone) => stone !== null), links = told.map((stone) => linksOf(layout, model.neededBy, stone, camera, size));
    for (const { to } of links.flat()) painter.stone(context, camera, view, to.story.index);
    this.flat(context);
    for (const link of links.flat()) this.drawLink(context, link);
    for (const stone of told) painter.stone(context, camera, view, stone.story.index, RED);
    this.flat(context);
    this.drawSigns(context, links.flat(), layout);
    this.base.parentElement!.dataset.dimmed = told.length ? "true" : "";
    this.over.dataset.links = String(links.flat().length);
  }

  private font(weight: number, size: number): string {
    return `${weight} ${size}px ${getComputedStyle(this.over).fontFamily}`;
  }

  private drawNumbers(context: CanvasRenderingContext2D, layout: Layout, shown: number | null, pointed: number | null): void {
    this.flat(context);
    this.labels = [];
    const reach = layout.islands.length > 12 && !this.focus ? 8.5 : 10.5, needs = shown === null ? null : layout.islands[shown]!.island.needs;
    context.font = this.font(700, reach > 9 ? 12 : 10.5);
    context.textAlign = "center";
    layout.islands.forEach((island, place) => {
      // On the rings at the top of the island, where its raked share begins.
      const up = rimAt(island, -Math.PI / 2, Math.ceil((island.rims.length - 1) / 2)), [x, y] = toScreen(this.camera, this.view.size, island.x, island.y - up);
      this.labels.push({ x, y, reach, place });
      const isNeeded = needs?.has(place) ?? false, color = isNeeded || place === pointed ? RED : INK;
      const disc = (size: number, fill: string) => { context.beginPath(); context.arc(x, y, size, 0, TAU); context.fillStyle = fill; context.fill(); };
      disc(reach + 3, BED[this.view.look]);
      if (isNeeded) { context.beginPath(); context.arc(x, y, reach, 0, TAU); context.lineWidth = 1.5; context.strokeStyle = color; context.stroke(); } else disc(reach, color);
      context.fillStyle = isNeeded ? color : "#f3f0e8";
      context.fillText(String(island.island.no), x, y + (reach > 9 ? 4.2 : 3.7));
    });
  }

  /** Stepping stones to what an island needs: solid where those stories are finished, dotted where some are not. */
  private drawWalks(context: CanvasRenderingContext2D, { layout }: Garden, place: number, isPointed: boolean): void {
    const island = layout.islands[place]!;
    this.onBed(context);
    context.strokeStyle = RED;
    context.lineCap = "round";
    if (isPointed) {
      context.beginPath();
      for (let i = 0; i < RIM_STEPS; i += 1) {
        const angle = (i / RIM_STEPS) * TAU, reach = rimAt(island, angle, island.rims.length - 1) - layout.gap * 0.4;
        context.lineTo(island.x + Math.cos(angle) * reach, island.y + Math.sin(angle) * reach);
      }
      context.closePath();
      context.lineWidth = 1.8 / this.camera.zoom;
      context.stroke();
    }
    const walks = this.walks.get(place);
    if (!walks) this.layWalks(layout, place);
    for (const [to, steps] of walks ?? []) {
      const isOpen = island.island.needs.get(to)!.unfinished > 0;
      for (const { path } of steps) {
        if (!isOpen) {
          context.save();
          context.translate(...sunShift(this.camera, 1, 1.6));
          context.fillStyle = "rgba(58,42,22,.4)";
          context.fill(path);
          context.restore();
        }
        context.fillStyle = isOpen ? BED[this.view.look] : SIGN;
        context.fill(path);
        context.lineWidth = isOpen ? 1.7 : 2;
        context.setLineDash(isOpen ? [0.01, 3.6] : []);
        context.stroke(path);
      }
    }
    context.setLineDash([]);
  }

  /** Works the stepping stones out between frames: round many islands that takes longer than an answer may. */
  private layWalks(layout: Layout, place: number): void {
    if (this.laying?.place === place) return;
    this.laying?.work.abort();
    const work = new AbortController();
    this.laying = { place, work };
    inPieces(walksFrom(layout, place), work.signal).then((walks) => {
      if (work.signal.aborted) return;
      this.walks.set(place, new Map([...walks].map(([to, steps]) => [to, steps.map((step) => ({ step, path: stonePath(step.outline, step.x, step.y, step.reach, step.turn) }))])));
      this.laying = null;
      this.request();
    }, (error: unknown) => {
      if (!work.signal.aborted) console.error("Vizzer garden:", error);
    });
  }

  private drawLink(context: CanvasRenderingContext2D, { line, needed, dashed, leaves }: Link): void {
    context.beginPath();
    for (const [x, y] of line) context.lineTo(x, y);
    context.strokeStyle = context.fillStyle = needed ? RED : INK;
    context.lineWidth = needed ? 2 : 1.1;
    context.lineCap = "butt";
    context.setLineDash(dashed ? [6, 4] : []);
    context.stroke();
    context.setLineDash([]);
    const [x, y] = line.at(-1)!;
    context.beginPath();
    if (leaves) {
      const [bx, by] = line[Math.max(0, line.length - 3)]!, angle = Math.atan2(y - by, x - bx);
      for (const side of [0, 2.45, -2.45]) context.lineTo(x + Math.cos(angle + side) * 7, y + Math.sin(angle + side) * 7);
      context.closePath();
    } else if (needed) context.arc(x, y, 3.2, 0, TAU);
    context.fill();
  }

  private drawSigns(context: CanvasRenderingContext2D, links: Link[], layout: Layout): void {
    context.font = this.font(600, 13);
    context.textAlign = "left";
    for (const { x, y, width, height, needed, text } of signsOf(links, layout, this.view.size, (words) => context.measureText(words).width)) {
      context.fillStyle = SIGN;
      context.fillRect(x, y, width, height);
      context.strokeStyle = context.fillStyle = needed ? RED : INK;
      context.lineWidth = 1;
      context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
      context.fillText(text, x + 7, y + 15.5, width - 14);
    }
  }

  /* Pointing, pressing and keys. */

  /** The story or island under a point of the screen. */
  private spotAt(screenX: number, screenY: number): Spot {
    const { garden, camera, view } = this;
    if (!garden) return null;
    const [x, y] = toBed(camera, view.size, screenX, screenY);
    let best: PlacedStone | null = null, least = 3.5 / camera.zoom;
    for (const island of garden.layout.islands) {
      if (Math.hypot(x - island.x, y - island.y) > island.radius + 6) continue;
      for (const stone of island.stones) {
        const away = Math.hypot(stone.x - x, stone.y - y) - stone.r;
        if (away < least) { least = away; best = stone; }
      }
    }
    const label = this.labels.find((one) => Math.hypot(one.x - screenX, one.y - screenY) < one.reach + 6);
    if (label && !(best && least < 0)) return { island: label.place };
    if (best) return { story: best.story.index };
    const island = garden.layout.islands.findIndex((one) => outside(one, x, y) < 0);
    return island < 0 ? null : { island };
  }

  private pointAt(spot: Spot): void {
    const same = JSON.stringify(spot) === JSON.stringify(this.spot);
    if (!same) { this.point(spot); this.asks.point(spot); }
  }

  private middle(): Point {
    const { layout } = this.garden!;
    return pivot(this.camera, this.view.size, this.chosen && [this.chosen.x, this.chosen.y], this.focus ? [this.focus.x, this.focus.y] : [layout.width / 2, layout.height / 2]);
  }

  private press = (event: PointerEvent) => {
    if (!this.garden || event.button > 0) return;
    this.over.setPointerCapture(event.pointerId);
    this.held.set(event.pointerId, [event.offsetX, event.offsetY]);
    if (this.held.size === 1) this.travelled = 0;
    this.pinch = null;
    cancelAnimationFrame(this.flight);
    const [x, y] = toScreen(this.camera, this.view.size, ...this.middle());
    this.byHand = Math.hypot(event.offsetX - x, event.offsetY - y) > 70;
  };

  private movePointer = (event: PointerEvent) => {
    if (!this.garden) return;
    const last = this.held.get(event.pointerId), now: Point = [event.offsetX, event.offsetY];
    if (!last) {
      const spot = this.spotAt(...now), isHere = spot && "island" in spot && this.garden.layout.islands[spot.island] === this.focus;
      this.over.dataset.over = spot && "story" in spot ? "story" : "";
      this.pointAt(isHere ? null : spot);
      return;
    }
    const dx = now[0] - last[0], dy = now[1] - last[1];
    this.travelled += Math.abs(dx) + Math.abs(dy);
    this.held.set(event.pointerId, now);
    if (this.travelled < CLICK) return;
    this.quiet();
    this.pointAt(null);
    this.over.dataset.held = "true";
    const { size } = this.view;
    if (this.held.size === 2) { this.pinchBy(); return; }
    if (event.shiftKey) { this.moveTo(moveBy(this.camera, this.garden.layout, dx, dy)); return; }
    const middle = this.middle(), [x, y] = toScreen(this.camera, size, ...middle), u = last[0] - x, v = last[1] - y;
    // Away from the middle the sand follows the hand. Near it, and on the pebble itself, sideways turns.
    const by = this.byHand ? clamp((u * dy - v * dx) / Math.max(u * u + v * v, 3600), -0.6, 0.6) : dx * 0.008;
    this.moveTo(turnAbout(this.camera, size, ...middle, by));
  };

  /** Two fingers turn and zoom together. With a chosen story both go about its pebble. */
  private pinchBy(): void {
    const [a, b] = [...this.held.values()] as [Point, Point], { size } = this.view;
    const now = { away: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }, last = this.pinch;
    this.pinch = now;
    if (!last) return;
    let camera = this.camera;
    if (!this.chosen) camera = moveBy(camera, this.garden!.layout, now.x - last.x, now.y - last.y);
    const about: Point = this.chosen ? toScreen(camera, size, this.chosen.x, this.chosen.y) : [now.x, now.y];
    camera = zoomAbout(camera, size, ...about, now.away / last.away);
    this.moveTo(turnAbout(camera, size, ...toBed(camera, size, ...about), angleTo(last.angle, now.angle)));
  }

  private release = (event: PointerEvent) => {
    if (!this.held.delete(event.pointerId)) return;
    this.pinch = null;
    // Lifting one of two fingers is no click, and neither is lifting the other one after it.
    if (this.held.size) this.travelled = CLICK;
    if (!this.held.size) this.over.dataset.held = "";
    if (event.type !== "pointerup" || this.held.size || this.travelled >= CLICK) return;
    const spot = this.spotAt(event.offsetX, event.offsetY);
    if (spot && "story" in spot) {
      this.opened = { at: event.timeStamp, x: event.clientX, y: event.clientY };
      this.asks.choose(spot.story);
    } else if (this.chosen) this.asks.choose(null);
    else if (spot && this.garden!.layout.islands[spot.island] !== this.focus) this.enterAt(spot.island);
  };

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (!this.garden) return;
    this.quiet();
    this.pointAt(null);
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    this.moveTo(zoomAbout(this.camera, this.view.size, event.offsetX, event.offsetY, Math.exp(-event.deltaY * lines * (event.ctrlKey ? 0.01 : 0.0016))));
  };

  private key = (event: KeyboardEvent) => {
    const { garden, camera, view: { size } } = this;
    if (!garden || event.metaKey || event.ctrlKey || event.altKey) return;
    const arrow = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, Point>)[event.key];
    if (arrow) {
      event.preventDefault();
      if (!event.shiftKey && arrow[1]) { this.stepStory(-arrow[1]); return; }
      this.quiet();
      this.moveTo(event.shiftKey ? moveBy(camera, garden.layout, arrow[0] * 50, arrow[1] * 50) : turnAbout(camera, size, ...this.middle(), -arrow[0] * 0.12));
    } else if (["+", "=", "-"].includes(event.key)) {
      event.preventDefault();
      this.quiet();
      const about = this.chosen ? toScreen(camera, size, this.chosen.x, this.chosen.y) : [size.width / 2, size.height / 2] as Point;
      this.moveTo(zoomAbout(camera, size, ...about, event.key === "-" ? 0.85 : 1.18));
    } else if (event.key === "Enter" && this.spot) {
      event.preventDefault();
      if ("story" in this.spot) this.asks.choose(this.spot.story);
      else this.enterAt(this.spot.island);
    }
  };

  /** Up and down go from pebble to pebble: those of the island that is close, or else of the whole garden. */
  private stepStory(by: number): void {
    const stones = this.focus ? this.focus.stones : this.garden!.layout.islands.flatMap((island) => island.stones);
    const at = this.spot && "story" in this.spot ? this.spot.story : this.chosen?.story.index, place = stones.findIndex((stone) => stone.story.index === at);
    const next = stones[place < 0 ? (by > 0 ? 0 : stones.length - 1) : (place + by + stones.length) % stones.length]!;
    this.pointAt({ story: next.story.index });
  }

  /** How the garden is seen, for the browser tests. */
  get seen(): Camera { return this.camera; }

  /** Where a story's pebble is on the screen, for the browser tests. */
  placeOf(story: number): { x: number; y: number; r: number } | null {
    const stone = this.garden?.layout.stones.get(story);
    if (!stone) return null;
    const [x, y] = toScreen(this.camera, this.view.size, stone.x, stone.y);
    return { x, y, r: stone.r * this.camera.zoom };
  }
}
