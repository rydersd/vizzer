import { TAU, clamp, lerp, type Random } from "../forest/numbers";

/**
 * The shapes a formation can take. Each gets the stones' reaches in building order and gives their places in the same
 * order: what other stories need comes first, so work still to do lies at the open end. Which one is used is chance.
 */

/** x, y and the direction the stone faces. */
export type Place = [number, number, number];

interface Form {
  fits(count: number): boolean;
  places(reaches: number[], random: Random): Place[];
}

/** Shares out stones over rows that hold `room(row)` each. */
function rowsOf(count: number, room: (row: number) => number): number[] {
  const rows: number[] = [];
  for (let left = count, row = 0; left > 0 && row < 400; row += 1) {
    const here = Math.min(left, room(row));
    rows.push(here);
    left -= here;
  }
  return rows;
}

/** Lays stones along a curve, each as far on as its neighbour's reach asks. */
function along(curve: (at: number) => [number, number], reaches: number[]): Place[] {
  let at = 0, here = curve(0);
  return reaches.map((reach, i) => {
    if (i) {
      const apart = reaches[i - 1]! + reach + 0.12;
      let next = here;
      for (let steps = 0; Math.hypot(next[0] - here[0], next[1] - here[1]) < apart && steps < 4000; steps += 1) next = curve(at += 0.012);
      here = next;
    }
    const ahead = curve(at + 0.02);
    return [here[0], here[1], Math.atan2(ahead[1] - here[1], ahead[0] - here[0])];
  });
}

const side = (random: Random) => (random() < 0.5 ? -1 : 1);
const polar = (angle: number, reach: number, facing: number): Place => [Math.cos(angle) * reach, Math.sin(angle) * reach, facing];

/** Full circles around one stone. */
function rings(count: number): Place[] {
  return rowsOf(count, (row) => (row ? Math.floor((TAU * row * 2.2) / 2.16) : 1)).flatMap((many, row) =>
    Array.from({ length: many }, (_, i) => {
      const angle = ((i + (row % 2) * 0.5) / many) * TAU;
      return polar(angle, row * 2.2, angle + Math.PI / 2);
    }));
}

export const FORMS = {
  spiral: {
    fits: (count) => count >= 7 && count <= 80,
    places(reaches, random) {
      const middling = Math.max(1.12, reaches.reduce((sum, reach) => sum + reach) / reaches.length);
      const grow = (2.3 * middling) / TAU, hand = side(random);
      return along((at) => {
        const angle = Math.sqrt(at * 2.2) * 2.4 + 1.2, reach = grow * angle + 0.35;
        return [Math.cos(angle) * reach, Math.sin(angle) * reach * hand];
      }, reaches);
    },
  },
  "open circle": {
    fits: (count) => count >= 6 && count <= 64,
    places(reaches, random) {
      const rows = reaches.length > 40 ? 3 : reaches.length > 18 ? 2 : 1, open = 0.86;
      const length = reaches.reduce((sum, reach) => sum + 2 * reach + 0.14, 0) / rows;
      const middle = Math.max(1.9, length / (TAU * open) + (rows - 1) * 0.4), hand = side(random);
      let at = 0;
      return reaches.map((reach, i) => {
        const row = i % rows, angle = ((at + reach) / length / rows) * TAU * open * hand;
        at += 2 * reach + 0.14;
        return polar(angle, middle + (row - (rows - 1) / 2) * 2.05, angle + Math.PI / 2);
      });
    },
  },
  rings: { fits: (count) => count >= 7, places: (reaches) => rings(reaches.length) },
  sunflower: {
    fits: (count) => count >= 12,
    places(reaches, random) {
      let filled = 0;
      const hand = side(random);
      return reaches.map((reach, i) => {
        filled += reach * reach;
        const angle = i * 2.39996 * hand;
        return polar(angle, Math.sqrt(filled - reach * reach * 0.6) * 1.14, angle);
      });
    },
  },
  crescent: {
    fits: (count) => count >= 6 && count <= 70,
    places(reaches) {
      const count = reaches.length, rows = clamp(Math.round(Math.sqrt(count / 3.4)), 1, 5), half = 1.45;
      let places: Place[] = [];
      for (let radius = 2.55; places.length < count && radius < 90; radius += 0.15) {
        places = [];
        for (let row = 0; row < rows; row += 1) {
          const reach = radius - row * 2.02 + (rows - 1) * 0.9, wide = half * (1 - 0.62 * (row / rows) ** 1.3);
          const room = reach > 1 ? Math.floor((2 * wide * reach) / 2.14) : 0;
          for (let i = 0; i < room; i += 1) {
            const angle = room > 1 ? lerp(-wide, wide, i / (room - 1)) : 0;
            places.push(polar(angle, reach, angle + Math.PI / 2));
          }
        }
      }
      return places.sort((a, b) => a[2] - b[2]).slice(0, count);
    },
  },
  shell: {
    fits: (count) => count >= 6,
    places(reaches) {
      const open = 2.15;
      return rowsOf(reaches.length, (row) => (row ? Math.floor((open * row * 2.12) / 2.14) + 1 : 1)).flatMap((many, row) =>
        Array.from({ length: many }, (_, i) => {
          const angle = many > 1 ? lerp(-open / 2, open / 2, i / (many - 1)) : 0;
          return polar(angle, row * 2.12, angle + Math.PI / 2);
        }));
    },
  },
  stream: {
    fits: (count) => count >= 5 && count <= 44,
    places(reaches, random) {
      const count = reaches.length, rows = clamp(Math.round(Math.sqrt(count / 4.2)), 1, 4), length = (count / rows) * 2.14, hand = side(random);
      const curve = (at: number) => Math.sin((at / length) * TAU) * length * 0.13 * hand;
      return reaches.map((_, i) => {
        const row = i % rows, at = (Math.floor(i / rows) + (row % 2) * 0.5) * 2.14;
        const facing = Math.atan2(curve(at + 0.05) - curve(at), 0.05), aside = (row - (rows - 1) / 2) * 1.98;
        return [at - Math.sin(facing) * aside, curve(at) + Math.cos(facing) * aside, facing];
      });
    },
  },
  lattice: {
    fits: (count) => count >= 9,
    places(reaches) {
      const wide = Math.ceil(Math.sqrt(reaches.length)), places: Place[] = [];
      for (let row = 0; row < 2 * wide; row += 1) {
        for (let i = Math.max(0, row - wide + 1); i <= Math.min(row, wide - 1); i += 1) {
          if (places.length < reaches.length) places.push([(i - (row - i)) * 1.56, row * 1.56, Math.PI / 4]);
        }
      }
      return places;
    },
  },
  whirl: {
    fits: (count) => count >= 11 && count <= 90,
    places(reaches, random) {
      const arms = reaches.length < 16 ? 3 : reaches.length < 34 ? 5 : 7, hand = side(random), first = Math.max(2.1, (arms * 2.2) / TAU);
      return reaches.map((_, i) => {
        if (!i) return [0, 0, 0];
        const step = Math.floor((i - 1) / arms);
        const angle = ((((i - 1) % arms) / arms) * TAU + Math.log(1 + step * 0.42) * 1.5) * hand;
        return polar(angle, first + step * 2.05, angle + hand * 0.7);
      });
    },
  },
  turtle: {
    fits: (count) => count >= 13 && count <= 64,
    places(reaches) {
      const count = reaches.length, foot = count >= 36 ? 3 : count >= 22 ? 2 : 1, head = count >= 22 ? 3 : 1;
      const body = rings(count - foot * 4 - 1 - head).map(([x, y, facing]): Place => [x * 1.12, y * 0.94, facing]);
      const edge = Math.max(...body.map(([x, y]) => Math.hypot(x, y))) + 1.6, places = [...body];
      for (let toe = 0; toe < foot; toe += 1) {
        for (const angle of [0.82, -0.82, Math.PI - 0.82, Math.PI + 0.82]) {
          const reach = edge + 0.35 + toe * 1.95;
          places.push([Math.cos(angle) * reach * 1.06, Math.sin(angle) * reach, angle + (toe ? 0.25 : 0) * Math.sign(Math.sin(angle))]);
        }
      }
      const nose = edge + 0.9;
      places.push([-nose, 0, 0]);
      if (head === 3) places.push([nose, 0, 0], [nose + 1.85, 1.02, 0.2], [nose + 1.85, -1.02, -0.2]);
      else places.push([nose + 0.1, 0, 0]);
      return places;
    },
  },
  group: {
    fits: (count) => count <= 6,
    places(reaches, random) {
      const count = reaches.length, first: Place = [0, 0, random() * TAU];
      const turn = count < 4 ? 2.1 + random() * 0.5 : TAU / (count - 1), start = random() * TAU;
      return [first, ...reaches.slice(1).map((reach, i) => {
        const angle = start + i * turn + (random() - 0.5) * 0.25;
        return polar(angle, reaches[0]! + reach + 0.16 + random() * 0.2, angle + Math.PI / 2);
      })];
    },
  },
} satisfies Record<string, Form>;

export type FormName = keyof typeof FORMS;
export const FORM_NAMES = Object.keys(FORMS) as FormName[];
