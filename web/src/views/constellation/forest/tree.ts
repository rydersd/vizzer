import { crownAt, HABITS, leafArt, speciesOf, type Kind, type LeafArt } from "./kinds";
import type { Leaf, Tree } from "./model";
import { add, clamp, distance, finish, hash, lerp, mix, random, ROUGHNESS, TAU, unit, type Point, type Point3, type Random } from "./numbers";

/** One tree in three dimensions. z is up and the foot of the trunk is at 0,0,0. */

export interface Limb {
  /** Eleven points from the wood to the tip. */
  path: Point3[];
  width: number;
  /** Width of the wood it grows from, 0 when its joint is not hidden in it. */
  parentWidth: number;
  /** A branch that grows from a limb, not from the trunk. */
  side: boolean;
  /** Only on a willow's strands: the stories that hang on it, and on each other below it, by their place in the page's node list. */
  carries?: number[];
}

export interface DrawnLeaf {
  leaf: Leaf;
  /** Middle of the blade, foot of the stalk, and the twig that carries it: from the wood, over the bend, to the base. */
  at: Point3;
  base: Point3;
  from: Point3;
  bend: Point3;
  direction: Point3;
  turn: number;
  size: number;
  /** Which of its kind's three colours a finished leaf has. */
  shade: 0 | 1 | 2;
  art: LeafArt;
}

export interface GrownTree {
  tree: Tree;
  kind: Kind;
  height: number;
  /** Where the trunk ends. */
  top: number;
  wood: number;
  /** Half the width of the crown, and the room the tree needs on the ground. */
  half: number;
  foot: number;
  trunk: { at: Point3; width: number; weight: number; gap: boolean }[];
  /** Marks on the bark, as angle around the trunk and height. */
  bark: { line: Point[]; weight: number }[];
  limbs: Limb[];
  leaves: DrawnLeaf[];
}

/** A story while its tree grows: the stories it carries, and numbers of its own. */
interface Twig {
  leaf: Leaf;
  children: Twig[];
  random: Random;
}

interface Spot {
  twig: Twig;
  at: Point3;
  home: Point3;
  parent: Spot | null;
  limb: Limb;
  /** How far along the limb it hangs, from 0 to 1. */
  share: number;
  base: Point3;
}

const STEPS = 10;
/** How much longer and wider a leaf is for its story's size. By area, size 5 is eight times size 1, in even steps; size 3 is a leaf without sizes. */
export const growthOf = ({ size }: Leaf) => (size ? 2 ** ((size - 3) * 3 / 8) : 1);
const heightFor = (count: number) => 52 + 37 * Math.sqrt(count);
const load = (twigs: Twig[]): number => twigs.reduce((sum, twig) => sum + 1 + load(twig.children), 0);

const storiesOf = (twigs: Twig[]): number[] => twigs.flatMap(({ leaf, children }) => [leaf.index, ...storiesOf(children)]);

function twigsOf(tree: Tree, salt: string): Twig[] {
  const twigs = new Map(tree.leaves.map((leaf) => [leaf.id, { leaf, children: [], random: random(hash(leaf.id + salt)) } as Twig]));
  const roots: Twig[] = [];
  for (const twig of twigs.values()) {
    const parent = twig.leaf.parent === null ? undefined : twigs.get(twig.leaf.parent);
    (parent ? parent.children : roots).push(twig);
  }
  return roots;
}

/** Shares the twigs out so that every limb carries about as much, the heaviest limb first. */
function shareOut(roots: Twig[], count: number): Twig[][] {
  const limbs = Array.from({ length: count }, () => ({ twigs: [] as Twig[], load: 0 }));
  for (const { twig, size } of roots.map((root) => ({ twig: root, size: load([root]) })).sort((a, b) => b.size - a.size)) {
    const light = limbs.reduce((least, limb) => (least.load <= limb.load ? least : limb));
    light.twigs.push(twig);
    light.load += size;
  }
  return limbs.filter((limb) => limb.twigs.length).sort((a, b) => b.load - a.load).map((limb) => limb.twigs);
}

function barkMarks(kind: Kind, top: number, next: Random): GrownTree["bark"] {
  const marks: GrownTree["bark"] = [];
  const { bark } = speciesOf(kind);
  const arc = (from: number, z: number, length: number, steps = 8) => Array.from({ length: steps + 1 }, (_, i): Point => [from + (length * i) / steps, z]);
  for (let z = 3; z < top * 0.96;) {
    const a = next() * TAU;
    if (bark === "scar") {
      marks.push({ line: arc(a, z, 0.5 + next() * 1.1), weight: next() < 0.4 ? 1.5 : 0.6 });
      z += 3 + next() * 6;
    } else if (bark === "ring") {
      marks.push({ line: arc(a, z, 1.6 + next() * 2, 10), weight: 0.6 });
      z += 5 + next() * 3;
    } else if (bark === "dots") {
      marks.push({ line: arc(0, z, TAU, 18), weight: 0.6 });
      z += 6 + next() * 4;
    } else if (bark === "furrow") {
      for (let k = 0; k < 3; k += 1) {
        const b = a + k * 2.1 + next(), length = 6 + next() * 12;
        marks.push({ line: [[b, z], [b + 0.12, z + length * 0.4], [b - 0.08, Math.min(top, z + length)]], weight: next() < 0.3 ? 1.1 : 0.6 });
      }
      if (next() < 0.5) marks.push({ line: arc(a, z, 1 + next() * 1.6), weight: 0.6 });
      z += 6 + next() * 3;
    } else if (bark === "patch") {
      const width = 0.35 + next() * 0.5, height = 2.5 + next() * 4.5;
      marks.push({
        weight: 0.6,
        line: Array.from({ length: 10 }, (_, i): Point => {
          const t = ((i % 9) / 9) * TAU, wave = 0.8 + 0.3 * Math.sin(t * 3 + a);
          return [a + Math.cos(t) * width * wave, z + height + Math.sin(t) * height * wave];
        }),
      });
      z += height * 0.9 + next() * 2;
    } else {
      for (let k = 0; k < 4; k += 1) {
        const b = a + (k * TAU) / 4;
        for (const side of [0.42, -0.42]) marks.push({ line: [[b, z], [b + side, z + 5], [b, z + 10]], weight: 0.6 });
      }
      z += 10;
    }
  }
  return marks;
}

export const growTree = (tree: Tree, kind: Kind, salt: string, rough = ROUGHNESS): GrownTree => finish(growInPieces(tree, kind, salt, rough));

export function* growInPieces(tree: Tree, kind: Kind, salt: string, rough = ROUGHNESS): Generator<void, GrownTree> {
  const species = speciesOf(kind), habit = HABITS[kind], next = random(hash(tree.id + salt));
  const count = tree.leaves.length, young = count < 3, room = species.space;
  // Big stories need the room of several: by the area of their leaves, not by their number.
  const area = tree.leaves.reduce((sum, leaf) => sum + growthOf(leaf) ** 2, 0), largest = Math.max(1, ...tree.leaves.map(growthOf));
  const height = heightFor(area) * species.tall;
  const clear = height * (young ? 0.5 : species.clear), crown = height - clear;
  const halfFor = (leaves: number, tall: number) => (!young && species.dome ? tall * species.dome
    : Math.max(young ? room * 0.7 : room * 1.3, (leaves * room * room * 1.15) / (tall * (1 - (young ? 0.5 : species.clear)) * 1.5) * species.wide));
  const half = halfFor(area, height);
  const leanX = (next() - 0.5) * 0.13 * height, leanY = (next() - 0.5) * 0.13 * height, lump = next() * 9;
  const widthAt = (t: number, angle: number) => half * crownAt(kind, t) * (1 + 0.13 * Math.sin(angle * 2 + lump) + 0.1 * Math.sin(t * 7 + lump));

  const roots = twigsOf(tree, salt);
  const groups = shareOut(roots, clamp(Math.round(Math.sqrt(count) * 1.05), 1, Math.min(9, roots.length)));
  const top = young ? clear + crown * 0.55 : height * habit.top;
  const bow = species.bow * height * (habit.wave ? 0.011 : 0.006);
  const trunkAt = (z: number): Point3 => {
    const k = Math.pow(clamp(z / height, 0, 1), 1.6);
    return [leanX * k + Math.sin(z / 42 + lump) * bow, leanY * k + Math.cos(z / 47 + lump) * bow, z];
  };
  const wood = species.wood * (0.55 + Math.sqrt(count) * 0.2);
  const spin = next() * TAU;
  const limbs: Limb[] = [];
  const bare = new Set<Limb>();
  const spots: Spot[] = [];

  /** A branch from a to b, arched by c, with the elbows or bends of its kind. */
  const branch = (a: Point3, c: Point3, b: Point3, width: number): Limb => {
    const length = distance(a, b), angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const phase = next() * TAU, sign = next() < 0.5 ? 1 : -1;
    const path = Array.from({ length: STEPS + 1 }, (_, k): Point3 => {
      const q = k / STEPS, u = 1 - q;
      const at = [0, 1, 2].map((m) => u * u * a[m]! + 2 * u * q * c[m]! + q * q * b[m]!) as Point3;
      if (!k || young) return at;
      const bend = habit.wave
        ? Math.sin(k * 0.95 + phase) * habit.wave * length * Math.min(1, k / 3)
        : (habit.kink ?? 0) * length * (Math.floor(k / 2) % 2 ? 1 : -1) * sign * (0.5 + next() * 0.8) * Math.min(1, k / 2);
      return [at[0] - Math.sin(angle) * bend, at[1] + Math.cos(angle) * bend, at[2] + bend * (next() - 0.5) * 0.9];
    });
    const limb: Limb = { path, width, parentWidth: 0, side: false };
    limbs.push(limb);
    return limb;
  };
  const trunkWidth = (z: number) => wood * (1 - habit.taper * clamp(z / top, 0, 1));

  const put = (twig: Twig, at: Point3, direction: Point3, parent: Spot | null, limb: Limb, share: number): void => {
    const spot: Spot = { twig, at: [...at], home: [...at], parent, limb, share, base: at };
    spots.push(spot);
    twig.children.forEach((child, j) => {
      const angle = j * 2.4 + child.random() * 2;
      const way = habit.hang
        ? unit([direction[0] * 0.4 + Math.cos(angle) * 0.35, direction[1] * 0.4 + Math.sin(angle) * 0.35, -1])
        : unit([direction[0] + Math.cos(angle) * 0.6, direction[1] + Math.sin(angle) * 0.6, direction[2] * 0.8 + (child.random() - 0.3) * 0.5]);
      put(child, add(at, way, room * 1.08 * (growthOf(twig.leaf) + growthOf(child.leaf)) / 2), way, spot, limb, share);
    });
  };
  const hangLeaves = (twigs: Twig[], limb: Limb, from: number, angle: number) => twigs.forEach((twig, j) => {
    const row = habit.pairs ? Math.floor(j / 2) : j, rows = habit.pairs ? Math.ceil(twigs.length / 2) : twigs.length;
    const share = rows === 1 ? 1 : lerp(from, 1, (row + 0.5) / rows), side = j % 2 ? 1 : -1, out = 0.35 + share * 0.6;
    const across = side * (1.05 - share * 0.45);
    const rise = (share > 0.55 || habit.hang ? habit.tips : 0.45) + (habit.pairs ? 0 : (twig.random() - 0.5) * 0.5);
    const way = unit([Math.cos(angle) * out - Math.sin(angle) * across, Math.sin(angle) * out + Math.cos(angle) * across, rise]);
    const reach = room * growthOf(twig.leaf) * (habit.spur ?? 0.95) * (1 + (habit.pairs ? 0.1 : twig.random() * 0.5));
    put(twig, add(limb.path[Math.round(share * STEPS)]!, way, reach), way, null, limb, share);
  });

  /** A willow's limbs arch over and let down long withies; the stories hang along them. */
  const hangWithies = (twigs: Twig[], limb: Limb, angle: number) => {
    const total = Math.max(7, Math.ceil(twigs.length * 1.3)), each = Math.max(1, Math.round(total / twigs.length));
    const lots = Array.from({ length: total }, (): Twig[] => []);
    twigs.forEach((twig, j) => lots[(j * each + (j % 2)) % total]!.push(twig));
    lots.forEach((items, k) => {
      const share = lerp(0.34, 1, k / (total - 1)), at = share * STEPS, i = Math.min(STEPS - 1, Math.floor(at));
      const start = mix(limb.path[i]!, limb.path[i + 1]!, at - i);
      const way = angle + (k % 2 ? 1 : -1) * (1.5 - share * 0.9) + (next() - 0.5) * 0.7;
      const out = room * (0.25 + next() * 0.75), low = clear * (0.35 + next() * 1.1), fall = items.length ? 0 : next() * 0.38;
      const end: Point3 = [start[0] + Math.cos(way) * out * 1.25, start[1] + Math.sin(way) * out * 1.25, low + (start[2] - low) * fall];
      const withy = branch(start, [lerp(start[0], end[0], 0.95), lerp(start[1], end[1], 0.95), start[2] + room * 0.2], end, 0.16);
      withy.side = true;
      withy.carries = storiesOf(items);
      items.forEach((twig, j) => {
        const down = lerp(0.3, 0.95, (j + 0.35 + next() * 0.5) / items.length), c = withy.path[Math.round(down * STEPS)]!, side = j % 2 ? 1 : -1;
        put(twig, [c[0] - Math.sin(way) * side * room * 0.3, c[1] + Math.cos(way) * side * room * 0.3, c[2] - room * 0.3], [0, 0, -1], null, withy, down);
      });
    });
  };

  const total = groups.length;
  groups.forEach((twigs, i) => {
    const last = i === total - 1, ends = !habit.divides && last;
    const angle = habit.pairs ? spin + (Math.floor(i / 2) * Math.PI) / 2 + (i % 2) * Math.PI + (next() - 0.5) * 0.12
      : habit.whorl ? spin + (i * TAU) / 3 + Math.floor(i / 3) * 1.05 + (next() - 0.5) * 0.3
        : spin + i * 2.4 + (next() - 0.5) * 0.5;
    const step = habit.pairs ? Math.floor(i / 2) / Math.max(1, Math.ceil(total / 2) - 1)
      : habit.whorl ? Math.floor(i / 3) / Math.max(1, Math.ceil(total / 3) - 1) + (i % 3) * 0.03
        : total > 1 ? i / (total - 1) : 0.6;
    const width = Math.min(wood * 0.86, wood * 0.98 * Math.sqrt(load(twigs) / count)) + 0.35;
    const zone = (share: number) => top * lerp(habit.zone[0], habit.zone[1], share);
    const middle = last && total > 2;
    let limb: Limb;
    if (young) {
      const a = trunkAt(top * 0.9);
      const b: Point3 = [leanX * 0.8 + Math.cos(angle) * half * 0.3, leanY * 0.8 + Math.sin(angle) * half * 0.3, clear + crown * 0.72];
      limb = branch(a, [lerp(a[0], b[0], 0.4), lerp(a[1], b[1], 0.4), lerp(a[2], b[2], 0.6)], b, 0.9);
    } else if (ends) {
      limb = branch(trunkAt(top * 0.72), trunkAt(top * 0.86), trunkAt(top), 0.2);
      bare.add(limb);
    } else if (habit.fork && i === 0 && total > 1) {
      const a = trunkAt(clear * 0.42), out = widthAt(0.6, angle) * 0.72;
      const b: Point3 = [Math.cos(angle) * out, Math.sin(angle) * out, clear + crown * 0.8];
      limb = branch(a, [lerp(a[0], b[0], 0.5), lerp(a[1], b[1], 0.5), lerp(a[2], b[2], 0.34)], b, wood * 0.72);
    } else if (habit.divides) {
      const a = trunkAt(zone(step));
      const t = middle ? 0.86 : lerp(0.3, 0.78, step);
      const out = habit.weep ? half * (middle ? 0.25 : lerp(0.78, 0.58, step) * (0.88 + next() * 0.2)) : widthAt(t, angle) * (middle ? 0.3 : 0.86);
      const rise = habit.weep ? clear + crown * (middle ? 0.95 : lerp(0.7, 0.88, step)) : Math.max(a[2] + 2, clear + crown * t);
      const b: Point3 = [leanX * 0.6 + Math.cos(angle) * out, leanY * 0.6 + Math.sin(angle) * out, rise];
      const [outward, upward] = species.bend(next);
      limb = branch(a, [lerp(a[0], b[0], outward), lerp(a[1], b[1], outward), lerp(a[2], b[2], upward)], b, habit.weep ? width * 0.82 : width);
    } else {
      const a = trunkAt(zone(step * 0.92) + (habit.pairs ? 0 : (next() - 0.5) * 6));
      const out = widthAt(clamp((a[2] - clear) / crown + 0.14, 0.1, 0.93), angle) * 0.84;
      const z = Math.min(height * 0.95, a[2] + out * habit.angle);
      const b: Point3 = [a[0] + Math.cos(angle) * out, a[1] + Math.sin(angle) * out, z];
      const c: Point3 = habit.hang ? [lerp(a[0], b[0], 0.45), lerp(a[1], b[1], 0.45), z + out * 0.25]
        : kind === "ash" ? [lerp(a[0], b[0], 0.62), lerp(a[1], b[1], 0.62), lerp(a[2], z, 0.42)]
          : mix(a, b, 0.5);
      limb = branch(a, c, b, width);
    }
    limb.parentWidth = young ? 0 : trunkWidth(limb.path[0]![2]);
    if (habit.weep && !young) {
      hangWithies(twigs, limb, angle);
      return;
    }
    // A heavy limb carries side branches; each takes a few of its stories.
    const rest = [...twigs], parts: Twig[][] = [];
    if (!young && !ends) while (load(rest) > 5 && rest.length > 3) parts.push(rest.splice(0, habit.pairs ? 2 : Math.min(4, Math.max(2, rest.length >> 1))));
    parts.forEach((items, k) => {
      const at = habit.pairs ? Math.floor(k / 2) * 2 + 4 : 3 + Math.round((5 * (k + 0.5)) / parts.length), start = limb.path[clamp(at, 2, 9)]!;
      const way = angle + (k % 2 ? 1 : -1) * (habit.pairs ? 0.95 : 0.6 + next() * 0.5), out = Math.max(room * 1.2, half * (0.5 - 0.04 * k));
      const rise = habit.hang ? 0.35 : kind === "valley" ? -0.05 : habit.divides ? 0.3 : 0.6;
      const end: Point3 = [start[0] + Math.cos(way) * out, start[1] + Math.sin(way) * out, Math.min(height * 0.95, start[2] + out * rise)];
      const arch = add(mix(start, end, 0.5), [0, 0, out * (kind === "valley" || habit.hang ? 0.22 : 0)]);
      const side = branch(start, arch, end, Math.max(0.5, limb.width * 0.55));
      side.parentWidth = limb.width * 0.8;
      side.side = true;
      hangLeaves(items, side, 0.45, way);
    });
    hangLeaves(rest, limb, parts.length ? 0.72 : 0.36, angle);
  });

  yield* settle(spots, { room, clear, crown, ceiling: height - species.leafSize * largest, centre: [leanX * 0.6, leanY * 0.6], widthAt });

  const leaves: DrawnLeaf[] = [];
  for (const spot of spots) {
    const { twig, at } = spot, own = twig.random;
    const from = spot.parent ? spot.parent.base : jointOf(spot);
    let way = unit(add(at, from, -1));
    if (habit.hang) way = unit([way[0] * 0.7, way[1] * 0.7, way[2] - 1.1]);
    else if (kind === "valley") way = unit([way[0], way[1], way[2] - 0.3]);
    const direction = unit([way[0] + (own() - 0.5) * 0.6, way[1] + (own() - 0.5) * 0.6, way[2] + (own() - 0.5) * 0.6]);
    const natural = 0.84 + own() * 0.32;
    // Where size means something, leaves do not differ by nature as well.
    const size = species.leafSize * growthOf(twig.leaf) * (twig.leaf.size === undefined ? natural : 1);
    const base = spot.base = add(at, direction, -size * 1.05);
    const bend = mix(from, base, 0.5).map((v) => v + (own() - 0.5) * 4) as Point3;
    // The outline has numbers of its own, so neither a status nor a theme can move a leaf.
    const art = leafArt(kind, size, twig.leaf.state, random(hash(`${twig.leaf.id}${salt}art`)), rough, twig.leaf.size === null);
    leaves.push({ leaf: twig.leaf, at, base, from, bend, direction, turn: own() * TAU, size, shade: (hash(twig.leaf.id) % 3) as DrawnLeaf["shade"], art });
    if (leaves.length % 64 === 0) yield;
  }
  const trunk = Array.from({ length: STEPS + 1 }, (_, i) => ({
    at: trunkAt((top * i) / STEPS),
    width: wood * (1 - ((young ? 0.92 : habit.taper) * i) / STEPS) * (i === 0 ? 1.5 : i === 1 ? 1.12 : 1),
    weight: 0.7 + next() * 0.6,
    gap: next() < 0.05,
  }));
  return {
    tree, kind, height, top, wood, half, // By the number of stories alone, so that a new size never moves a tree or the land.
    foot: halfFor(count, heightFor(count) * species.tall) + room * 0.4, trunk, bark: barkMarks(kind, top, next),
    limbs: limbs.filter((limb) => !bare.has(limb)), leaves,
  };
}

/** Where on its limb a twig starts: near its own share of the way, just before the nearest point. */
function jointOf({ limb, at, share }: Spot): Point3 {
  let near = 2, best = Infinity;
  for (let i = 2; i < limb.path.length; i += 1) {
    const away = distance(limb.path[i]!, at) + Math.abs(i / STEPS - share) * 14;
    if (away < best) { best = away; near = i; }
  }
  return limb.path[Math.max(2, near - 1)]!;
}

interface Crown {
  room: number;
  clear: number;
  crown: number;
  ceiling: number;
  centre: Point;
  widthAt(t: number, angle: number): number;
}

/** Pushes leaves apart until each has room, while they stay near their twig and inside the crown. */
function* settle(spots: Spot[], { room, clear, crown, ceiling, centre, widthAt }: Crown): Generator<void, void> {
  const growth = spots.map(({ twig }) => growthOf(twig.leaf)), widest = room * Math.max(0, ...growth);
  for (let round = 0; round < 130; round += 1) {
    const cool = 1 - round / 160;
    for (let i = 0; i < spots.length; i += 1) {
      const a = spots[i]!.at;
      for (let j = i + 1; j < spots.length; j += 1) {
        const b = spots[j]!.at, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], squared = dx * dx + dy * dy + dz * dz;
        if (squared >= widest * widest) continue;
        const away = Math.sqrt(squared) || 0.1, needed = room * (growth[i]! + growth[j]!) / 2, push = ((needed - away) / away) * 0.3;
        if (push <= 0) continue;
        a[0] -= dx * push; a[1] -= dy * push; a[2] -= dz * push;
        b[0] += dx * push; b[1] += dy * push; b[2] += dz * push;
      }
    }
    for (const { twig, at, home, parent } of spots) {
      const pull = parent ? ((distance(at, parent.at) || 1) - room * 1.12 * (growthOf(twig.leaf) + growthOf(parent.twig.leaf)) / 2) / (distance(at, parent.at) || 1) * 0.12 : 0.035 * cool;
      const to = parent ? parent.at : home;
      for (let m = 0; m < 3; m += 1) at[m] = at[m]! + (to[m]! - at[m]!) * pull;
      at[2] = clamp(at[2], clear + 3, ceiling);
      const x = at[0] - centre[0], y = at[1] - centre[1], away = Math.hypot(x, y), width = widthAt((at[2] - clear) / crown, Math.atan2(y, x));
      if (away > width) {
        at[0] = lerp(at[0], centre[0] + (x * width) / away, 0.5);
        at[1] = lerp(at[1], centre[1] + (y * width) / away, 0.5);
      }
    }
    yield;
  }
}
