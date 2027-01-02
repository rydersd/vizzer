import { useLayoutEffect, useRef, useState } from "react";
import type { Snapshot } from "./model";
import type { LeafState } from "./forest/model";
import type { StoryLinks } from "./land-links";

const STATE = { done: "Finished", open: "Unfinished, with nothing in its way", waiting: "Waiting" };

/** So many linked stories without a mark are named below the map. The story panel lists them all. */
const NAMED = 3;

/** What a story is and what it waits for, beside its mark. */
export function StoryCard({ story, low, state, size, needs, snapshot: { data, groveName }, kind }: { story: number; low: boolean; state: LeafState; size?: number | null; needs: readonly number[]; snapshot: Snapshot; kind: "forest" | "peaks" }) {
  const card = useRef<HTMLDivElement>(null), [room, setRoom] = useState(Infinity);
  // The pointer cannot reach the card to scroll it. What does not fit is counted, on a last line kept free for that.
  useLayoutEffect(() => {
    const box = card.current;
    if (!box || box.scrollHeight <= box.clientHeight) return;
    const needs = [...box.querySelectorAll(`.${kind}-needs span`)], line = parseFloat(getComputedStyle(box).lineHeight);
    const end = box.getBoundingClientRect().bottom - parseFloat(getComputedStyle(box).paddingBottom) - line;
    // A box of text ends with its letters. The line around it ends a little lower, or higher in a tall font.
    const lineEnd = (need: Element) => { const { bottom, height } = [...need.getClientRects()].at(-1)!; return bottom + (line - height) / 2; };
    setRoom(needs.filter((need) => lineEnd(need) <= end).length);
  }, []);
  const node = data.nodes[story];
  if (!node) return null;
  const first = needs.flatMap((index) => {
    const needed = data.nodes[index]!;
    return needed.g === "shipped" ? [] : [(needed.c ?? "") === (node.c ?? "") ? needed.t : `${needed.t} (${groveName(needed.c ?? "")})`];
  });
  return <div className={`${kind}-card`} ref={card} data-top={low || undefined}>
    <strong>{node.t}</strong>
    <p>{STATE[state]}. {[groveName(node.c ?? ""), ...(node.e ? [node.e] : [])].join(", ")}.{size !== undefined && (size ? ` Size ${size} of 5${size === 5 && kind === "peaks" && state !== "done" ? ": it may need splitting" : ""}.` : " Size not recorded.")}{node.st && ` Status: ${node.st}.`}</p>
    {first.length > 0 && <p className={`${kind}-needs`}>{state === "done" ? "It needs, still unfinished: " : "Needs first: "}{first.slice(0, room).map((need, place) => <span key={place}>{place > 0 && "; "}{need}</span>)}
      {first.length > room && `; and ${first.length - room} more`}</p>}
  </div>;
}

/** Names linked work that the drawing has no place for. */
export function unplacedLinks(selected: number, placed: ReadonlySet<number>, { needs, neededBy }: StoryLinks, { nodes }: Snapshot["data"]): string[] {
  if (!placed.has(selected)) return [];
  const names = (indexes: number[]) => indexes.slice(0, NAMED).map((index) => `“${nodes[index]!.t}”`).join(", ") + (indexes.length > NAMED ? ` and ${indexes.length - NAMED} more` : "");
  return ([["it needs", needs], ["it is needed by", neededBy]] as const).flatMap(([how, links]) => {
    const others = (links.get(selected) ?? []).filter((index) => !placed.has(index));
    return others.length ? [`${how} ${names(others)}`] : [];
  });
}
