import { KIND_ORDER, type Kind } from "./kinds";
import { clamp, lerp } from "./numbers";

/** The forest's colours, all taken from the page's theme. It has no Theme menu and no colours of its own but the leaves'. */

export type Rgb = [number, number, number];

export interface ForestTheme {
  paper: Rgb;
  ink: Rgb;
  water: Rgb;
  /** Only for what is selected, so nothing else may look like it. */
  attention: Rgb;
  /** Three shades for each kind, or ink in a theme without usable colours. */
  leaves: Record<Kind, [Rgb, Rgb, Rgb]>;
  /** How uneven lines are, from 0 (clean) to 1 (rough). */
  roughness: number;
  /** How far a leaf's natural colour moves to the theme's, from 0 to 1. */
  leafShare: number;
}

/** A theme may set these two beside its other --map- values. */
const ROUGHNESS = { name: "--map-line-roughness", builtIn: 0.5 }, LEAF_SHARE = { name: "--map-leaf-share", builtIn: 0.7 };

/** The colours a theme gives to statuses and trails. Water and leaves choose from these. */
const PALETTE = ["--ready", "--foundation", "--parked", "--shipped", "--specced", "--active", "--conflict", "--spot",
  ...[1, 2, 3, 4, 5, 6].map((i) => `--agent-trail-${i}`)];

/** What the leaves of each kind look like in nature, in its autumn or its summer. */
const NATURAL: Record<Kind, Rgb> = {
  ginkgo: [217, 169, 0], birch: [111, 148, 64], oak: [191, 90, 28], valley: [135, 132, 44],
  sycamore: [79, 143, 140], ash: [109, 79, 127], willow: [157, 176, 137],
};
/** Lighter (+) or darker (-) by this share. */
const SHADES = [0, 0.14, -0.12] as const;
const WATER_HUE = 205;
/** The least contrast of a mark that carries meaning. */
const MARK = 3;

/** Reads a colour as most themes write it, as #rrggbb. */
export function sixDigits(value: string): Rgb | null {
  const digits = /^#([0-9a-f]{6})$/i.exec(value.trim())?.[1];
  return digits ? [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as Rgb : null;
}

export const css = (color: Rgb) => `rgb(${color.map(Math.round).join(",")})`;
export const blend = (from: Rgb, to: Rgb, share: number): Rgb => [lerp(from[0], to[0], share), lerp(from[1], to[1], share), lerp(from[2], to[2], share)];
const apart = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Hue in degrees, and strength from 0 (grey) to 1. HSL saturation would call a pale pink as strong as a full orange. */
function hueAndStrength([r, g, b]: Rgb): { hue: number; strength: number } {
  const high = Math.max(r, g, b), size = high - Math.min(r, g, b);
  if (!size) return { hue: 0, strength: 0 };
  const sixth = high === r ? ((g - b) / size + 6) % 6 : high === g ? (b - r) / size + 2 : (r - g) / size + 4;
  return { hue: sixth * 60, strength: size / 255 };
}
const turnBetween = (a: number, b: number) => { const turn = Math.abs(a - b) % 360; return Math.min(turn, 360 - turn); };

function light(color: Rgb): number {
  const [r, g, b] = color.map((part) => { const share = part / 255; return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4; }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Contrast of two colours as WCAG defines it, from 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [one, other] = [light(a), light(b)];
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
}

/** The smallest share of the way to `to` at which the mix can be read on `paper`. */
function shareNeeded(from: Rgb, to: Rgb, paper: Rgb): number {
  for (let share = 0; share < 1; share += 0.02) if (contrast(blend(from, to, share), paper) >= MARK) return share;
  return 1;
}

/** Ink or water weakened toward the paper, but never so far that it cannot be read. */
export function fade(theme: ForestTheme, mark: "ink" | "water", share: number): Rgb {
  const color = theme[mark];
  return blend(theme.paper, color, Math.max(share, shareNeeded(theme.paper, color, theme.paper)));
}

const least = <Value>(values: Value[], score: (value: Value) => number): Value | undefined => {
  let best: Value | undefined, lowest = Infinity;
  for (const value of values) { const now = score(value); if (now < lowest) { lowest = now; best = value; } }
  return best;
};

/** The bluest strong colour; without a blue, the most saturated one; without either, ink. */
function waterOf(usable: Rgb[], ink: Rgb, paper: Rgb): Rgb {
  const choices = usable.filter((color) => apart(color, ink) > 60);
  const bluest = least(choices, (color) => {
    const { hue, strength } = hueAndStrength(color);
    return turnBetween(hue, WATER_HUE) + 150 * (1 - Math.min(1, strength / 0.35)) + (apart(color, paper) < 130 ? 60 : 0);
  });
  if (!bluest) return ink;
  const water = turnBetween(hueAndStrength(bluest).hue, WATER_HUE) <= 60 ? bluest : least(choices, (color) => -hueAndStrength(color).strength)!;
  return blend(water, ink, shareNeeded(water, ink, paper));
}

/** Each kind's own colour, moved toward the theme colour nearest in hue. Kinds avoid a colour another one took. */
function leavesOf(usable: Rgb[], ink: Rgb, share: number): ForestTheme["leaves"] {
  const taken = new Map<Rgb, number>();
  return Object.fromEntries([...new Set(KIND_ORDER)].map((kind) => {
    const own = NATURAL[kind], { hue } = hueAndStrength(own);
    const near = least(usable, (color) => turnBetween(hueAndStrength(color).hue, hue) + (taken.get(color) ?? 0) * 45);
    if (!near) return [kind, [ink, ink, ink]];
    taken.set(near, (taken.get(near) ?? 0) + 1);
    const color = blend(own, near, share);
    return [kind, SHADES.map((shade) => blend(color, shade > 0 ? [255, 255, 255] : [0, 0, 0], Math.abs(shade)))];
  })) as ForestTheme["leaves"];
}

/** Turns a written colour into its parts as seen on top of `behind`, or null if it is no colour. */
export type ReadColor = (written: string, behind: Rgb) => Rgb | null;

/** Reads a theme by the names of its CSS values. */
export function forestTheme(value: (name: string) => string, read: ReadColor = sixDigits): ForestTheme {
  const number = ({ name, builtIn }: typeof ROUGHNESS) => { const set = parseFloat(value(name)); return Number.isFinite(set) ? clamp(set, 0, 1) : builtIn; };
  const paper = read(value("--bg"), [255, 255, 255]) ?? [255, 255, 255];
  const color = (name: string) => read(value(name), paper);
  const ink = color("--ink") ?? [0, 0, 0];
  const attention = color("--red") ?? color("--owner-override") ?? color("--accent") ?? ink;
  const usable: Rgb[] = [];
  for (const name of PALETTE) {
    const found = color(name);
    if (!found || hueAndStrength(found).strength < 0.1 || apart(found, attention) <= 70 || apart(found, paper) <= 60) continue;
    if (!usable.some((other) => apart(other, found) === 0)) usable.push(found);
  }
  const leafShare = number(LEAF_SHARE);
  return { paper, ink, attention, water: waterOf(usable, ink, paper), leaves: leavesOf(usable, ink, leafShare), roughness: number(ROUGHNESS), leafShare };
}
