import { clamp, lerp, type Point } from "./numbers";

/** Lays out the links of the selected story: lines between leaves in sight, and names at the edge of the map for the others. */

export interface End {
  at: Point;
  /** What the line bends toward on its way from the selected leaf. */
  bend: Point;
  grove: number;
  title: string;
  /** The selected story needs it. Otherwise it needs the selected story. */
  needed: boolean;
  /** The one of the two that is needed is not finished. */
  broken: boolean;
}
export interface LinkLine { from: Point; bend: Point; to: Point; needed: boolean; broken: boolean; dot: boolean }
/** An arrowhead at the edge of the map, with a name beside it. Where there is no room for the name it is empty. */
export interface Mark { at: Point; toward: Point; text: string; left: number; top: number; width: number; height: number; needed: boolean }

/** How far from the edge of the map an arrowhead stands. */
const EDGE = 12;
const ARROW = 7, NAME = { height: 20, most: 220, gap: 4 };
/** The padding of a name on both sides. */
export const NAME_PADDING = 6;
/** What is left of a line when both of its ends are out of sight. */
const STUB = 30;
/** Ends in one grove share a name while they lie within 60 degrees of each other: the cosine of that. */
const SAME_WAY = 0.5;
/** How far lines to one place bend, as a share of their length, so that they can be told apart. */
const BENDS = [0.14, -0.14, 0.26, -0.26];

/** Cuts a text to the room a name has. */
function shorten(text: string, measure: (text: string) => number): string {
  const most = NAME.most - 2 * NAME_PADDING;
  if (measure(text) <= most) return text;
  let length = Math.floor((text.length * most) / measure(text));
  while (length > 1 && measure(`${text.slice(0, length).trimEnd()}…`) > most) length -= 1;
  return `${text.slice(0, length).trimEnd()}…`;
}

interface Box { left: number; top: number; width: number; height: number }
const meet = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

export function layLinks(own: { at: Point; title: string }, ends: End[], { width, height }: { width: number; height: number },
  groveTitle: (grove: number) => string, measure: (text: string) => number): { lines: LinkLine[]; marks: Mark[] } {
  const right = width - EDGE, bottom = height - EDGE, middle: Point = [width / 2, height / 2];
  const inSight = ([x, y]: Point) => x >= EDGE && x <= right && y >= EDGE && y <= bottom;
  const lines: LinkLine[] = [], marks: Mark[] = [], taken: Box[] = [];
  if (right <= EDGE || bottom <= EDGE) return { lines, marks };

  /** Marks the edge where the way from one place to another leaves the map. Names that would meet move along the edge. */
  const mark = (from: Point, to: Point, title: string, needed: boolean): Mark => {
    const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy) || 1;
    const across = dx ? ((dx > 0 ? right : EDGE) - from[0]) / dx : Infinity, down = dy ? ((dy > 0 ? bottom : EDGE) - from[1]) / dy : Infinity;
    const leaves: Point = [from[0] + dx * Math.min(across, down), from[1] + dy * Math.min(across, down)], atSide = across <= down;
    const text = shorten(title, measure), size = { width: measure(text) + 2 * NAME_PADDING, height: NAME.height };
    const place = (step: number, flip: boolean): Mark => {
      const x = atSide ? leaves[0] : clamp(leaves[0] + step, EDGE, right), y = atSide ? clamp(leaves[1] + step, EDGE, bottom) : leaves[1];
      // Beside the arrowhead, on the side the line does not come from.
      const after = (atSide ? dy <= 0 : dx <= 0) === flip;
      const left = atSide ? (x > middle[0] ? x + ARROW - size.width : x - ARROW) : after ? x + ARROW + NAME.gap : x - ARROW - NAME.gap - size.width;
      const top = atSide ? (after ? y + ARROW + NAME.gap : y - ARROW - NAME.gap - size.height) : y > middle[1] ? y + ARROW - size.height : y - ARROW;
      return { at: [x, y], toward: [dx / length, dy / length], text, left, top, ...size, needed };
    };
    const arrowOf = ({ at: [x, y] }: Mark): Box => ({ left: x - ARROW, top: y - ARROW, width: 2 * ARROW, height: 2 * ARROW });
    const fits = (one: Mark) => one.left >= 0 && one.top >= 0 && one.left + one.width <= width && one.top + one.height <= height
      && !taken.some((box) => meet(box, one) || meet(box, arrowOf(one)));
    let found: Mark | undefined;
    for (let step = 0; step < (atSide ? height : width) && !found; step += NAME.height / 2) {
      found = [place(step, false), place(step, true), place(-step, false), place(-step, true)].find(fits);
    }
    if (found) taken.push(found);
    found ??= { ...place(0, false), text: "", width: 0, height: 0 };
    taken.push(arrowOf(found));
    marks.push(found);
    return found;
  };

  const ownSeen = inSight(own.at), from = ownSeen ? own.at : mark(middle, own.at, own.title, true).at;
  /** Ends out of sight in one grove, and in about the same direction. */
  const away: { grove: number; way: Point; group: End[] }[] = [], origin = ownSeen ? from : middle;
  for (const end of ends) {
    const { at, needed, broken, grove } = end;
    if (!inSight(at)) {
      const length = Math.hypot(at[0] - origin[0], at[1] - origin[1]), way: Point = [(at[0] - origin[0]) / length, (at[1] - origin[1]) / length];
      const same = away.find((other) => other.grove === grove && other.way[0] * way[0] + other.way[1] * way[1] > SAME_WAY);
      if (same) same.group.push(end);
      else away.push({ grove, way, group: [end] });
    } else lines.push({ from, bend: ownSeen ? end.bend : [(from[0] + at[0]) / 2, (from[1] + at[1]) / 2], to: at, needed, broken, dot: needed });
  }
  for (const { grove, group } of away) {
    const mean: Point = [group.reduce((sum, { at }) => sum + at[0], 0) / group.length, group.reduce((sum, { at }) => sum + at[1], 0) / group.length];
    // The ends of a group may lie past two neighbouring edges, with their middle in sight.
    const goal = inSight(mean) ? group[0]!.at : mean;
    const { at, toward: [u, v] } = mark(origin, goal, group.length > 1 ? `${group.length} in ${groveTitle(grove)}` : group[0]!.title, group.some(({ needed }) => needed));
    const start: Point = ownSeen ? from : [at[0] - u * STUB, at[1] - v * STUB], length = Math.hypot(at[0] - start[0], at[1] - start[1]);
    [[true, false], [true, true], [false, false], [false, true]]
      .filter(([needed, broken]) => group.some((end) => end.needed === needed && end.broken === broken))
      .forEach(([needed, broken], i) => lines.push({
        from: start, bend: [lerp(start[0], at[0], 0.5), clamp(lerp(start[1], at[1], 0.5) - length * BENDS[i]!, 0, height)], to: at, needed: needed!, broken: broken!, dot: false,
      }));
  }
  return { lines, marks };
}
