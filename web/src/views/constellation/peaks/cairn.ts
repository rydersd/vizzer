import { clamp, distance, finish, hash, lerp, random, TAU, type Point3, type Random } from "../forest/numbers";
import type { Cairn, Stone } from "./model";

/** Cuts stones and stacks them: wide courses at the foot, single stones at the top. */

/** How a sort of stone is made. `wide`, `deep` and `tall` scale it. */
interface Sort {
  wide: number;
  deep: number;
  tall: number;
  /** From foot to top: corners, reach, height, and how uneven reach and height are. Together no more corners than a block has, so no sort turns slower. */
  rings: readonly (readonly [corners: number, reach: number, height: number, wobble: number, uneven: number])[];
  /** How round the corners are, from sharp to a curve. */
  chip: number;
  /** Lines along the near side of the top: of how many edges at most, and how far down towards the belly. */
  rims: readonly (readonly [edges: number, sink: number])[];
  /** Lines that run down from the top. */
  seams: number;
  tilt: number;
  /** What breaks the outline: notches or bumps. */
  edge?: "notched" | "lumpy";
  /** The open pores of volcanic rock. */
  pits?: number;
}
const ALL = 9;
export const SORTS = {
  slab: { wide: 1.15, deep: 1.06, tall: 0.5, rings: [[5, 0.88, -0.9, 0.07, 0.2], [7, 0.99, -0.1, 0.05, 0.5], [5, 0.87, 0.9, 0.07, 0.2]], chip: 0.2, rims: [[ALL, 0], [3, 0.55]], seams: 1, tilt: 0.1 },
  block: { wide: 1, deep: 1, tall: 1, rings: [[5, 0.78, -0.92, 0.08, 0.16], [7, 0.98, -0.05, 0.07, 0.5], [5, 0.74, 0.88, 0.1, 0.26]], chip: 0.24, rims: [[ALL, 0]], seams: 3, tilt: 0.2 },
  wedge: { wide: 1.04, deep: 1, tall: 0.92, rings: [[5, 0.84, -0.92, 0.08, 0.16], [6, 0.98, -0.3, 0.07, 0.3], [4, 0.74, 0.8, 0.14, 0.3]], chip: 0.16, rims: [[ALL, 0]], seams: 2, tilt: 0.75 },
  boulder: { wide: 0.9, deep: 0.98, tall: 1.05, rings: [[5, 0.66, -0.92, 0.04, 0.08], [7, 1, -0.05, 0.035, 0.2], [5, 0.66, 0.9, 0.04, 0.1]], chip: 0.46, rims: [[3, 0.4]], seams: 0, tilt: 0.12 },
  crag: { wide: 0.88, deep: 0.92, tall: 1.09, rings: [[5, 0.82, -0.92, 0.1, 0.2], [6, 0.96, -0.15, 0.17, 0.9], [4, 0.5, 0.8, 0.3, 0.6]], chip: 0.07, rims: [[ALL, 0]], seams: 4, tilt: 0.25, edge: "notched" },
  slate: { wide: 1.4, deep: 0.84, tall: 0.24, rings: [[5, 0.93, -0.9, 0.09, 0.15], [7, 0.99, 0, 0.08, 0.3], [5, 0.92, 0.9, 0.09, 0.15]], chip: 0.06, rims: [[ALL, 0], [4, 0.5]], seams: 0, tilt: 0.05 },
  lava: { wide: 1, deep: 1, tall: 1.03, rings: [[5, 0.72, -0.92, 0.1, 0.2], [7, 0.98, -0.1, 0.1, 0.5], [5, 0.72, 0.76, 0.12, 0.4]], chip: 0.42, rims: [], seams: 0, tilt: 0.2, edge: "lumpy", pits: 26 },
  cobble: { wide: 1, deep: 0.94, tall: 0.76, rings: [[5, 0.7, -0.9, 0.03, 0.05], [7, 1, 0, 0.02, 0.08], [5, 0.7, 0.92, 0.03, 0.05]], chip: 0.5, rims: [], seams: 0, tilt: 0.16 },
} as const satisfies Record<string, Sort>;
export type SortName = keyof typeof SORTS;
export const SORT_NAMES = Object.keys(SORTS) as SortName[];
export const sortOf = (name: SortName): Sort => SORTS[name];

export interface CutStone {
  sort: SortName;
  corners: Point3[];
  /** Lines along the top: its corners, and for a line further down the corner of the belly below each. */
  rims: { ring: number[]; below: number[]; edges: number; sink: number }[];
  /** Lines from a top corner towards a corner of the belly, and how far down they run. */
  seams: [top: number, belly: number, length: number][];
  /** Half the width, depth and height. */
  wide: number;
  deep: number;
  tall: number;
  /** How far it is turned about itself. */
  angle: number;
  /** How thick the outline is at each corner, so a pen seems to have drawn it. */
  nib: number[];
}

export interface LaidStone { stone: Stone; cut: CutStone; /** The middle, from the foot of the cairn. */ at: Point3 }
/** A cairn with the most room and height a cairn of so many stones can take. */
export interface StackedCairn { cairn: Cairn; stones: LaidStone[]; height: number; foot: number }

function cutStone(sort: SortName, wide: number, deep: number, tall: number, angle: number, next: Random): CutStone {
  const { rings: made, tilt, rims, seams: seamCount } = sortOf(sort);
  const raw: Point3[] = [], rings = made.map(([count, reach, height, wobble, uneven]) => {
    const first = raw.length, phase = next() * TAU;
    for (let i = 0; i < count; i += 1) {
      const turn = phase + ((i + (next() - 0.5) * 0.55) / count) * TAU, out = reach * (1 - wobble + next() * wobble * 2);
      raw.push([Math.cos(turn) * wide * out, Math.sin(turn) * deep * out, (height + (next() - 0.5) * uneven) * tall]);
    }
    return Array.from({ length: count }, (_, i) => first + i);
  });
  const cos = Math.cos(angle), sin = Math.sin(angle), slope = (tilt * tall) / wide;
  const leanX = (next() < 0.5 ? -1 : 1) * slope * (0.4 + next() * 0.6), leanY = (next() - 0.5) * slope;
  // Only the upper side of a wedge leans; other stones lean as a whole.
  const leaning = raw.map(([x, y, z]) => z + (z <= 0 && tilt > 0.5 ? 0 : x * leanX + y * leanY)), low = Math.min(...leaning), high = Math.max(...leaning);
  // Every stone is exactly as high as it is stacked, so it touches what lies under it and carries what lies on it.
  const corners = raw.map(([x, y], i): Point3 => [x * cos - y * sin, x * sin + y * cos, lerp(-tall, tall, (leaning[i]! - low) / (high - low))]);
  const [, belly, rim] = rings as [number[], number[], number[]];
  const below = (top: number) => belly.reduce((best, i) => (distance(corners[top]!, corners[i]!) < distance(corners[top]!, corners[best]!) ? i : best));
  const start = Math.floor(next() * rim.length);
  const seams = Array.from({ length: seamCount }, (_, i): CutStone["seams"][number] => {
    const top = rim[(start + i * 2) % rim.length]!;
    return [top, below(top), 0.5 + next() * 0.5];
  });
  return {
    sort, corners, seams, wide, deep, tall, angle,
    rims: rims.map(([edges, sink]) => ({ ring: rim, below: sink ? rim.map(below) : rim, edges, sink })),
    nib: Array.from({ length: 11 }, () => 0.65 + next() * 0.7),
  };
}

/** A pore: a small ring lying on the rock, and the way it faces. */
export interface Pit { faces: Point3; ring: Point3[]; /** A large one is open, a small one is a dot of ink. */ isOpen: boolean }
const pitted = new WeakMap<CutStone, Pit[]>();
/** The pores of a stone. They are only made once somebody is near enough to see them. */
export function pitsOf(cut: CutStone): Pit[] {
  const count = sortOf(cut.sort).pits ?? 0, known = pitted.get(cut);
  if (known) return known;
  const { wide, deep, tall, angle } = cut, next = random(hash(cut.nib.join(" "))), cos = Math.cos(angle), sin = Math.sin(angle);
  const turned = ([x, y, z]: Point3): Point3 => [x * cos - y * sin, x * sin + y * cos, z];
  const pits = Array.from({ length: count }, (_, i): Pit => {
    // Around the stone in a spiral, so that they lie evenly and never in rows.
    const up = ((i + 0.5) / count) * 1.5 - 0.6, turn = i * 2.4 + next() * 0.9, flat = Math.sqrt(Math.max(0, 1 - up * up)), c = Math.cos(turn), s = Math.sin(turn);
    const size = next() * next(), radius = ((wide + deep + tall) / 3) * (0.055 + size * 0.2), at: Point3 = [c * flat * wide * 0.84, s * flat * deep * 0.84, up * tall * 0.84];
    return {
      faces: turned([c * flat, s * flat, up]), isOpen: size > 0.12,
      ring: Array.from({ length: 8 }, (_, j) => {
        const w = (j / 7) * TAU, reach = j % 7 ? radius * (0.85 + 0.1 * ((j * 5 + i) % 4)) : radius, along = Math.cos(w) * reach, rise = Math.sin(w) * reach;
        return turned([at[0] - s * along - up * c * rise, at[1] + c * along - up * s * rise, at[2] + flat * rise]);
      }),
    };
  });
  pitted.set(cut, pits);
  return pits;
}

/** How many stones each course has, from the foot up. */
export function courses(count: number): number[] {
  if (count <= 6) return Array<number>(count).fill(1);
  const rows = [1, 1, 1];
  let sum = 3;
  for (let row = 3; sum + row <= count; row += 1) { rows.push(row); sum += row; }
  for (let i = rows.length - 1; sum < count; i = i > 3 ? i - 1 : rows.length - 1) { rows[i]! += 1; sum += 1; }
  return rows.reverse();
}

const singleWidth = (above: number) => 6.4 + above * 1.75, courseWidth = (above: number) => 7.5 + above * 0.17;
/** Half the height a stone of a course has on average, and by how much it differs. */
const halfHeight = (above: number, single: boolean) => (single ? 4.1 + above * 0.42 : 4.5 + above * 0.1);
const UNEVEN = 0.15, WIDEST = 1.22, SHIFT = 0.25;
/** How much of its own height a stone adds: it settles a little into what it lies on. */
const SETTLED = 0.97;
/** The radius of a ring of stones with these half widths together. */
const ringOf = (around: number) => (around * 2 * 0.92) / TAU, ringRadius = (count: number, width: number) => ringOf(count * width);

/** How far a stone reaches from its middle in a direction, and how much of that two stones share at least when one lies on the other. */
const reachOf = ({ wide, deep, angle }: CutStone, way: number) => Math.hypot(wide * Math.cos(way - angle), deep * Math.sin(way - angle)), UPON = 0.8;
/** How high a stone is at its edge, as a share of its height above its middle. */
const EDGE = 0.3;

/** The room a cairn needs. It follows from the number of stones alone, so other stones change nothing around them. */
export function roomFor(count: number): { foot: number; height: number } {
  const rows = courses(count), above = rows.length - 1, lowest = rows[0]!;
  return {
    foot: lowest === 1 ? singleWidth(above) * (WIDEST + SHIFT / 2) : ringRadius(lowest, courseWidth(above)) * 1.05 + courseWidth(above) * 1.3,
    height: rows.reduce((sum, stones, row) => sum + 2 * halfHeight(above - row, stones === 1) * (1 + UNEVEN), 0),
  };
}

/** Each cairn has one main sort, and a few of the others. */
function sorter(next: Random): (single: boolean, isEnd: boolean, by?: Random) => SortName {
  const shares = SORT_NAMES.map(() => 0.14 + next() ** 3), main = Math.floor(next() * SORT_NAMES.length);
  shares[main]! += 1.5;
  let last: SortName | null = null;
  const pick = (single: boolean, isEnd: boolean, by: Random): SortName => {
    // Flat stones lie well on their own; a crag stands best at the foot or on top.
    const weights = shares.map((share, i) => share * (SORT_NAMES[i] === "slab" || SORT_NAMES[i] === "slate" ? (single ? 1.5 : 1) : SORT_NAMES[i] === "crag" ? (isEnd ? 1.3 : 0.8) : 1));
    let left = by() * weights.reduce((a, b) => a + b, 0);
    return SORT_NAMES[weights.findIndex((weight) => (left -= weight) <= 0)] ?? "block";
  };
  return (single, isEnd, by = next) => {
    let sort = pick(single, isEnd, by);
    // Two high stones of one sort on each other look like one.
    for (let round = 0; round < 4 && single && sort === last && sortOf(sort).tall > 0.6 && by() < 0.7; round += 1) sort = pick(single, isEnd, by);
    last = sort;
    return sort;
  };
}

type Place = { cut: CutStone; at: Point3 };
/** The bed is how high the cairn already is, in this many directions around it. */
const AROUND = 24;
/** How far a stone has to reach over the one that carries it, and how far it may be lifted above what it needs, as shares of its own half size. */
const HOLD = 0.5, LIFT = 0.12;

/** Where the next stone comes to lie. A course lies on the one below and never on its own stones, so the two are kept apart while it is laid. A deep bed counts the stones of all courses below. */
function makeBed(places: readonly Place[], isDeep = false) {
  let below = Array<number>(AROUND).fill(0), bed = [...below];
  // Among stones of very different sizes a thin one often meets only the belly of a high one, halfway up.
  const edge = isDeep ? 0 : EDGE;
  /** What a stone can lie on: its first stone, and the first one after it. */
  let from = 0, lower = 0;
  const under = (angle: number, part: number) => {
    const steps = Math.max(1, Math.round((part / TAU) * AROUND)), first = Math.round((angle / TAU) * AROUND - steps / 2);
    return Array.from({ length: steps }, (_, i) => (((first + i) % AROUND) + AROUND) % AROUND);
  };
  /** How far a stone reaches over one of the course below, and how far that one reaches itself. */
  const shareWith = ({ cut: other, at }: Place, cut: CutStone, x: number, y: number) => {
    const dx = at[0] - x, dy = at[1] - y, way = Math.atan2(dy, dx), own = reachOf(other, way);
    return { own, shared: (own + reachOf(cut, way)) * UPON - Math.hypot(dx, dy) };
  };
  /** Whether two stones are too far apart to share this much, however they are turned. Most are, and this is quick to tell. */
  const isPast = ({ cut: other, at }: Place, cut: CutStone, x: number, y: number, least: number) => (Math.max(other.wide, other.deep) + Math.max(cut.wide, cut.deep)) * UPON - Math.hypot(at[0] - x, at[1] - y) <= least;
  const evenAt = (angle: number, part: number) => { const steps = under(angle, part); return steps.reduce((sum, i) => sum + below[i]!, 0) / steps.length; };
  return {
    /** How high the courses below are there, on average. */
    evenAt,
    /** The height a stone comes to lie at on the course below. */
    levelOf(angle: number, part: number, cut: CutStone, x: number, y: number): number {
      // It evens out the steps under it, but rests on the highest stone there: a thin one neither cuts through that nor floats above it.
      let highest = lower ? -Infinity : 0;
      for (let i = from; i < lower; i += 1) {
        if (isPast(places[i]!, cut, x, y, 0)) continue;
        const { own, shared } = shareWith(places[i]!, cut, x, y), { cut: other, at } = places[i]!;
        // Near its edge a stone is lower than in its middle, so one that only meets the edge lies deeper.
        if (shared > 0) highest = Math.max(highest, at[2] + other.tall * (2 * SETTLED - 1) * Math.min(1, edge + (shared / own) * (1 - edge) * 2));
      }
      const even = evenAt(angle, part);
      return highest < 0 ? even : clamp(even, highest - 0.5 * cut.tall, highest);
    },
    lay(angle: number, part: number, cut: CutStone, level: number): void {
      for (const i of under(angle, part)) bed[i] = level + 2 * cut.tall * SETTLED;
    },
    /** A stone over a hole moves to the nearest stone below until it lies on that. */
    onto(cut: CutStone, x: number, y: number): [x: number, y: number] {
      let most = -Infinity, nearest: Place | undefined;
      for (let i = from; i < lower; i += 1) if (!isPast(places[i]!, cut, x, y, most)) { const { shared } = shareWith(places[i]!, cut, x, y); if (shared > most) { most = shared; nearest = places[i]; } }
      const wanted = HOLD * Math.min(cut.deep, nearest?.cut.deep ?? 0);
      if (!nearest || most >= wanted) return [x, y];
      const dx = nearest.at[0] - x, dy = nearest.at[1] - y, away = Math.hypot(dx, dy), by = Math.min(1, (wanted - most) / (away || 1));
      return [x + dx * by, y + dy * by];
    },
    /** The next course bridges the steps in this one. */
    nextCourse() {
      if (!isDeep) from = lower;
      lower = places.length;
      below = bed.map((level, i) => (bed[(i + AROUND - 1) % AROUND]! + 2 * level + bed[(i + 1) % AROUND]!) / 4);
      bed = [...below];
    },
  };
}

/** How far out a stone lies. A long corner never reaches past the room of the cairn: the stone moves in until it fits however it is turned. */
function inRoom({ corners }: CutStone, angle: number, wanted: number, foot: number): number {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  if (!corners.some(([a, b]) => Math.hypot(wanted * cos + a, wanted * sin + b) > foot)) return wanted;
  return Math.sign(wanted) * Math.max(0, foot - Math.max(...corners.map(([a, b]) => Math.hypot(a, b))));
}

export function stack(cairn: Cairn, salt: string): StackedCairn {
  const key = cairn.id + salt, next = random(hash(key)), rows = courses(cairn.stones.length), room = roomFor(cairn.stones.length), places: Place[] = [], sortFor = sorter(next), bed = makeBed(places);
  rows.forEach((count, row) => {
    const above = rows.length - 1 - row, single = count === 1, width = single ? singleWidth(above) : courseWidth(above);
    const radius = single ? 0 : ringRadius(count, width);
    const made = Array.from({ length: count }, () => { const sort = sortFor(single, !row || !above); return { sort, share: sortOf(sort).wide * (0.82 + next() * 0.4) }; }), all = made.reduce((sum, { share }) => sum + share, 0);
    let turn = next() * TAU;
    for (const { sort, share } of made) {
      const { wide: broad, deep: thick, tall } = sortOf(sort);
      const part = (share / all) * TAU, angle = turn + part / 2, own = random(hash(key + places.length));
      turn += part;
      const wide = single ? width * Math.min(WIDEST, share) : Math.max(4.5, part * radius * 0.55);
      const deep = single ? wide * (0.74 + own() * 0.2) * clamp(thick / broad, 0.62, 1) : width * thick * (0.78 + own() * 0.2);
      // Uneven stones make uneven courses, so no two stones of a cairn lie equally high.
      const half = halfHeight(above, single) * (tall + (own() * 2 - 1) * Math.min(tall * UNEVEN, 1 + UNEVEN - tall));
      const wanted = single ? (own() - 0.5) * width * SHIFT : radius * (0.95 + own() * 0.1);
      const cut = cutStone(sort, wide, deep, half, single ? own() * TAU : angle + Math.PI / 2, own);
      const out = inRoom(cut, angle, wanted, room.foot), x = Math.cos(angle) * out, y = Math.sin(angle) * out;
      const level = bed.levelOf(angle, part, cut, x, y);
      bed.lay(angle, part, cut, level);
      places.push({ cut, at: [x, y, level + half] });
    }
    bed.nextCourse();
  });
  // Stories take their places from the lowest stone up, so each lies higher than what it needs.
  places.sort((a, b) => a.at[2] - b.at[2]);
  return { cairn, stones: cairn.stones.map((stone, i) => ({ stone, ...places[i]! })), ...room };
}

/* ---- a project with sizes: a stone is as big as its story, wherever it lies ---- */

/** Half the width of a block of size 3. */
const MIDDLE = 6.4;
/** How much longer, wider and higher a stone is for its story's size, as a leaf in the forest: by area, size 5 is eight times size 1. A missing size takes the room of a 3. */
const growthOf = ({ size }: Stone) => 2 ** (((size ?? 3) - 3) * 3 / 8);
/** Half the width of the widest stone, and the room it needs even on its own: as far as a passing trail keeps from a loose stone. */
const BROADEST = 11.9, LEAST_FOOT = 12.9;

/** Half the width, depth and height. Stones of one size cover the same area from a usual angle, whatever their sort. */
function measure(sort: SortName, growth: number, own: Random): [wide: number, deep: number, tall: number] {
  const made = sortOf(sort), wide = made.wide * (0.94 + own() * 0.12), deep = made.deep * (0.84 + own() * 0.14), tall = 0.62 * made.tall * (0.92 + own() * 0.16);
  const by = MIDDLE * growth * Math.sqrt(0.686 / (wide * Math.hypot(deep * 0.453, tall * 0.89)));
  if (wide * by <= BROADEST) return [wide * by, deep * by, tall * by];
  // A wider one would lie over the trail that passes a loose stone, so it is higher instead.
  return [BROADEST, deep * by, Math.sqrt((MIDDLE ** 2 * growth ** 2 * 0.686 / BROADEST) ** 2 - (deep * by * 0.453) ** 2) / 0.89];
}

/** How much a course holds, measured in stones of size 3, when this much is left: each course has room for two more than the one above, up to the last three. */
const roomIn = (left: number) => Math.max(3, 2 * Math.sqrt(Math.max(0, left - 2)) - 1);

/** Pauses after each course, because one cairn can hold a whole project. */
export function* laySized(cairn: Cairn, salt: string): Generator<void, StackedCairn> {
  const key = cairn.id + salt, next = random(hash(key)), sortFor = sorter(next), places: Place[] = [], bed = makeBed(places, true);
  // The land is made for the number of stones alone, so that no size moves it. A few big stones reach a little past that room.
  const room = roomFor(cairn.stones.length), foot = Math.max(LEAST_FOOT, room.foot), left = [...cairn.stones], laid = new Map<number, Place>();
  const lowerThan = ({ index }: Stone) => cairn.needs?.get(index) ?? [];
  /** The sort belongs to the story, so that neither its status nor another story's size changes it. */
  const made = new Map(left.map((stone) => {
    const own = random(hash(key + stone.id)), growth = growthOf(stone), dealt = sortFor(false, false, own);
    // A slate of size 5 would be wider than a cairn of a few stones, so it is a slab.
    const sort = stone.size === 5 && dealt === "slate" ? "slab" : dealt;
    return [stone.index, { sort, half: measure(sort, growth, own), seed: hash(key + stone.id + "cut") }] as const;
  }));
  const of = (stone: Stone) => made.get(stone.index)!;

  /** The middle of a stone has to lie higher than this. */
  const floorOf = (stone: Stone) => Math.max(0, ...lowerThan(stone).map((needed) => laid.get(needed)!.at[2] + 0.02));
  /** The stories that can be next. An unfinished one never goes ahead of a finished one that waits. */
  const ready = (): Stone[] => {
    const firstDone = left.findIndex(({ done }) => done), next = firstDone < 0 ? left : left.filter(({ done }, i) => done || i < firstDone);
    return next.filter((stone) => lowerThan(stone).every((needed) => laid.has(needed)));
  };
  /** Lays a stone if it lies high enough there. One that has to be lifted much would lie on nothing. */
  const lay = (stone: Stone, angle: number, part: number, far: number, isForced = false): boolean => {
    const { sort, half: [wide, deep, tall], seed } = of(stone), own = random(seed), about = own() * TAU, cut = cutStone(sort, wide, deep, tall, far ? angle + Math.PI / 2 : about, own);
    const spot = (way: number, wanted: number) => { const out = inRoom(cut, way, wanted, foot); return bed.onto(cut, Math.cos(way) * out, Math.sin(way) * out); };
    let [x, y] = spot(angle, far ? far * (0.95 + own() * 0.1) : (own() - 0.5) * wide * SHIFT), level = bed.levelOf(angle, part, cut, x, y);
    const least = floorOf(stone) - tall;
    if (least - level > LIFT * tall) {
      if (!isForced) return false;
      // Then it lies on the highest stone it needs.
      const { at } = lowerThan(stone).map((needed) => laid.get(needed)!).reduce((high, one) => (one.at[2] > high.at[2] ? one : high));
      angle = Math.atan2(at[1], at[0]);
      [x, y] = spot(angle, Math.hypot(at[0], at[1]));
      level = bed.levelOf(angle, part, cut, x, y);
    }
    level = Math.max(level, least);
    bed.lay(angle, part, cut, level);
    const place: Place = { cut, at: [x, y, level + tall] };
    places.push(place);
    laid.set(stone.index, place);
    left.splice(left.indexOf(stone), 1);
    return true;
  };
  /** Lays a ring with room for this much. Each story takes the lowest free place that is high enough; gaps are left to the next course. */
  const layRing = (amount: number): void => {
    const ring = amount * MIDDLE, far = ringOf(ring), start = next() * TAU, count = left.length, gaps: [from: number, to: number][] = [[0, TAU]];
    const partOf = (stone: Stone) => Math.min(TAU, (of(stone).half[0] / ring) * TAU);
    const layOne = (): boolean => ready().some((stone) => {
      if (left.length <= 3) return false;
      const part = partOf(stone), { half: [, , tall] } = of(stone), least = floorOf(stone) - tall * (1 + LIFT);
      let best: { gap: number; from: number } | null = null, lowest = Infinity;
      gaps.forEach(([from, to], gap) => {
        const room = to - part - from;
        if (room < -1e-9) return;
        // Beside the stones that lie there first, so that no small gaps are left.
        for (const place of [from, from + room, ...Array.from({ length: Math.floor((room / TAU) * AROUND) }, (_, i) => from + ((i + 1) / AROUND) * TAU)]) {
          const level = bed.evenAt(start + place + part / 2, part);
          if (level < lowest - 0.01 && level >= least) { best = { gap, from: place }; lowest = level; }
        }
      });
      if (!best) return false;
      const { gap, from } = best as { gap: number; from: number }, [begin, end] = gaps[gap]!;
      if (!lay(stone, start + from + part / 2, part, far)) return false;
      // Beside the first stone the rest of the ring is one gap.
      if (end - begin === TAU) gaps.splice(0, 1, [from + part, from + TAU]);
      else gaps.splice(gap, 1, [begin, from], [from + part, end]);
      return true;
    });
    while (layOne()) { /* Until the ring is full, or nothing more fits. */ }
    if (left.length === count) { const [first] = ready(); lay(first!, start, partOf(first!), far, true); }
    bed.nextCourse();
  };
  if (left.length > 6) for (let amount = Infinity; left.length > 3;) {
    // Planned anew each time, because a course may get fewer stones than it has room for. None is wider than the one below.
    amount = Math.min(amount, roomIn(left.reduce((sum, stone) => sum + growthOf(stone), 0)));
    layRing(amount);
    yield;
  }
  while (left.length) { lay(ready()[0]!, 0, TAU, 0, true); bed.nextCourse(); }
  return { cairn, stones: cairn.stones.map((stone) => ({ stone, ...laid.get(stone.index)! })), foot: room.foot, height: Math.max(room.height, ...places.map(({ cut, at }) => at[2] + cut.tall)) };
}

export const stackSized = (cairn: Cairn, salt: string): StackedCairn => finish(laySized(cairn, salt));
