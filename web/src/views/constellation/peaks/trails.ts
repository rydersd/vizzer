import { cellX, cellY, heightAt, type Ground } from "../forest/land";
import { clamp, lerp, type Point } from "../forest/numbers";

/** Hiking trails: from cairn to cairn on a peak, from peak to peak, and to what a peak needs. They wind round steep ground and round stones. */

/** Width of a trail. */
export const TRAIL = 6.6;
/** A trail's middle stays this far from stones it only passes. Half of its width is its own, the rest is air. */
export const CLEAR = TRAIL / 2 + 1;
/** How far in front of a cairn's stones a trail stops. */
const BRINK = 1;

/** A cairn as the trails see it. `isGoal`: trails must reach it. The others are only in the way. */
export interface Stop { x: number; y: number; foot: number; isGoal: boolean }
export interface Trails {
  /** The middle of each piece of trail, once. A piece ends at a cairn's foot or exactly on a point of another piece. */
  runs: Point[][];
  /** From one peak's first cairn to another's, by "from to": the trails that lead to a capability it needs. */
  ways: ReadonlyMap<string, Point[]>;
}

/** The search looks at places about this far apart, unless the land is so large that there would be too many. */
const SPACING = 8, MOST_PLACES = 24_000;
/** What a step costs: on level ground its length, on a slope much more, on a trail that is there much less, beside one a little more. */
const STEEP = 38, TRODDEN = 0.28, BESIDE = 1.1;
/** What the search expects of the rest of the way, for each unit of distance. With less it also finds older trails that lead there, and takes longer. */
const GUESS = { neighbour: 1, need: 0.5 };
/** After this many places the page gets a turn. */
const PIECE = 1_500;
/** A way up a slope goes to and fro from place to place. Smoothing makes one bend of it, and then its points lie too close. */
const SMOOTHED = 27, THINNED = 8, CLOSEST = 2;
const STEPS = [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]].flatMap(([i, j]) => [[i!, j!], [-i!, -j!]] as const);

/** Places by cost, the cheapest first. */
class Queue {
  private costs: number[] = [];
  private places: number[] = [];
  get size() { return this.costs.length; }
  clear() { this.costs.length = this.places.length = 0; }
  add(cost: number, place: number) {
    const { costs, places } = this;
    let at = costs.length;
    for (let up = (at - 1) >> 1; at && costs[up]! > cost; at = up, up = (at - 1) >> 1) { costs[at] = costs[up]!; places[at] = places[up]!; }
    costs[at] = cost;
    places[at] = place;
  }
  take(): number {
    const { costs, places } = this, first = places[0]!, cost = costs.pop()!, place = places.pop()!, count = costs.length;
    if (!count) return first;
    let at = 0;
    for (let down = 1; down < count; down = 2 * at + 1) {
      if (down + 1 < count && costs[down + 1]! < costs[down]!) down += 1;
      if (costs[down]! >= cost) break;
      costs[at] = costs[down]!;
      places[at] = places[down]!;
      at = down;
    }
    costs[at] = cost;
    places[at] = place;
    return first;
  }
}

/** The nearest two are joined first, then always the one nearest to those already joined. */
function pairs(stops: Stop[]): [Stop, Stop][] {
  const left = stops.slice(1), nearest = new Map(left.map((stop) => [stop, stops[0]!])), made: [Stop, Stop][] = [];
  const away = (stop: Stop) => Math.hypot(stop.x - nearest.get(stop)!.x, stop.y - nearest.get(stop)!.y);
  while (left.length) {
    const next = left.reduce((best, one) => (away(one) < away(best) ? one : best));
    made.push([nearest.get(next)!, next]);
    left.splice(left.indexOf(next), 1);
    for (const stop of left) if (Math.hypot(stop.x - next.x, stop.y - next.y) < away(stop)) nearest.set(stop, next);
  }
  return made;
}

export function* findTrails(ground: Ground, peaks: readonly (readonly Stop[])[], needs: readonly (readonly [from: number, to: number])[]): Generator<void, Trails> {
  const { width, depth } = ground, stops = peaks.flat(), runs: Point[][] = [], ways = new Map<string, Point[]>();
  const spacing = Math.max(SPACING, Math.sqrt((width * depth) / MOST_PLACES)), columns = Math.ceil(width / spacing), rows = Math.ceil(depth / spacing), line = columns + 1;
  const count = line * (rows + 1), stepX = width / columns, stepY = depth / rows, px = (place: number) => (place % line) * stepX - width / 2, py = (place: number) => Math.floor(place / line) * stepY - depth / 2;
  const steps = STEPS.map(([i, j]) => ({ i, j, to: j * line + i, length: Math.hypot(i * stepX, j * stepY) }));
  // A trail keeps off the edge of the land, with the banks that are dug beside it.
  const rim = Math.ceil((TRAIL + 2 * Math.max(cellX(ground), cellY(ground))) / Math.min(stepX, stepY)), edgeX = width / 2 - rim * stepX * 0.8, edgeY = depth / 2 - rim * stepY * 0.8;

  const heights = new Float32Array(count);
  for (let place = 0; place < count; place += 1) {
    heights[place] = heightAt(ground, px(place), py(place));
    if (place % 20_000 === 19_999) yield;
  }

  // The stones: which cairns are near a place, and the places that are too near to one.
  const taken = new Uint8Array(count), around = new Map<number, Stop[]>(), cell = 40, cellOf = (x: number, y: number) => Math.floor((x + width) / cell) * 4096 + Math.floor((y + depth) / cell);
  for (const stop of stops) {
    const far = stop.foot + CLEAR + 2.3 * spacing;
    for (let x = stop.x - far; x < stop.x + far + cell; x += cell) for (let y = stop.y - far; y < stop.y + far + cell; y += cell) {
      const key = cellOf(x, y), list = around.get(key);
      if (!list) around.set(key, [stop]);
      else if (!list.includes(stop)) list.push(stop);
    }
  }
  const near = (x: number, y: number): readonly Stop[] => around.get(cellOf(x, y)) ?? [];
  const placesAround = function* (x: number, y: number, reach: number) {
    for (let j = Math.max(rim, Math.ceil((y - reach + depth / 2) / stepY)); j <= Math.min(rows - rim, (y + reach + depth / 2) / stepY); j += 1) {
      for (let i = Math.max(rim, Math.ceil((x - reach + width / 2) / stepX)); i <= Math.min(columns - rim, (x + reach + width / 2) / stepX); i += 1) {
        const place = j * line + i;
        if (Math.hypot(px(place) - x, py(place) - y) <= reach) yield place;
      }
    }
  };
  /** 1: too near to stones. 2: a step from here could cross some. */
  for (const { x, y, foot } of stops) {
    for (const place of placesAround(x, y, foot + CLEAR + 2.3 * spacing)) taken[place] = Math.hypot(px(place) - x, py(place) - y) < foot + CLEAR ? 1 : taken[place] || 2;
  }
  /** Whether a straight line stays clear of all stones but those of one cairn. */
  const isFree = (ax: number, ay: number, bx: number, by: number, but?: Stop) => {
    const dx = bx - ax, dy = by - ay, square = dx * dx + dy * dy || 1;
    for (const at of [near(ax, ay), near(bx, by)]) for (const stop of at) {
      if (stop === but) continue;
      const t = clamp(((stop.x - ax) * dx + (stop.y - ay) * dy) / square, 0, 1);
      if (Math.hypot(ax + dx * t - stop.x, ay + dy * t - stop.y) < stop.foot + CLEAR) return false;
    }
    return true;
  };
  /** The places from which a trail goes straight at a cairn. */
  const gates = (stop: Stop) => {
    for (let reach = 1.5; reach < 6; reach += 1.5) {
      const found = [...placesAround(stop.x, stop.y, stop.foot + CLEAR + reach * spacing)].filter((place) => taken[place] !== 1 && isFree(px(place), py(place), stop.x, stop.y, stop));
      if (found.length) return found;
    }
    return [];
  };

  /* A trail that is there: each place on it has its point, and each step between two places has the points from one to the other. */
  const points = new Map<number, Point>(), stepsMade = new Map<number, Point[]>(), isTrodden = new Uint8Array(count), crowd = new Uint8Array(count);
  const keyOf = (a: number, b: number) => Math.min(a, b) * (count + stops.length) + Math.max(a, b);
  const best = new Float32Array(count), back = new Int32Array(count), isDone = new Uint8Array(count), queue = new Queue();

  /** The cheapest way from one cairn to another, as places. The ends are the cairns themselves, numbered after all places. */
  function* search(from: Stop, to: Stop, expected: number): Generator<void, number[] | null> {
    const a = count + stops.indexOf(from), b = count + stops.indexOf(to), ends = new Uint8Array(count);
    const guess = (place: number) => Math.hypot(px(place) - to.x, py(place) - to.y) * expected;
    const last = (stop: Stop, at: number, place: number) => (Math.hypot(px(place) - stop.x, py(place) - stop.y) - stop.foot) * (stepsMade.has(keyOf(place, at)) ? TRODDEN : 1);
    best.fill(Infinity);
    isDone.fill(0);
    queue.clear();
    for (const place of gates(to)) ends[place] = 1;
    for (const place of gates(from)) { best[place] = last(from, a, place); back[place] = -1; queue.add(best[place]! + guess(place), place); }
    let least = Infinity, end = -1;
    for (let round = 1; queue.size; round += 1) {
      const place = queue.take();
      if (isDone[place]) continue;
      if (best[place]! + guess(place) >= least + (to.foot + CLEAR) * expected) break;
      isDone[place] = 1;
      if (ends[place] && best[place]! + last(to, b, place) < least) { least = best[place]! + last(to, b, place); end = place; }
      const column = place % line, row = (place - column) / line, soFar = best[place]!, height = heights[place]!, crowded = crowd[place]!, isOn = isTrodden[place], isTight = taken[place];
      const x = column * stepX - width / 2, y = row * stepY - depth / 2;
      for (const { i, j, to: step, length } of steps) {
        const next = place + step;
        if (isDone[next] || taken[next] === 1 || column + i < rim || row + j < rim || column + i > columns - rim || row + j > rows - rim) continue;
        const slope = (heights[next]! - height) / length, isThere = isOn && isTrodden[next] && stepsMade.has(keyOf(place, next));
        const cost = soFar + length * (isThere ? TRODDEN : (1 + slope * slope * STEEP) * (1 + (crowded + crowd[next]!) * 0.5 * BESIDE));
        if (cost >= best[next]!) continue;
        const nextX = x + i * stepX, nextY = y + j * stepY;
        if (!isThere && (isTight || taken[next]) && !isFree(x, y, nextX, nextY)) continue;
        best[next] = cost;
        back[next] = place;
        const dx = nextX - to.x, dy = nextY - to.y;
        queue.add(cost + Math.sqrt(dx * dx + dy * dy) * expected, next);
      }
      if (round % PIECE === 0) yield;
    }
    if (end < 0) return null;
    const places = [b];
    for (let place = end; place >= 0; place = back[place]!) places.push(place);
    return [...places, a].reverse();
  }

  /** Where a trail meets a cairn, seen from a place. */
  const brink = ({ x, y, foot }: Stop, [fx, fy]: Point): Point => {
    const away = Math.hypot(fx - x, fy - y) || 1;
    return [x + ((fx - x) / away) * (foot + BRINK), y + ((fy - y) / away) * (foot + BRINK)];
  };
  /** Makes the steps that nobody has walked yet: a smooth line that keeps the points of older trails and stays clear of stones. */
  const tread = (places: number[]) => {
    const pointOf = (place: number): Point => points.get(place) ?? [px(place), py(place)];
    const make = (some: number[]) => {
      const first = some[0]!, final = some.at(-1)!, at = some.map((place, i): Point => (place < count ? pointOf(place) : brink(stops[place - count]!, pointOf(some[i ? i - 1 : 1]!))));
      // Where the way doubles back, it cuts the corner.
      for (let i = 1; i < at.length - 1; i += 1) {
        const a = at[i - 1]!, b = at[i]!, c = at[i + 1]!, isBack = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) <= 0;
        if (isBack && isFree(a[0], a[1], c[0], c[1])) at[i] = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      }
      let run: Point[] = [at[0]!], marks = [0];
      for (let i = 1; i < at.length; i += 1) {
        const a = at[i - 1]!, b = at[i]!, parts = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3.2));
        for (let part = 1; part <= parts; part += 1) run.push([lerp(a[0], b[0], part / parts), lerp(a[1], b[1], part / parts)]);
        marks.push(run.length - 1);
      }
      const thin = () => {
        const kept = [run[0]!], to = run.map((point, i) => {
          const before = kept.at(-1)!;
          if (i && Math.hypot(point[0] - before[0], point[1] - before[1]) >= CLOSEST) kept.push(point);
          return kept.length - 1;
        });
        // The end stays where it is.
        if (kept.length > 1) kept[kept.length - 1] = run.at(-1)!;
        else kept.push(run.at(-1)!);
        run = kept;
        marks = marks.map((mark) => to[mark]!);
        marks[marks.length - 1] = run.length - 1;
      };
      // Only on its last stretch does a trail come near the stones of the cairn it leads to.
      const arrives = (i: number) => (first >= count && i < marks[1]! ? stops[first - count] : final >= count && i > marks.at(-2)! ? stops[final - count] : undefined);
      for (let round = 1; round <= SMOOTHED; round += 1) {
        const before = run.map(([x, y]): Point => [x, y]);
        for (let i = 1; i < run.length - 1; i += 1) {
          const a = before[i - 1]!, b = before[i]!, c = before[i + 1]!, goal = arrives(i);
          let x = clamp((a[0] + 2 * b[0] + c[0]) / 4, -edgeX, edgeX), y = clamp((a[1] + 2 * b[1] + c[1]) / 4, -edgeY, edgeY);
          for (const stop of near(x, y)) {
            const away = Math.hypot(x - stop.x, y - stop.y) || 1e-6, least = stop.foot + (stop === goal ? BRINK : CLEAR);
            if (away < least) { x = stop.x + ((x - stop.x) / away) * least; y = stop.y + ((y - stop.y) / away) * least; }
          }
          run[i] = [x, y];
        }
        if (round % THINNED === 0) thin();
      }
      some.forEach((place, i) => {
        if (place < count && !points.has(place)) points.set(place, run[marks[i]!]!);
        if (i) stepsMade.set(keyOf(some[i - 1]!, place), some[i - 1]! < place ? run.slice(marks[i - 1]!, marks[i]! + 1) : run.slice(marks[i - 1]!, marks[i]! + 1).reverse());
      });
      runs.push(run);
    };
    let fresh: number[] = [];
    const close = () => { if (fresh.length > 1) make(fresh); fresh = []; };
    places.slice(1).forEach((place, i) => {
      const before = places[i]!;
      if (stepsMade.has(keyOf(before, place))) { close(); return; }
      if (!fresh.length) fresh = [before];
      fresh.push(place);
      if (points.has(place)) close();
    });
    close();
    const walked = places.filter((place) => place < count && !isTrodden[place]);
    for (const place of walked) isTrodden[place] = 1;
    for (const place of walked) for (const other of placesAround(px(place), py(place), TRAIL * 2.5)) crowd[other] = 1;
  };
  const wayOf = (places: number[]): Point[] => places.slice(1).flatMap((place, i) => {
    const before = places[i]!, step = stepsMade.get(keyOf(before, place))!, forward = before < place ? step : [...step].reverse();
    return i ? forward.slice(1) : forward;
  });

  const mains = peaks.map((peak) => peak[0]!);
  for (const [a, b] of [...peaks.flatMap((peak) => pairs(peak.filter(({ isGoal }, i) => isGoal || !i))), ...pairs(mains)]) {
    const places = yield* search(a, b, GUESS.neighbour);
    if (places) tread(places);
    yield;
  }
  const far = ([a, b]: readonly [number, number]) => Math.hypot(mains[a]!.x - mains[b]!.x, mains[a]!.y - mains[b]!.y);
  for (const [a, b] of needs.filter(([a, b]) => a !== b && mains[a] && mains[b]).sort((one, other) => far(one) - far(other) || one[0] - other[0] || one[1] - other[1])) {
    const back = ways.get(`${b} ${a}`);
    if (back) { ways.set(`${a} ${b}`, [...back].reverse()); continue; }
    const places = yield* search(mains[a]!, mains[b]!, GUESS.need);
    if (!places) continue;
    tread(places);
    ways.set(`${a} ${b}`, wayOf(places));
    yield;
  }
  return { runs, ways };
}
