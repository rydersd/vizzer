import { layLinks, NAME_PADDING } from "./forest/links";
import { distance, TAU, type Point, type Point3 } from "./forest/numbers";
import type { Size, Projection } from "./forest/camera";

export interface StoryLinks {
  needs: ReadonlyMap<number, readonly number[]>;
  neededBy: ReadonlyMap<number, readonly number[]>;
}

export interface LinkPlace {
  at: Point3;
  title: string;
  group: number;
  done: boolean;
  draw(selected: boolean): void;
  ring?(): void;
}

interface Sheet {
  context: CanvasRenderingContext2D;
  view: Projection;
  size: Size;
  ratio: number;
  ink: string;
  paper: string;
  attention: string;
  labelFont: string;
  place(index: number): LinkPlace | null;
  groupTitle(index: number): string;
}

/** What a line between two stories bends toward: a place above them both. */
const above = (from: Point3, to: Point3, lift: number): Point3 => [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, Math.max(from[2], to[2]) + distance(from, to) * lift + 12];

export function drawLandLinks(sheet: Sheet, links: StoryLinks, pointed: number, selected: number): void {
  drawNeeds(sheet, pointed, links.needs.get(pointed) ?? []);
  drawSelected(sheet, selected, links);
}

/** Brings the pointed story and its needs forward, with a dot at each needed end. */
function drawNeeds({ context, view, ratio, ink, place }: Sheet, story: number, needs: readonly number[]): void {
  const own = place(story);
  if (!own) return;
  const seen = ([x, y, z]: Point3): Point => [view.x(x, y), view.y(x, y, z)], from = own.at;
  const others = needs.flatMap((index) => place(index) ?? []);
  for (const one of [own, ...others]) one.draw(false);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.strokeStyle = context.fillStyle = ink;
  context.lineWidth = 1.5;
  for (const other of others) {
    const to = other.at;
    context.beginPath();
    context.moveTo(...seen(from));
    context.quadraticCurveTo(...seen(above(from, to, 0.3)), ...seen(to));
    context.setLineDash(other.done ? [] : [7, 5]);
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    context.arc(...seen(to), 3.2, 0, TAU);
    context.fill();
  }
}

/** Keeps both directions visible, naming the ends that leave the sheet. */
function drawSelected({ context, view, ratio, size, ink, paper, attention, labelFont, place, groupTitle }: Sheet, story: number, { needs, neededBy }: StoryLinks): void {
  const own = place(story);
  if (!own) return;
  const from = own.at, seen = ([x, y, z]: Point3): Point => [view.x(x, y), view.y(x, y, z)];
  const ends = ([[needs, true], [neededBy, false]] as const).flatMap(([links, needed]) => (links.get(story) ?? []).flatMap((index) => {
    const other = place(index);
    return other ? [{ other, needed }] : [];
  }));
  for (const { other } of ends) other.draw(false);
  own.draw(true);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.font = `600 12px ${labelFont}`;
  const { lines, marks } = layLinks({ at: seen(from), title: own.title }, ends.map(({ other, needed }) => ({
    at: seen(other.at), bend: seen(above(from, other.at, needed ? 0.3 : 0.18)), grove: other.group, title: other.title, needed, broken: !(needed ? other : own).done,
  })), size, groupTitle, (text) => context.measureText(text).width);
  for (const { from: start, bend, to, needed, broken, dot } of lines) {
    context.strokeStyle = context.fillStyle = needed ? attention : ink;
    context.lineWidth = needed ? 1.8 : 1;
    context.beginPath();
    context.moveTo(...start);
    context.quadraticCurveTo(...bend, ...to);
    context.setLineDash(broken ? [7, 5] : []);
    context.stroke();
    context.setLineDash([]);
    if (!dot) continue;
    context.beginPath();
    context.arc(...to, 3.2, 0, TAU);
    context.fill();
  }
  own.ring?.();
  context.textAlign = "left";
  for (const { at: [x, y], toward: [u, v], text, left, top, width, height, needed } of marks) {
    context.fillStyle = needed ? attention : ink;
    context.beginPath();
    context.moveTo(x + u * 6, y + v * 6);
    context.lineTo(x - u * 5 - v * 5, y - v * 5 + u * 5);
    context.lineTo(x - u * 5 + v * 5, y - v * 5 - u * 5);
    context.closePath();
    context.fill();
    if (!text) continue;
    context.fillStyle = paper;
    context.fillRect(left, top, width, height);
    context.fillStyle = ink;
    context.fillText(text, left + NAME_PADDING, top + 14);
  }
}

