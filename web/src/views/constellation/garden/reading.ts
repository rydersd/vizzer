import type { Node } from "../model";
import { isCovered } from "./stones";
import type { GardenModel, Island, Stone } from "./types";

/** What the garden says in words. Nothing is only a picture. */

export interface Text { title: string; lines: string[]; /** What has to happen first. */ first?: string }

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
const STATE = { done: "Finished", open: "Not finished, and nothing is in its way", waiting: "Not finished, and waiting for another story" };

export function sizeText(size: number | null, sized: boolean): string {
  if (!sized) return "";
  if (size === null) return " Size not recorded.";
  return ` Size ${size} of 5${size === 5 ? ": it may need splitting" : ""}.`;
}

/** A story with its island's place in the list and its epic's title. */
export interface Found { story: Stone; island: number; formation: string | null }

export const findStories = ({ islands }: GardenModel): Map<number, Found> =>
  new Map(islands.flatMap(({ formations }, island) => formations.flatMap(({ title, stones }) => stones.map((story) => [story.index, { story, island, formation: title }] as const))));

export function storyText(model: GardenModel, stories: Map<number, Found>, { story, island: place, formation }: Found, node: Node, statusName: string): Text {
  const island = model.islands[place]!, needing = model.neededBy.get(story.index)?.length ?? 0;
  const first = [...story.needs.flatMap((index) => stories.get(index) ?? []).filter((needed) => needed.story.state !== "done")
    .map((needed) => needed.story.title + (needed.island === place ? "" : ` (${model.islands[needed.island]!.title})`)), ...story.others];
  const covered = isCovered(story, model.sized) ? " Sand lies over part of it for that reason." : "";
  return {
    title: story.title,
    lines: [`${STATE[story.state]}. ${island.title}${formation ? `, ${formation}` : ""}. Status: ${statusName || node.st || "unknown"}.${needing ? ` ${many(needing, "story needs", "stories need")} it.` : ""}${sizeText(story.size, model.sized)}${covered}`],
    ...(first.length ? { first: `Needs first: ${first.join("; ")}` } : {}),
  };
}

const tally = ({ total, done, waiting }: Island) =>
  `${done} of ${many(total, "story", "stories")} finished.${waiting ? ` ${many(waiting, "story waits", "stories wait")} for another.` : total > done ? " Nothing waits." : ""}`;

export function islandText(model: GardenModel, place: number): Text {
  const island = model.islands[place]!, open = [...island.needs].filter(([, { unfinished }]) => unfinished).sort((a, b) => b[1].unfinished - a[1].unfinished || a[0] - b[0]);
  const needs = island.needs.size
    ? `Needs ${many(island.needs.size, "other capability", "other capabilities")}${open.length ? `. Still unfinished there: ${open.map(([to, { unfinished }]) => `${unfinished} in ${model.islands[to]!.title}`).join(", ")}.` : ", and those stories are finished."}`
    : "Needs no other capability.";
  return { title: island.title, lines: [tally(island), `${needs} ${island.neededBy ? `${many(island.neededBy, "other capability needs", "other capabilities need")} it.` : "No other capability needs it."}`] };
}

/** What stands out in the whole garden. */
export function gardenText({ islands }: GardenModel): Text {
  const left = (island: Island) => island.total - island.done, most = islands.reduce((a, b) => (left(b) > left(a) ? b : a));
  if (!left(most)) return { title: "Every pebble is set", lines: ["Every story is finished."] };
  const stuck = islands.reduce((a, b) => (b.waiting * a.total > a.waiting * b.total ? b : a));
  return {
    title: `Most still to do: ${most.title}`,
    lines: [`${left(most)} of its ${many(most.total, "story is", "stories are")} not finished. ${stuck.waiting
      ? `The sand is roughest around ${stuck.title}: ${many(stuck.waiting, "story waits", "stories wait")} for another.`
      : "The sand is straight: no story waits for another."}`],
  };
}
