import { clamp, hash, lerp, random, resample } from "../forest/numbers";
import { toScreen } from "./camera";
import { outside } from "./rake";
import { wear } from "./stones";
import type { Camera, Layout, PlacedIsland, PlacedStone, Point, Size } from "./types";

/** The lines of a chosen story, and the stepping stones between islands. No drawing here. */

export interface Link {
  /** The stone at the other end of the drawn line. */
  to: PlacedStone;
  /** True for what the story needs, false for what needs it. */
  needed: boolean;
  /** The needed story is unfinished. */
  dashed: boolean;
  line: Point[];
  /** The line stops where it leaves the view, and points on towards its other end. */
  leaves: boolean;
}

const STEPS = 120, INSET = 9, BEND = 0.16;
const isInside = ([x, y]: Point, { width, height }: Size, inset = 0) => x >= inset && y >= inset && x <= width - inset && y <= height - inset;

/** One line on the screen, or null when neither end is in sight. */
function linkTo(from: PlacedStone, other: PlacedStone, needed: boolean, camera: Camera, size: Size): Link | null {
  const isFromSeen = isInside(toScreen(camera, size, from.x, from.y), size), isOtherSeen = isInside(toScreen(camera, size, other.x, other.y), size);
  if (!isFromSeen && !isOtherSeen) return null;
  // Starts at an end that can be seen, so that the line sets off towards the one that cannot.
  const [start, to] = isFromSeen ? [from, other] : [other, from];
  const [ax, ay] = toScreen(camera, size, start.x, start.y), [bx, by] = toScreen(camera, size, to.x, to.y);
  const dx = bx - ax, dy = by - ay, away = Math.hypot(dx, dy) || 1, near = start.r * camera.zoom * 0.6, far = to.r * camera.zoom * 0.72;
  const a: Point = [ax + (dx / away) * near, ay + (dy / away) * near], b: Point = [bx - (dx / away) * far, by - (dy / away) * far];
  const bend = isFromSeen ? BEND : -BEND, middle: Point = [(a[0] + b[0]) / 2 - dy * bend, (a[1] + b[1]) / 2 + dx * bend];
  const at = (t: number): Point => [0, 1].map((axis) => (1 - t) ** 2 * a[axis]! + 2 * (1 - t) * t * middle[axis]! + t * t * b[axis]!) as Point;
  const leaves = isFromSeen !== isOtherSeen, line: Point[] = [];
  for (let i = 0; i <= STEPS; i += 1) {
    const point = at(i / STEPS);
    if (leaves && !isInside(point, size, INSET)) break;
    line.push(point);
  }
  // A pebble at the very edge has hardly any line, but it still says where it leads.
  while (line.length < 2) {
    const [x, y] = line[0] ?? a;
    line.push([clamp(x + (dx / away) * line.length * 2, INSET, size.width - INSET), clamp(y + (dy / away) * line.length * 2, INSET, size.height - INSET)]);
  }
  return { to, needed, dashed: (needed ? other : from).story.state !== "done", line, leaves };
}

export function linksOf(layout: Layout, neededBy: Map<number, number[]>, from: PlacedStone, camera: Camera, size: Size): Link[] {
  const reach = (indexes: number[], needed: boolean) => indexes.flatMap((index) => {
    const other = layout.stones.get(index);
    return (other && linkTo(from, other, needed, camera, size)) ?? [];
  });
  return [...reach(neededBy.get(from.story.index) ?? [], false), ...reach(from.story.needs, true)];
}

export interface Sign { x: number; y: number; width: number; height: number; needed: boolean; text: string }

const HEIGHT = 22, MARGIN = 6;
const shorten = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

/** Names the ends that are out of sight, at the edge of the view. Two or more to one island share a sign, and no two signs cover each other. */
export function signsOf(links: Link[], layout: Layout, size: Size, measure: (text: string) => number): Sign[] {
  const groups = new Map<string, Link[]>();
  for (const link of links) {
    if (!link.leaves) continue;
    const key = `${link.needed} ${link.to.island}`;
    groups.set(key, [...(groups.get(key) ?? []), link]);
  }
  const wanted = [...groups.values()].map((group) => {
    const ends = group.map(({ line }) => line.at(-1)!), stories = new Set(group.map(({ to }) => to)), { island } = layout.islands[group[0]!.to.island]!;
    const text = stories.size > 1 ? `${stories.size} in ${shorten(island.title, 26)}` : `${shorten(group[0]!.to.story.title, 34)} (${island.no})`;
    // Beside one of the ends, so that the sign is never far from every line it names.
    const [x, y] = ends[Math.floor(ends.length / 2)]!;
    return { x, y, text, needed: group[0]!.needed };
  }).sort((a, b) => a.y - b.y || a.x - b.x);

  const signs: Sign[] = [], lowest = Math.max(MARGIN, size.height - HEIGHT - MARGIN);
  for (const { x, y, text, needed } of wanted) {
    const width = Math.min(size.width - 2 * MARGIN, measure(text) + 14), left = clamp(x < size.width / 2 ? x + 10 : x - width - 10, MARGIN, Math.max(MARGIN, size.width - width - MARGIN));
    const isFree = (top: number) => signs.every((sign) => left >= sign.x + sign.width + 4 || left + width + 4 <= sign.x || top >= sign.y + sign.height + 2 || top + HEIGHT + 2 <= sign.y);
    const top = clamp(y - HEIGHT / 2, MARGIN, lowest);
    // The nearest free place above or below. In a view too small for all of them the last ones stay away.
    for (let step = 0; step * 3 <= size.height; step += 1) {
      const free = [top + step * 3, top - step * 3].find((place) => place >= MARGIN && place <= lowest && isFree(place));
      if (free === undefined) continue;
      signs.push({ x: left, y: free, width, height: HEIGHT, needed, text });
      break;
    }
  }
  return signs;
}

export interface Step { x: number; y: number; reach: number; turn: number; outline: Point[] }

/** A walk from one island to another, round everything that lies between. */
function* walk(layout: Layout, from: PlacedIsland, to: PlacedIsland): Generator<void, Step[]> {
  const COUNT = 46, CLEAR = 9, pair = `${from.island.id}>${to.island.id}`, bow = hash(pair) % 2 ? 0.05 : -0.05, dx = to.x - from.x, dy = to.y - from.y;
  const path = Array.from({ length: COUNT }, (_, i): Point => {
    const t = i / (COUNT - 1), aside = Math.sin(t * Math.PI) * bow;
    return [lerp(from.x, to.x, t) - dy * aside, lerp(from.y, to.y, t) + dx * aside];
  });
  const between = layout.islands.filter((island) => island !== from && island !== to);
  const push = (point: Point, clear: number) => {
    for (const island of between) {
      const dx = point[0] - island.x, dy = point[1] - island.y, room = island.radius + clear + 3;
      if (dx * dx + dy * dy >= room * room) continue;
      const free = outside(island, ...point) - clear;
      if (free >= 0) continue;
      const x = point[0] - island.x, y = point[1] - island.y, away = Math.hypot(x, y) || 1;
      point[0] -= (x / away) * free;
      point[1] -= (y / away) * free;
    }
    point[0] = clamp(point[0], 12, layout.width - 12);
    point[1] = clamp(point[1], 12, layout.height - 12);
  };
  for (let round = 0; round < 160; round += 1) {
    for (let i = 1; i < COUNT - 1; i += 1) {
      const point = path[i]!, before = path[i - 1]!, after = path[i + 1]!;
      point[0] = (point[0] + (before[0] + after[0]) / 2) / 2;
      point[1] = (point[1] + (before[1] + after[1]) / 2) / 2;
      push(point, CLEAR);
    }
    if (round % 8 === 7) yield;
  }
  const fine = Math.sqrt(layout.gap / 7.6), next = random(hash(pair));
  let open = path.filter((point) => outside(from, ...point) > 1 && outside(to, ...point) > 1);
  if (open.length < 2) open = path.slice(21, 25);
  const line = resample(open, 17.5 * fine);
  if (line.length > 2) line.pop();
  return line.map((point, i) => {
    const ahead = line[Math.min(i + 1, line.length - 1)]!, back = line[Math.max(0, i - 1)]!, way = Math.atan2(ahead[1] - back[1], ahead[0] - back[0]), side = (i % 2 ? 1 : -1) * 2.8 * fine;
    const { outline } = wear(next);
    // A step to the side may not lead back onto an island.
    const place: Point = [point[0] - Math.sin(way) * side, point[1] + Math.cos(way) * side];
    for (let again = 0; again < 3; again += 1) push(place, 1);
    return { x: place[0], y: place[1], outline, reach: (7 + next() * 1.5) * fine, turn: way + Math.PI / 2 + (next() - 0.5) * 0.5 };
  });
}

/** The walks to every island this one needs. Where two walks meet they share their stones. */
export function* walksFrom(layout: Layout, place: number): Generator<void, Map<number, Step[]>> {
  const from = layout.islands[place]!, laid: Step[] = [], walks = new Map<number, Step[]>();
  const distance = (to: number) => Math.hypot(layout.islands[to]!.x - from.x, layout.islands[to]!.y - from.y);
  for (const to of [...from.island.needs.keys()].sort((a, b) => distance(a) - distance(b))) {
    const steps = (yield* walk(layout, from, layout.islands[to]!)).filter((step) => !laid.some((other) => Math.hypot(other.x - step.x, other.y - step.y) < other.reach + step.reach - 1));
    laid.push(...steps);
    walks.set(to, steps);
  }
  return walks;
}
