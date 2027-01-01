import { clamp, hash, lerp, random, TAU, type Random } from "../forest/numbers";
import { FORM_NAMES, FORMS, type FormName } from "./forms";
import { isCovered, KINDS, reachOf, roomOf, wear } from "./stones";
import { RIM_STEPS, type Formation, type GardenModel, type Island, type Layout, type PlacedIsland, type PlacedStone, type Point, type Seeds, type Stone } from "./types";

/**
 * Where everything lies, without any drawing. The bed is equally large in every window, so the same seeds and the same
 * project always give the same garden.
 */

const WIDTH = 1236, HEIGHT = 726;
/** Distance between furrows: crowded gardens are raked finer. */
const gapFor = (islands: number) => (islands > 20 ? 4.7 : islands > 12 ? 5.8 : 7.6);
/** Islands look at every fifth degree for a neighbour. */
const LOOKS = 72;
/** Bare bed between two stones, in stone units. */
const APART = 0.07;
const MOST_RINGS = 7;

/** A stone before its island has a place: in units of a middling stone's reach. */
interface Loose { stone: Stone; formation: string | null; x: number; y: number; r: number; turn: number; outline: Point[]; breadth: number; kind: PlacedStone["kind"]; tint: number; seed: number }

/** What decides where an island can lie. */
interface Outer {
  island: Island;
  /** How far it reaches in each of LOOKS directions, and at most. */
  reaches: number[];
  radius: number;
}

interface Draft extends Outer { stones: Loose[]; rings: number; rims: number[][] }

const at = <T>(list: T[], index: number): T => list[((index % list.length) + list.length) % list.length]!;

/** Distance from an island's middle to one of its lines: 0 is the shore, then each raked ring. */
export function rimAt(island: Pick<PlacedIsland, "rims">, angle: number, ring: number): number {
  const rim = island.rims[ring]!, place = (angle / TAU) * RIM_STEPS, before = Math.floor(place);
  return lerp(at(rim, before), at(rim, before + 1), place - before);
}

export const ringsOf = (island: Island) => Math.min(MOST_RINGS, 2 + island.neededBy);

/** What a story needs is set before it; after that finished stories go first, and waiting ones last. */
export function buildingOrder(stones: Stone[], wanted: (stone: Stone) => number): Stone[] {
  const rank = (stone: Stone) => (stone.state === "done" ? 0 : stone.state === "open" ? 1 : 2);
  const sorted = [...stones].sort((a, b) => rank(a) - rank(b) || wanted(b) - wanted(a));
  const here = new Map(stones.map((stone) => [stone.index, stone])), set = new Set<number>(), order: Stone[] = [];
  const inPlay = new Set<number>();
  for (const first of sorted) {
    // Walks down to what is needed first. A circle of needs is entered once and closes by itself.
    const path = [first];
    while (path.length) {
      const stone = path.at(-1)!;
      if (set.has(stone.index)) { path.pop(); continue; }
      inPlay.add(stone.index);
      const next = stone.needs.map((index) => here.get(index)).filter((needed) => needed && !set.has(needed.index) && !inPlay.has(needed.index)) as Stone[];
      if (next.length) { path.push(next.sort((a, b) => rank(a) - rank(b) || wanted(b) - wanted(a))[0]!); continue; }
      set.add(stone.index);
      order.push(stone);
      path.pop();
    }
  }
  return order;
}

/** Nudges stones apart until none overlap. Only stones in neighbouring cells can meet. */
function* separate(stones: { x: number; y: number; r: number }[]): Generator<void, void> {
  const cell = 2 * Math.max(...stones.map((stone) => stone.r)) + APART;
  for (let round = 0; round < 600; round += 1) {
    let worst = 0;
    const cells = new Map<string, typeof stones>();
    for (const stone of stones) {
      const column = Math.floor(stone.x / cell), row = Math.floor(stone.y / cell);
      for (let a = -1; a < 2; a += 1) {
        for (let b = -1; b < 2; b += 1) {
          for (const other of cells.get(`${column + a} ${row + b}`) ?? []) {
            const dx = stone.x - other.x || 0.001, dy = stone.y - other.y, away = Math.hypot(dx, dy), over = stone.r + other.r + APART - away;
            if (over <= 0) continue;
            worst = Math.max(worst, over);
            // A little more than needed, so that a crowd settles.
            const push = (over / away) * 0.52;
            other.x -= dx * push; other.y -= dy * push;
            stone.x += dx * push; stone.y += dy * push;
          }
        }
      }
      const key = `${column} ${row}`, near = cells.get(key);
      if (near) near.push(stone);
      else cells.set(key, [stone]);
    }
    yield;
    if (worst < APART * 0.6) return;
  }
}

/** One formation, about its own middle. A shape is not repeated on an island while another still fits. */
export function* setFormation(formation: Formation, scope: string, wanted: (stone: Stone) => number, used: Set<FormName>): Generator<void, Loose[]> {
  const next = random(hash(scope + formation.id)), order = buildingOrder(formation.stones, wanted), count = order.length;
  const fitting = FORM_NAMES.filter((name) => FORMS[name].fits(count)), unused = fitting.filter((name) => !used.has(name));
  const choices = unused.length ? unused : fitting, name = choices[Math.floor(next() * choices.length)]!;
  used.add(name);

  const main = at([...KINDS], Math.floor(next() * KINDS.length)), second = at([...KINDS], Math.floor(next() * KINDS.length));
  // Each stone's look comes from its story's id alone, so neither a status nor a size changes it.
  const looks = order.map((stone) => {
    const own = random(hash(scope + stone.id)), sort = own(), odd = own();
    return {
      ...wear(own), tint: Math.floor(own() * 3), seed: Math.floor(own() * 1e9), sway: own() - 0.5,
      kind: sort < 0.68 ? main : sort < 0.88 ? second : KINDS[Math.floor(odd * KINDS.length)]!,
    };
  });
  const reaches = order.map((stone, i) => reachOf(stone.size, looks[i]!.outline));
  const places = FORMS[name].places(reaches, next), turn = next() * TAU, cos = Math.cos(turn), sin = Math.sin(turn);
  const free = name === "sunflower" || name === "group" ? 1.4 : 0.3;
  const stones = order.map((stone, i): Loose => {
    const [x, y, facing] = places[i]!, { sway, ...look } = looks[i]!;
    return { stone, formation: formation.title, ...look, x: x * cos - y * sin, y: x * sin + y * cos, r: reaches[i]!, turn: facing + turn + sway * free };
  });
  yield* separate(stones);
  return stones;
}

/** Slides each formation in until its nearest stone all but touches the ones already there, then centres them all. */
function* nest(formations: Loose[][], next: Random): Generator<void, Loose[]> {
  const DIRECTIONS = 28, ROOM = 1.5, set: Loose[] = [];
  for (const stones of formations) {
    if (set.length) {
      let best = { cost: Infinity, x: 0, y: 0 };
      const first = next() * TAU;
      for (let k = 0; k < DIRECTIONS; k += 1) {
        const angle = first + (k / DIRECTIONS) * TAU, dx = Math.cos(angle), dy = Math.sin(angle);
        let away = 0;
        for (const there of set) {
          for (const stone of stones) {
            const x = stone.x - there.x, y = stone.y - there.y, room = there.r + stone.r + ROOM, ahead = x * dx + y * dy;
            const inside = ahead * ahead - (x * x + y * y - room * room);
            if (inside > 0) away = Math.max(away, Math.sqrt(inside) - ahead);
          }
        }
        const cost = away * (1 + next() * 0.12);
        if (cost < best.cost) best = { cost, x: dx * away, y: dy * away };
        yield;
      }
      for (const stone of stones) { stone.x += best.x; stone.y += best.y; }
    }
    set.push(...stones);
  }
  const middle = (axis: "x" | "y") => (Math.min(...set.map((stone) => stone[axis] - stone.r)) + Math.max(...set.map((stone) => stone[axis] + stone.r))) / 2;
  const x = middle("x"), y = middle("y");
  for (const stone of set) { stone.x -= x; stone.y -= y; }
  return set;
}

/** Averages a closed line with its neighbours. */
const soften = (rim: number[], reach: number) => rim.map((_, i) => {
  let sum = 0, weights = 0;
  for (let step = -reach; step <= reach; step += 1) {
    const weight = 1 - Math.abs(step) / (reach + 1);
    sum += at(rim, i + step) * weight;
    weights += weight;
  }
  return sum / weights;
});

/** The shore follows the stones, and each ring is raked one tine further out. */
function drawShore(draft: Draft, scale: number, gap: number): void {
  const pad = gap * 0.5 + 1 + scale * 0.45;
  let rim = Array.from({ length: RIM_STEPS }, (_, i) => {
    const angle = (i / RIM_STEPS) * TAU, dx = Math.cos(angle), dy = Math.sin(angle);
    let far = 0;
    for (const stone of draft.stones) {
      const x = stone.x * scale, y = stone.y * scale, room = stone.r * scale + pad, ahead = x * dx + y * dy;
      const inside = ahead * ahead - (x * x + y * y - room * room);
      if (inside > 0) far = Math.max(far, ahead + Math.sqrt(inside));
    }
    return far;
  });
  const widest = Math.max(...rim), hug = rim;
  rim = rim.map((reach) => Math.max(reach, widest * 0.3));
  // No sudden steps: a rake cannot follow them.
  for (let round = 0; round < 2; round += 1) {
    for (let i = 0; i < 2 * RIM_STEPS; i += 1) rim[i % RIM_STEPS] = Math.max(rim[i % RIM_STEPS]!, at(rim, i - 1) * 0.955);
    for (let i = 2 * RIM_STEPS; i > 0; i -= 1) rim[i % RIM_STEPS] = Math.max(rim[i % RIM_STEPS]!, at(rim, i + 1) * 0.955);
  }
  rim = soften(rim, 5).map((reach, i) => Math.max(reach, hug[i]! - pad * 0.6));
  draft.rims = [rim];
  for (let ring = 0; ring < draft.rings; ring += 1) {
    const last = draft.rims[ring]!;
    draft.rims.push(soften(last.map((reach, i) => {
      // Where the line runs outwards, one tine's width is a longer step from the middle.
      const slope = (at(last, i + 1) - at(last, i - 1)) / ((2 * TAU) / RIM_STEPS) / reach;
      return reach + gap * Math.min(2, Math.hypot(1, slope));
    }), 2));
  }
  const edge = draft.rims.at(-1)!;
  draft.radius = Math.max(...edge);
  draft.reaches = Array.from({ length: LOOKS }, (_, look) => {
    let far = 0;
    for (let step = -RIM_STEPS / 4; step <= RIM_STEPS / 4; step += 1) {
      far = Math.max(far, at(edge, (look * RIM_STEPS) / LOOKS + step) * Math.cos((step / RIM_STEPS) * TAU));
    }
    return far;
  });
}

const reachTowards = (draft: Outer, angle: number) => at(draft.reaches, Math.round((angle / TAU) * LOOKS));
/** Free bed between two islands: less than nothing when they touch. */
function between(a: Outer, b: Outer, [ax, ay]: Point, [bx, by]: Point): number {
  const away = Math.hypot(bx - ax, by - ay);
  if (away > a.radius + b.radius + 20) return away - a.radius - b.radius;
  const angle = Math.atan2(by - ay, bx - ax);
  return away - reachTowards(a, angle) - reachTowards(b, angle + Math.PI);
}

export interface Arrangement { places: Point[]; score: number }

/** Each island starts at the roomiest of a few random places, the largest island first. */
function scatter(drafts: Outer[], margin: number, next: Random): Point[] {
  const places: Point[] = [], bySize = drafts.map((_, i) => i).sort((a, b) => drafts[b]!.radius - drafts[a]!.radius);
  const set: number[] = [];
  for (const i of bySize) {
    const { radius } = drafts[i]!, inset = margin + radius * 0.8;
    let best = { room: -Infinity, place: [WIDTH / 2, HEIGHT / 2] as Point };
    for (let choice = 0; choice < (drafts.length > 6 ? 7 : 2); choice += 1) {
      const place: Point = [lerp(inset, WIDTH - inset, next()), lerp(inset, HEIGHT - inset, next())];
      const room = Math.min(1e9, ...set.map((j) => Math.hypot(place[0] - places[j]![0], place[1] - places[j]![1]) - drafts[j]!.radius - radius));
      if (room > best.room) best = { room, place };
    }
    places[i] = best.place;
    set.push(i);
  }
  return places;
}

/** More is better: one large quiet space, needs near each other, no rows and nothing in the dead centre. */
function judge(drafts: Outer[], places: Point[]): number {
  const diagonal = Math.hypot(WIDTH, HEIGHT);
  let quiet = 0;
  for (let row = 1; row < 14; row += 1) {
    for (let column = 1; column < 24; column += 1) {
      const x = (column / 24) * WIDTH, y = (row / 14) * HEIGHT;
      let room = Math.min(x, y, WIDTH - x, HEIGHT - y) + 40;
      for (let i = 0; i < drafts.length && room > quiet; i += 1) room = Math.min(room, Math.hypot(x - places[i]![0], y - places[i]![1]) - drafts[i]!.radius * 0.9);
      quiet = Math.max(quiet, room);
    }
  }
  let far = 0, links = 0, rows = 0, centred = 0;
  drafts.forEach(({ island, radius }, i) => {
    const [x, y] = places[i]!;
    for (const to of island.needs.keys()) { far += Math.hypot(x - places[to]![0], y - places[to]![1]); links += 1; }
    centred = Math.max(centred, (1 - Math.hypot((x - WIDTH / 2) / WIDTH, (y - HEIGHT / 2) / HEIGHT) / 0.12) * Math.min(1, radius / 90));
    for (let j = 0; j < i; j += 1) rows += Math.max(0, 1 - Math.abs(y - places[j]![1]) / 26) + Math.max(0, 1 - Math.abs(x - places[j]![0]) / 26);
  });
  return (quiet / diagonal) * 3.2 - (links ? (far / links / diagonal) * 1.5 : 0) - (rows / drafts.length) * 0.35 - centred * 0.5;
}

/** Pushes islands apart until none touch, or returns false when there is no room. `places` is changed. */
function* settle(drafts: Outer[], gap: number, places: Point[], gathers: boolean): Generator<void, boolean> {
  const margin = 15 + gap * 2, GATHER = gathers ? 45 : 0;
  const fits = drafts.every((draft) => reachTowards(draft, 0) + reachTowards(draft, Math.PI) <= WIDTH - 2 * margin
    && reachTowards(draft, Math.PI / 2) + reachTowards(draft, -Math.PI / 2) <= HEIGHT - 2 * margin);
  if (!fits) return false;
  for (let round = 0; round < 190; round += 1) {
    let worst = 0;
    // At first islands are drawn towards what they need.
    if (round < GATHER) {
      drafts.forEach(({ island }, i) => {
        for (const to of island.needs.keys()) {
          const a = places[i]!, b = places[to]!, dx = (b[0] - a[0]) * 0.012, dy = (b[1] - a[1]) * 0.012;
          a[0] += dx; a[1] += dy;
          b[0] -= dx; b[1] -= dy;
        }
      });
    }
    for (let i = 0; i < drafts.length; i += 1) {
      for (let j = i + 1; j < drafts.length; j += 1) {
        const a = places[i]!, b = places[j]!, room = drafts[i]!.radius + drafts[j]!.radius + gap * 2;
        if (Math.abs(a[0] - b[0]) > room || Math.abs(a[1] - b[1]) > room) continue;
        const over = gap * 1.4 - between(drafts[i]!, drafts[j]!, a, b);
        if (over <= 0) continue;
        worst = Math.max(worst, over);
        const away = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.1, x = ((b[0] - a[0]) / away) * over, y = ((b[1] - a[1]) / away) * over;
        // The smaller island gives way.
        const share = drafts[j]!.radius / (drafts[i]!.radius + drafts[j]!.radius);
        a[0] -= x * share; a[1] -= y * share;
        b[0] += x * (1 - share); b[1] += y * (1 - share);
      }
    }
    drafts.forEach((draft, i) => {
      const place = places[i]!;
      place[0] = clamp(place[0], margin + reachTowards(draft, Math.PI), WIDTH - margin - reachTowards(draft, 0));
      place[1] = clamp(place[1], margin + reachTowards(draft, -Math.PI / 2), HEIGHT - margin - reachTowards(draft, Math.PI / 2));
    });
    yield;
    if (round >= GATHER && worst < 0.4) break;
  }
  return drafts.every((draft, i) => drafts.slice(i + 1).every((other, k) => between(draft, other, places[i]!, places[i + 1 + k]!) >= gap * 0.8));
}

/** One random arrangement, or null when islands would touch or leave the bed. */
function* propose(drafts: Outer[], gap: number, next: Random): Generator<void, Arrangement | null> {
  const places = scatter(drafts, 15 + gap * 2, next);
  return (yield* settle(drafts, gap, places, true)) ? { places, score: judge(drafts, places) } : null;
}

/** The best of the arrangements that came out. */
export const bestOf = (arrangements: (Arrangement | null)[]) =>
  arrangements.reduce((best, one) => (one && (!best || one.score > best.score) ? one : best), null);

/** Circles cannot fill a bed: above this share of it a try is a waste of time. */
const isTooFull = (drafts: Outer[]) => drafts.reduce((sum, { reaches }) => sum + reaches.reduce((all, reach) => all + (Math.PI * reach * reach) / LOOKS, 0), 0) > WIDTH * HEIGHT * 0.66;

/** Of an island's circle, the share its stones cover. So low that most outlines fit inside, and few islands have to give way. */
const FILLED = 0.22;

/**
 * Where the islands lie, whatever their formations look like: each counts as a circle with room for its stones and rings.
 * So new formations keep the arrangement.
 */
function* arrange(islands: Island[], scale: number, gap: number, next: Random): Generator<void, Point[]> {
  const rooms = islands.map(({ formations }) => formations.reduce((sum, { stones }) => sum + stones.reduce((all, { size }) => all + roomOf(size), 0), 0));
  for (let attempt = 0; ; attempt += 1) {
    const rings = attempt > 6 ? gap * 0.93 ** (attempt - 6) : gap, size = scale * 0.93 ** attempt;
    const circles = islands.map((island, i): Outer => {
      const radius = Math.sqrt(rooms[i]! / FILLED) * size + rings * (ringsOf(island) + 0.5);
      return { island, radius, reaches: Array<number>(LOOKS).fill(radius) };
    });
    if (isTooFull(circles)) continue;
    const all: (Arrangement | null)[] = [];
    for (let i = 0; i < Math.round(clamp(900 / islands.length, 6, 60)); i += 1) all.push(yield* propose(circles, rings, next));
    const best = bestOf(all);
    if (best) return best.places;
  }
}

export function* layOut(model: GardenModel, seeds: Seeds): Generator<void, Layout> {
  const { project, islands, sized, neededBy } = model;
  let gap = gapFor(islands.length);
  const empty: Layout = { width: WIDTH, height: HEIGHT, gap, islands: [], stones: new Map() };
  if (!islands.length) return empty;

  const wanted = (stone: Stone) => neededBy.get(stone.index)?.length ?? 0;
  const drafts: Draft[] = [];
  for (const island of islands) {
    const scope = `${island.id} ${seeds.formations} ${project} `, used = new Set<FormName>(), formations: Loose[][] = [];
    // The largest formation is set first and the others gather round it.
    for (const formation of [...island.formations].sort((a, b) => b.stones.length - a.stones.length)) formations.push(yield* setFormation(formation, scope, wanted, used));
    drafts.push({ island, stones: yield* nest(formations, random(hash(`${scope}nest`))), rings: ringsOf(island), rims: [], reaches: [], radius: 0 });
  }

  const covered = islands.reduce((sum, { formations }) => sum + formations.reduce((all, { stones }) => all + stones.reduce((more, { size }) => more + Math.PI * roomOf(size), 0), 0), 0);
  let scale = Math.min(17, Math.sqrt((WIDTH * HEIGHT * (islands.length > 12 ? 0.17 : 0.2)) / covered));
  const middles = yield* arrange(islands, scale, gap, random(hash(`places ${seeds.garden} ${project}`))), nudge = random(hash(`nudge ${seeds.garden} ${project}`));
  let places: Point[] | null = null;
  for (let attempt = 0; !places; attempt += 1) {
    if (attempt) scale *= 0.93;
    // Rings alone can fill the bed when there are very many islands.
    if (attempt > 6) gap *= 0.93;
    for (const draft of drafts) { drawShore(draft, scale, gap); yield; }
    // The islands stay where they are, and only give way where an outline needs it. A crowd may need a nudge to come loose.
    for (let once = 0; once < 6 && !places && !isTooFull(drafts); once += 1) {
      const tried = middles.map(([x, y]): Point => [x + (nudge() - 0.5) * 16 * once, y + (nudge() - 0.5) * 16 * once]);
      if (yield* settle(drafts, gap, tried, false)) places = tried;
    }
  }

  const placed = drafts.map((draft, place): PlacedIsland => {
    const { island, rims, radius } = draft, [x, y] = places![place]!;
    const stones = draft.stones.map(({ stone, ...loose }): PlacedStone =>
      ({ ...loose, story: stone, island: place, x: x + loose.x * scale, y: y + loose.y * scale, r: loose.r * scale, covered: isCovered(stone, sized) }));
    return { island, x, y, radius, rims, stones, finished: island.done / island.total, rough: Math.sqrt(island.waiting / island.total) };
  });
  return { ...empty, gap, islands: placed, stones: new Map(placed.flatMap(({ stones }) => stones.map((stone) => [stone.story.index, stone] as const))) };
}
