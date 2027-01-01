import { KIND_ORDER, type Kind } from "./kinds";
import { addDryLine, heightAt, makeLand, STYLE, type Land } from "./land";
import type { Forest, Grove } from "./model";
import { clamp, hash, random, ROUGHNESS, TAU, type Point3, type Random } from "./numbers";
import { growInPieces, type DrawnLeaf, type GrownTree } from "./tree";

/** Grows a forest's trees, gives each grove its place, and lays the land under them. */

export interface Seeds { land: string; trees: string }

export interface PlantedTree {
  grown: GrownTree;
  /** The grove's place in the list. */
  grove: number;
  x: number;
  y: number;
  z: number;
}

export interface PlantedGrove { grove: Grove; kind: Kind; x: number; y: number; z: number; radius: number }
export interface Planted { land: Land; groves: PlantedGrove[]; trees: PlantedTree[]; roughness: number }

/** Room between two groves, and between a grove and the edge of the land. */
const BETWEEN = 16, MARGIN = 14;
/** The land is this much wider than deep. */
const SHAPE = 1.55;

interface Stand { grove: Grove; kind: Kind; trees: { grown: GrownTree; x: number; y: number }[]; radius: number; x: number; y: number }

/** Sets a grove's trees around the largest, each as near as its room allows. */
function* arrange(grove: Grove, kind: Kind, grown: GrownTree[], next: Random): Generator<void, Stand> {
  const byCount = [...grown].sort((a, b) => b.leaves.length - a.leaves.length || (a.tree.id < b.tree.id ? -1 : 1));
  const trees: Stand["trees"] = [];
  // Trees by the cell they stand in. A cell is as wide as the room two trees can need, so only neighbours count.
  const cell = 2 * 0.86 * Math.max(...grown.map((tree) => tree.foot)), cells = new Map<string, Stand["trees"]>();
  const place = (x: number, y: number) => [Math.floor(x / cell), Math.floor(y / cell)] as const;
  const isFree = (x: number, y: number, foot: number) => {
    const [column, row] = place(x, y);
    for (let a = -1; a < 2; a += 1) {
      for (let b = -1; b < 2; b += 1) {
        for (const other of cells.get(`${column + a} ${row + b}`) ?? []) {
          if (Math.hypot(other.x - x, other.y - y) <= (other.grown.foot + foot) * 0.86) return false;
        }
      }
    }
    return true;
  };
  for (const tree of byCount) {
    let x = 0, y = 0;
    if (trees.length) {
      const start = next() * TAU;
      for (let step = 0; ; step += 1) {
        x = Math.cos(start + step * 0.55) * step * 1.7;
        y = Math.sin(start + step * 0.55) * step * 1.7;
        if (isFree(x, y, tree.foot)) break;
      }
    }
    const standing = { grown: tree, x, y }, key = place(x, y).join(" "), near = cells.get(key);
    trees.push(standing);
    if (near) near.push(standing);
    else cells.set(key, [standing]);
    yield;
  }
  const middle = (axis: "x" | "y") => trees.reduce((sum, tree) => sum + tree[axis] * tree.grown.leaves.length, 0) / grove.total;
  const mx = middle("x"), my = middle("y");
  for (const tree of trees) { tree.x -= mx; tree.y -= my; }
  return { grove, kind, trees, x: 0, y: 0, radius: Math.max(...trees.map((tree) => Math.hypot(tree.x, tree.y) + tree.grown.foot)) + 9 };
}

/** Finds a place for every grove, on land that grows until all of them fit. */
function* placeGroves(stands: Stand[], next: Random): Generator<void, { width: number; depth: number }> {
  const area = stands.reduce((sum, { radius }) => sum + Math.PI * (radius + BETWEEN / 2) ** 2, 0);
  for (let depth = Math.sqrt(area / 0.66 / SHAPE); ; depth *= 1.04) {
    const width = depth * SHAPE;
    for (const stand of stands) {
      stand.x = (next() - 0.5) * (width - 2 * stand.radius);
      stand.y = (next() - 0.5) * (depth - 2 * stand.radius);
    }
    for (let round = 0; round < 700; round += 1) {
      let fits = true;
      for (let i = 0; i < stands.length; i += 1) {
        for (let j = i + 1; j < stands.length; j += 1) {
          const a = stands[i]!, b = stands[j]!, dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1;
          const away = Math.hypot(dx, dy), wanted = a.radius + b.radius + BETWEEN;
          if (away >= wanted) continue;
          if (wanted - away >= 1) fits = false;
          const push = ((wanted - away) / away) * 0.5;
          a.x -= dx * push; a.y -= dy * push;
          b.x += dx * push; b.y += dy * push;
        }
      }
      for (const stand of stands) {
        const x = Math.max(0, width / 2 - stand.radius - MARGIN), y = Math.max(0, depth / 2 - stand.radius - MARGIN);
        if (Math.abs(stand.x) > x + 1 || Math.abs(stand.y) > y + 1) fits = false;
        // Too large for the land as it is: it has to grow.
        if (stand.radius + MARGIN > depth / 2) fits = false;
        stand.x = clamp(stand.x, -x, x);
        stand.y = clamp(stand.y, -y, y);
      }
      if (fits) return { width, depth };
      if (round % 50 === 49) yield;
    }
  }
}

/** The edge of a grove: a dashed line over the ground that stops at the banks. */
function drawEdge(land: Land, { x, y, radius }: Stand, next: Random): void {
  const steps = Math.round((radius * TAU) / 3.2), phase = next() * 9;
  const at = (k: number): Point3 => {
    const angle = (k / steps) * TAU, reach = radius * (0.98 + 0.018 * Math.sin(angle * 3 + phase) + 0.01 * Math.sin(angle * 7 + phase));
    const px = clamp(x + Math.cos(angle) * reach, -land.width / 2, land.width / 2), py = clamp(y + Math.sin(angle) * reach, -land.depth / 2, land.depth / 2);
    return [px, py, heightAt(land, px, py) + 0.4];
  };
  for (let k = 0; k < steps; k += 1) if (k % 4 < 2 && next() > 0.03) addDryLine(land, at(k), at(k + 1), STYLE.edge);
}

/** Everything the drawing needs. Roughness changes the lines and never a place. */
export function* plant(forest: Forest, seeds: Seeds, roughness = ROUGHNESS): Generator<void, Planted> {
  const stands: Stand[] = [];
  for (const grove of forest.groves) {
    const kind = KIND_ORDER[(grove.no - 1) % KIND_ORDER.length]!, grown: GrownTree[] = [];
    for (const tree of grove.trees) {
      grown.push(yield* growInPieces(tree, kind, grove.id + seeds.trees, roughness));
      yield;
    }
    // A tree's room comes from its number of stories, so new trees stand where the old ones stood.
    stands.push(yield* arrange(grove, kind, grown, random(hash(`${grove.id}grove`))));
  }
  const next = random(hash(`sites${seeds.land}`));
  const { width, depth } = yield* placeGroves(stands, next);
  const sites = stands.map(({ x, y, radius, kind }) => ({ x, y, radius, wet: kind === "willow" }));
  const posts = stands.flatMap((stand) => stand.trees.map((tree) => ({ x: stand.x + tree.x, y: stand.y + tree.y, clear: tree.grown.wood * 1.4 })));
  const land = yield* makeLand(width, depth, seeds.land, sites, posts, roughness);
  for (const stand of stands) drawEdge(land, stand, next);
  return {
    land, roughness,
    groves: stands.map(({ grove, kind, x, y, radius }) => ({ grove, kind, x, y, radius, z: heightAt(land, x, y) })),
    trees: stands.flatMap((stand, grove) => stand.trees.map((tree) => {
      const x = stand.x + tree.x, y = stand.y + tree.y;
      return { grown: tree.grown, grove, x, y, z: heightAt(land, x, y) };
    })),
  };
}

export interface PlacedLeaf { tree: PlantedTree; drawn: DrawnLeaf }
/** The leaf of a story and the tree it is on, or null for a story without one. */
export function leafOf({ trees }: Planted, story: number): PlacedLeaf | null {
  for (const tree of trees) {
    const drawn = tree.grown.leaves.find(({ leaf }) => leaf.index === story);
    if (drawn) return { tree, drawn };
  }
  return null;
}
/** Where the leaf of a story is. */
export function leafPlace(planted: Planted, story: number): Point3 | null {
  const found = leafOf(planted, story);
  if (!found) return null;
  const { tree: { x, y, z }, drawn: { at } } = found;
  return [x + at[0], y + at[1], z + at[2]];
}

/** Runs work in short pieces, so that the page keeps answering in between. */
export function inPieces<T>(work: Generator<void, T>, signal: AbortSignal, budgetMs = 8): Promise<T> {
  return new Promise((done, failed) => {
    // A message comes back sooner than a timer.
    const { port1, port2 } = new MessageChannel();
    const close = () => port1.close();
    port1.onmessage = () => {
      try {
        for (const started = performance.now(); performance.now() - started < budgetMs;) {
          signal.throwIfAborted();
          const step = work.next();
          if (step.done) { close(); done(step.value); return; }
        }
        port2.postMessage(null);
      } catch (error) {
        close();
        failed(error);
      }
    };
    port2.postMessage(null);
  });
}
