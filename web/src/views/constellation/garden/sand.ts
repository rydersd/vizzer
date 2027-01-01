import { random, TAU, type Random } from "../forest/numbers";

/** Small pictures the sand look is made of: loose grains, weathering, and light on a round stone. */

/** Side of the tile of grains, and how many pixels each unit has. */
export const TILE = 420;
const FINE_DOTS = 9500, COARSE_GRAINS = 5200, BATCH = 1500;
export const WORN = 300;

function sheet(side: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  return canvas.getContext("2d")!;
}

export interface Grains {
  fine: HTMLCanvasElement;
  /** The shadows of the coarse grains, kept apart because they move as the garden turns. */
  shadows: HTMLCanvasElement;
  coarse: HTMLCanvasElement;
}

const FINE = ["rgba(88,68,42,.34)", "rgba(255,251,240,.55)", "rgba(58,46,32,.36)", "rgba(176,142,98,.42)", "rgba(255,246,226,.42)", "rgba(120,104,84,.36)"];
export const COARSE = ["#efe6d3", "#c9b594", "#a08b6c", "#93866f", "#f6efe0", "#b7a07c", "#ddd0b8"];

/** Most grains are fine, and some are coarse enough to catch the light. They lie over the furrows as well as between them. */
export function* scatterGrains(): Generator<void, Grains> {
  const next = random(5), [fine, shadows, coarse] = [0, 1, 2].map(() => {
    const context = sheet(TILE * 2);
    context.scale(2, 2);
    return context;
  }) as [CanvasRenderingContext2D, CanvasRenderingContext2D, CanvasRenderingContext2D];
  for (const color of FINE) {
    fine.fillStyle = color;
    for (let i = 0; i < FINE_DOTS; i += 1) {
      const size = 0.45 + next() * 0.75;
      fine.fillRect(next() * TILE, next() * TILE, size, size * (0.7 + next() * 0.6));
      if (i % BATCH === BATCH - 1) yield;
    }
  }
  // Coarse grains keep clear of the tile's edge, so that none is cut in half at a seam.
  const grains = Array.from({ length: COARSE_GRAINS }, () => ({
    x: 1.6 + next() * (TILE - 3.2), y: 1.6 + next() * (TILE - 3.2), size: 0.5 + next() ** 2.4 * 0.85, flat: 0.7 + next() * 0.3, turn: next() * 3, color: Math.floor(next() * COARSE.length),
  }));
  const lay = function* (context: CanvasRenderingContext2D, fill: string, some: typeof grains): Generator<void, void> {
    context.fillStyle = fill;
    for (let from = 0; from < some.length; from += BATCH / 2) {
      context.beginPath();
      for (const { x, y, size, flat, turn } of some.slice(from, from + BATCH / 2)) {
        context.moveTo(x + Math.cos(turn) * size, y + Math.sin(turn) * size);
        context.ellipse(x, y, size, size * flat, turn, 0, TAU);
      }
      context.fill();
      yield;
    }
  };
  yield* lay(shadows, "rgba(62,44,22,.42)", grains);
  for (const [i, color] of COARSE.entries()) yield* lay(coarse, color, grains.filter((grain) => grain.color === i));
  return { fine: fine.canvas, shadows: shadows.canvas, coarse: coarse.canvas };
}

function* blotches(context: CanvasRenderingContext2D, next: Random, count: number, least: number, most: number, strength: number, colors: string[]): Generator<void, void> {
  for (let i = 0; i < count; i += 1) {
    const size = least + next() * (most - least), x = next() * WORN, y = next() * WORN, color = colors[Math.floor(next() * colors.length)]!;
    const fade = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, alpha] of [[0, strength], [0.55, strength * 0.6], [1, 0]] as const) fade.addColorStop(at, `rgba(${color},${alpha})`);
    context.fillStyle = fade;
    // Drawn again past each side, so that the tile has no seam.
    for (const dx of [-WORN, 0, WORN]) {
      for (const dy of [-WORN, 0, WORN]) {
        if (x + dx < -size || x + dx > WORN + size || y + dy < -size || y + dy > WORN + size) continue;
        context.save();
        context.translate(x + dx, y + dy);
        context.rotate(i);
        context.scale(size, size * (0.45 + (i % 5) * 0.12));
        context.fillRect(-1, -1, 2, 2);
        context.restore();
      }
    }
    if (i % 40 === 39) yield;
  }
}

/** Blotches, pits and pale scuffs. Each stone shows another part of this tile, turned another way. */
export function* weather(): Generator<void, HTMLCanvasElement> {
  const context = sheet(WORN), next = random(11);
  yield* blotches(context, next, 120, 14, 38, 0.3, ["24,18,12", "255,248,232", "96,70,40", "255,248,232"]);
  yield* blotches(context, next, 420, 3, 9, 0.26, ["20,16,12", "255,250,238"]);
  for (let i = 0; i < 2600; i += 1) {
    context.fillStyle = next() < 0.55 ? "rgba(22,17,12,.34)" : "rgba(255,250,238,.3)";
    const size = 0.7 + next() * 1.5;
    context.fillRect(next() * WORN, next() * WORN, size, size * (0.6 + next() * 0.6));
  }
  return context.canvas;
}

/** Light on a round stone, in a few strengths. One picture is laid over every stone, turned back towards the lamp. */
export const GLOW = { side: 128, reach: 58, strengths: 4 };
export function glow(): HTMLCanvasElement[] {
  const { side, reach, strengths } = GLOW, middle = side / 2;
  return Array.from({ length: strengths }, (_, i) => {
    const context = sheet(side), light = context.createRadialGradient(middle - 0.38 * reach, middle - 0.42 * reach, 3.5, middle, middle, 1.08 * reach);
    for (const [at, color] of [[0, `rgba(255,255,255,${0.16 + (0.22 * (i + 0.5)) / strengths})`], [0.5, "rgba(255,255,255,0)"], [0.5001, "rgba(32,22,12,0)"], [1, "rgba(32,22,12,.36)"]] as const) light.addColorStop(at, color);
    context.fillStyle = light;
    context.beginPath();
    context.arc(middle, middle, reach + 0.5, 0, TAU);
    context.fill();
    return context.canvas;
  });
}
