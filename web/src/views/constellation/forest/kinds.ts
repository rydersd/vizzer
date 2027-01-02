import type { LeafState } from "./model";
import { clamp, lerp, resample, ROUGHNESS, TAU, type Point, type Random } from "./numbers";

/** The seven kinds of tree: the outline of a leaf, the crown's profile, and how limbs branch. */

export type Kind = "valley" | "oak" | "sycamore" | "ash" | "ginkgo" | "birch" | "willow";
export type Bark = "scar" | "ring" | "dots" | "furrow" | "patch" | "cross";

/** Valley oaks come twice, so there are two of their groves for each of the others. */
export const KIND_ORDER: readonly Kind[] = ["oak", "ginkgo", "valley", "willow", "birch", "sycamore", "ash", "valley"];

interface LeafShape {
  outlines: Point[][];
  veins: Point[][];
  stalk: Point[];
}

export interface Species {
  leafSize: number;
  /** Room between leaves. */
  space: number;
  wood: number;
  tall: number;
  /** Share of the height below the crown. */
  clear: number;
  /** How much the trunk leans and bends. */
  bow: number;
  bark: Bark;
  wide: number;
  /** Half the width as a share of the height, where the crown is a dome. */
  dome?: number;
  /** Width of the crown from its foot (0) to its top (1). */
  crown(t: number): number;
  /** Where a limb arches: outward, then upward, as shares of its way. */
  bend(random: Random): Point;
  leaf(random: Random): LeafShape;
}

export interface Habit {
  /** How far up the trunk runs before it is lost in limbs, as a share of the height. */
  top: number;
  /** Where on the trunk limbs leave. */
  zone: Point;
  /** How thin the trunk ends. */
  taper: number;
  /** Whether outer twigs rise (+) or hang (-). */
  tips: number;
  /** How steeply limbs rise. */
  angle: number;
  /** Sharp elbows. */
  kink?: number;
  /** Slow bends. */
  wave?: number;
  divides?: boolean;
  fork?: boolean;
  pairs?: boolean;
  whorl?: boolean;
  hang?: boolean;
  weep?: boolean;
  spur?: number;
}

export const HABITS: Record<Kind, Habit> = {
  valley: { top: 0.4, zone: [0.7, 1], taper: 0.3, tips: -0.75, angle: 1, kink: 0.075, divides: true },
  oak: { top: 0.54, zone: [0.52, 1], taper: 0.42, tips: 0.2, angle: 1, kink: 0.06, divides: true },
  sycamore: { top: 0.76, zone: [0.42, 0.96], taper: 0.9, tips: 0.15, angle: 0.85, wave: 0.07, fork: true },
  ash: { top: 0.8, zone: [0.4, 0.95], taper: 0.93, tips: 0.6, angle: 1.15, kink: 0.012, pairs: true },
  ginkgo: { top: 0.93, zone: [0.3, 0.9], taper: 0.94, tips: 0.35, angle: 0.95, kink: 0.014, whorl: true, spur: 0.6 },
  willow: { top: 0.4, zone: [0.62, 1], taper: 0.34, tips: -1.25, angle: 1, wave: 0.045, divides: true, hang: true, weep: true },
  birch: { top: 0.97, zone: [0.28, 0.93], taper: 0.92, tips: -1.25, angle: 1.5, kink: 0.008, hang: true },
};

/** A crown that is widest at `widest` and rounds off above and below it. */
const dome = (widest: number, above: number, below: number, reach: number) => (t: number) => (t > widest
  ? Math.pow(1 - Math.pow((t - widest) / (1 - widest), above), 1 / above)
  : Math.pow(1 - Math.pow((widest - t) / reach, below), 1 / below));
const bulge = (t: number, power: number) => Math.max(0, Math.sin(Math.PI * Math.pow(t, power)));

/** A leaf outline from its lower and upper edge, both drawn from the stalk to the tip. */
const closed = (lower: Point[], upper: Point[]): Point[] => [...lower, ...upper.reverse()];

/** The lobed leaf of the oaks: how many lobes, half its width, and how far the edge swings in and out. */
function lobed(random: Random, lobes: number, half: number, [mean, swing]: Point, steps: number): Point[] {
  const side = (sign: number) => {
    const phase = random() * 0.6;
    return Array.from({ length: steps + 1 }, (_, i): Point => {
      const u = i / steps;
      const swell = Math.pow(Math.sin(Math.PI * Math.pow(u, 1.12)), 0.7);
      const width = 0.05 + half * swell * (mean + swing * Math.sin(u * lobes * TAU + phase - 1));
      return [0.2 + u * 2.05, i === steps ? 0 : sign * width];
    });
  };
  return closed(side(-1), side(1));
}

const SPECIES: Record<Kind, Species> = {
  ginkgo: {
    leafSize: 11.5, space: 20, wood: 3.1, tall: 1, clear: 0.27, bow: 1, bark: "dots", wide: 1,
    crown: (t) => 0.22 + 0.78 * Math.pow(bulge(t, 1.3), 0.65),
    bend: (random) => [0.45, 0.35 + (random() - 0.5) * 0.1],
    leaf(random) {
      const span = 1.02 + random() * 0.24, notch = 0.38 + random() * 0.34, at = (random() - 0.5) * 0.2, phase = random() * 9;
      const flank = (sign: number): Point[] => [[1.02, sign * 0.2], [1.16, sign * 0.5]];
      const fan = Array.from({ length: 41 }, (_, i): Point => {
        const a = lerp(-span, span, i / 40);
        const reach = 1.36 * (1 + 0.04 * Math.sin(a * 12 + phase) + (random() - 0.5) * 0.025)
          * (1 - notch * Math.exp(-Math.pow((a - at) / 0.12, 2))) * (1 - 0.1 * Math.pow(a / span, 6));
        return [0.75 + Math.cos(a) * reach, Math.sin(a) * reach];
      });
      return {
        outlines: [[[0.7, 0], ...flank(-1), ...fan, ...flank(1).reverse()]],
        veins: [-0.75, -0.45, -0.18, 0.2, 0.48, 0.76].map((k) => [[0.78, 0], [0.75 + Math.cos(k * span) * 0.9, Math.sin(k * span) * 0.9]]),
        stalk: [[0, 0], [0.4, (random() - 0.5) * 0.12], [0.76, 0]],
      };
    },
  },
  birch: {
    leafSize: 9.4, space: 17, wood: 2.3, tall: 1, clear: 0.27, bow: 0.6, bark: "scar", wide: 0.82,
    crown: (t) => Math.pow(bulge(t, 0.68), 0.8),
    bend: (random) => [0.6, 1.05 + random() * 0.25],
    leaf(random) {
      const half = 0.62 + random() * 0.16;
      const lower: Point[] = [], upper: Point[] = [];
      for (let i = 0; i <= 16; i += 1) {
        const u = i / 16, shift = (random() - 0.5) * 0.03;
        const width = half * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.55)), 0.95) * (1 + (i % 2 ? 0.09 : -0.05));
        lower.push([0.3 + u * 1.9, -width + shift]);
        upper.push([0.3 + u * 1.9, width + shift]);
      }
      return {
        outlines: [closed(lower, upper)],
        veins: [[[0.3, 0], [2, 0]], [[0.8, 0], [1.15, -0.36]], [[0.8, 0], [1.15, 0.36]], [[1.2, 0], [1.5, -0.26]], [[1.2, 0], [1.5, 0.26]]],
        stalk: [[0, 0], [0.3, 0]],
      };
    },
  },
  oak: {
    leafSize: 12, space: 20.5, wood: 4.2, tall: 1, clear: 0.27, bow: 1.6, bark: "ring", wide: 1.25,
    crown: dome(0.42, 2.5, 2.2, 0.5),
    bend: (random) => [0.5 + random() * 0.15, 0.2 + random() * 0.3],
    leaf(random) {
      const lobes = 2.7 + random() * 0.9, half = 0.5 + random() * 0.12;
      return {
        outlines: [lobed(random, lobes, half, [0.8, 0.34], 24)],
        veins: [[[0.2, 0], [2, 0]], [[0.75, 0], [1.05, -0.34]], [[0.95, 0], [1.25, 0.34]], [[1.35, 0], [1.6, -0.3]]],
        stalk: [[0, 0], [0.2, 0]],
      };
    },
  },
  valley: {
    leafSize: 11.5, space: 21, wood: 5.4, tall: 0.84, clear: 0.15, bow: 2.6, bark: "furrow", wide: 1.95,
    crown: dome(0.36, 2.2, 2.6, 0.44),
    bend: (random) => [0.55 + random() * 0.2, 0.95 + random() * 0.35],
    leaf(random) {
      const lobes = 3.3 + random() * 0.7, half = 0.6 + random() * 0.1;
      return {
        outlines: [lobed(random, lobes, half, [0.5, 0.5], 28)],
        veins: [[[0.2, 0], [2, 0]], [[0.6, 0], [0.85, -0.38]], [[0.8, 0], [1.05, 0.4]], [[1.15, 0], [1.4, -0.42]], [[1.4, 0], [1.65, 0.34]]],
        stalk: [[0, 0], [0.2, 0]],
      };
    },
  },
  sycamore: {
    leafSize: 12.5, space: 21.5, wood: 4.6, tall: 1.12, clear: 0.3, bow: 1.8, bark: "patch", wide: 1.2,
    crown: (t) => 0.15 + 0.85 * Math.pow(bulge(t, 0.95), 0.6),
    bend: (random) => [0.4 + random() * 0.2, 0.5 + random() * 0.3],
    leaf(random) {
      const centre = 0.8, angles = [-2.15, -1.08, 0, 1.08, 2.15];
      const lengths = [0.68, 1.05, 1.36, 1.05, 0.68].map((length) => length * (0.92 + random() * 0.16));
      const at = (angle: number, reach: number): Point => [centre + Math.cos(angle) * reach, Math.sin(angle) * reach];
      const outline: Point[] = [[centre - 0.12, 0]];
      angles.forEach((angle, i) => {
        const half = 0.27, reach = lengths[i]!;
        for (const [turn, share] of [[-1.25, 0.62], [-0.95, 0.84], [-0.6, 0.74], [0, 1], [0.6, 0.74], [0.95, 0.84], [1.25, 0.62]] as const) {
          outline.push(at(angle + half * turn, reach * share));
        }
        const next = angles[i + 1];
        if (next !== undefined) outline.push(at((angle + next) / 2, 0.46 + random() * 0.06));
      });
      return {
        outlines: [outline],
        veins: angles.map((angle, i) => [[centre, 0], at(angle, lengths[i]! * 0.85)]),
        stalk: [[0, 0], [0.4, (random() - 0.5) * 0.1], [centre, 0]],
      };
    },
  },
  ash: {
    leafSize: 11.5, space: 20, wood: 3.7, tall: 1.06, clear: 0.3, bow: 0.8, bark: "cross", wide: 0.95,
    crown: dome(0.45, 2, 2, 0.52),
    bend: (random) => [0.32 + random() * 0.1, 0.42 + random() * 0.1],
    leaf(random) {
      const outlines: Point[][] = [], veins: Point[][] = [];
      const blade = (x: number, angle: number, length: number, half: number) => {
        const outline: Point[] = [];
        for (const sign of [-1, 1]) {
          for (let i = 0; i <= 8; i += 1) {
            const u = sign < 0 ? i / 8 : 1 - i / 8;
            const out = sign * half * Math.sin(Math.PI * Math.pow(u, 0.8));
            outline.push([x + Math.cos(angle) * u * length - Math.sin(angle) * out, Math.sin(angle) * u * length + Math.cos(angle) * out]);
          }
        }
        outlines.push(outline);
        veins.push([[x, 0], [x + Math.cos(angle) * length * 0.8, Math.sin(angle) * length * 0.8]]);
      };
      [0.42, 0.86, 1.3].forEach((x, i) => {
        for (const sign of [-1, 1]) blade(x, sign * (1 - 0.12 * i + (random() - 0.5) * 0.16), 0.72 + random() * 0.1, 0.15);
      });
      blade(1.62, (random() - 0.5) * 0.12, 0.76, 0.17);
      return { outlines, veins, stalk: [[0, 0], [0.8, (random() - 0.5) * 0.06], [1.62, 0]] };
    },
  },
  willow: {
    leafSize: 10.5, space: 15, wood: 5.4, tall: 0.86, clear: 0.12, bow: 2, bark: "furrow", wide: 1.35, dome: 0.56,
    crown: (t) => (t > 0.45 ? Math.pow(1 - Math.pow((t - 0.45) / 0.55, 2.2), 1 / 2.2) : 0.9 + 0.22 * t),
    bend: (random) => [0.42 + random() * 0.12, 0.98 + random() * 0.22],
    leaf(random) {
      const half = 0.17 + random() * 0.05, curl = (random() - 0.5) * 0.5;
      const lower: Point[] = [], upper: Point[] = [];
      for (let i = 0; i <= 16; i += 1) {
        const u = i / 16, middle = curl * u * u * 0.6;
        const width = half * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.9);
        lower.push([0.25 + u * 2.1, middle - width]);
        upper.push([0.25 + u * 2.1, middle + width]);
      }
      return {
        outlines: [closed(lower, upper)],
        veins: [[[0.25, 0], [1.1, curl * 0.1], [2.1, curl * 0.5]]],
        stalk: [[0, 0], [0.25, 0]],
      };
    },
  },
};

export const speciesOf = (kind: Kind): Species => SPECIES[kind];

const short = (value: number) => value.toFixed(1);

/** A line as a filled shape whose width wavers and that breaks here and there, like ink on paper. */
function ink(points: Point[], from: number, to: number, random: Random, rough: number, { gap = 0.02, wobble = 0.35, step = 5 } = {}): string {
  const line = resample(points, step), last = line.length - 1;
  let text = "", drift = 0;
  let run: [Point, Point][] = [];
  const flush = () => {
    if (run.length > 1) {
      const one = run.map(([p]) => `${short(p[0])} ${short(p[1])}`), other = run.map(([, p]) => `${short(p[0])} ${short(p[1])}`).reverse();
      text += `M${one.join("L")}L${other.join("L")}Z`;
    }
    run = [];
  };
  line.forEach(([x, y], i) => {
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(last, i + 1)]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / length, ny = (b[0] - a[0]) / length;
    drift = drift * 0.7 + (random() - 0.5) * wobble * rough;
    const half = (lerp(from, to, i / Math.max(1, last)) * (lerp(0.95, 0.55, rough) + random() * 0.75 * rough)) / 2;
    run.push([[x + nx * (drift + half), y + ny * (drift + half)], [x + nx * (drift - half), y + ny * (drift - half)]]);
    if (random() < gap * rough && i > 1 && i < last - 1) flush();
  });
  flush();
  return text;
}

function dots(points: Point[], size: number, step: number, random: Random, rough: number): string {
  return resample(points, step).map(([x, y]) => {
    if (random() < 0.04 * rough) return "";
    const px = x + (random() - 0.5) * 0.5 * rough, py = y + (random() - 0.5) * 0.5 * rough;
    const r = (size * lerp(1, 0.7 + random() * 0.55, rough)).toFixed(2), across = (2 * Number(r)).toFixed(2);
    return `M${short(px - Number(r))} ${short(py)}a${r} ${r} 0 1 0 ${across} 0a${r} ${r} 0 1 0 -${across} 0Z`;
  }).join("");
}

export interface LeafArt {
  /** Outline, stalk and veins as one filled path, in SVG path text. */
  line: string;
  /** The blade itself, only on a finished leaf. */
  fill?: string;
  /** The same leaf in few points, for a large forest that moves: its stalk, its blades when it is finished, and its outline where that is not the edge of a blade. */
  sketch: { stalk: Point[]; blades: Point[][]; outline: Point[][] };
}

/** The same line in pieces, with a gap after each. */
function pieces(points: Point[], count: number): Point[][] {
  const fine = resample(points, points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i]![0], y - points[i]![1]), 0) / (count * 8));
  return Array.from({ length: count }, (_, i) => fine.slice(i * 8, i * 8 + 6)).filter((piece) => piece.length > 2);
}

/** A leaf with its stalk at 0,0, pointing along x. A waiting story is a dotted bud. Where the story's size is missing, the outline is broken. */
export function leafArt(kind: Kind, size: number, state: LeafState, random: Random, rough = ROUGHNESS, broken = false): LeafArt {
  if (state === "waiting") {
    const bud = Array.from({ length: 15 }, (_, i): Point => {
      const a = (i / 14) * TAU;
      return [size * (0.42 - 0.4 * Math.cos(a)), size * 0.2 * Math.sin(a) * (1 + 0.3 * Math.cos(a))];
    });
    const parts = broken ? pieces(bud, 4) : [bud];
    return { line: parts.map((part) => dots(part, size * 0.055, size * 0.24, random, rough)).join(""), sketch: { stalk: [], blades: [], outline: parts } };
  }
  const shape = SPECIES[kind].leaf(random);
  const scaled = (points: Point[]) => points.map(([x, y]): Point => [x * size, y * size]);
  const width = size * 0.085, edge = width * (shape.outlines.length > 1 ? 0.8 : 1);
  const outlines = shape.outlines.map(scaled);
  const drawn = outlines.map((points) => [...points, points[0]!]).flatMap((points) => (broken ? pieces(points, outlines.length > 1 ? 4 : 9) : [points]));
  const line = drawn.map((points) => ink(points, edge, edge, random, rough, { gap: 0.012, step: size * 0.12, wobble: size * 0.014 })).join("")
    + ink(scaled(shape.stalk), width, width * 0.8, random, rough, { gap: 0, step: size * 0.2, wobble: 0.1 });
  const few = (points: Point[]) => resample(points, size * 0.42);
  const sketch = { stalk: few(scaled(shape.stalk)), blades: state === "open" ? [] : outlines.map(few), outline: state === "open" || broken ? drawn.map(few) : [] };
  if (state === "open") return { line, sketch };
  return {
    sketch,
    line: line + shape.veins.map((vein) => ink(scaled(vein), width * 0.6, width * 0.35, random, rough, { gap: 0.05, step: size * 0.22, wobble: size * 0.01 })).join(""),
    fill: outlines.map((points) => `M${points.map(([x, y]) => `${short(x)} ${short(y)}`).join("L")}Z`).join(""),
  };
}

/** Width of a crown at a height from 0 to 1, clear of its two ends. */
export const crownAt = (kind: Kind, t: number) => SPECIES[kind].crown(clamp(t, 0.02, 0.995));
