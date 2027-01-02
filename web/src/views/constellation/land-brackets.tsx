import { useEffect, useState, type RefObject } from "react";
import type { GroveNeed } from "./forest/model";

interface Item { no: number; title: string; needs: GroveNeed[] }

/** Where the rows of the list are, in pixels from the corner of the view. */
export interface Rows {
  /** The right edge of the list. */
  right: number;
  top: number;
  bottom: number;
  /** The middle of each row. A row scrolled out of sight lies above or below the list. */
  middles: number[];
}

/** Measures the rows of the list as they are now. */
export function measureRows(list: HTMLElement): Rows {
  const corner = list.parentElement!.getBoundingClientRect(), { right, top, bottom } = list.getBoundingClientRect();
  return {
    right: right - corner.left, top: top - corner.top + list.clientTop, bottom: bottom - corner.top,
    middles: [...list.querySelectorAll(":scope > li > button")].map((row) => { const box = row.getBoundingClientRect(); return (box.top + box.bottom) / 2 - corner.top; }),
  };
}

/** Tracks changes in the list, including when its stories fold or unfold. */
export function useRows(list: RefObject<HTMLOListElement | null>, items: readonly Item[]): Rows | null {
  const [rows, setRows] = useState<Rows | null>(null);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => setRows(measureRows(box)), sizes = new ResizeObserver(measure);
    sizes.observe(box);
    for (const row of box.children) sizes.observe(row);
    box.addEventListener("scroll", measure, { passive: true });
    return () => { sizes.disconnect(); box.removeEventListener("scroll", measure); };
  }, [items]);
  return rows;
}

/** The places of the bracket's parts, from the left of the gutter. */
const ARM = 4, RING = 4, SPINE = 20, EDGE = 6;
const named = (title: string, done: boolean) => `“${title}” (${done ? "finished" : "not finished"})`;

/** A bracket beside the list: a ring at the chosen item and an arm to each item it needs, broken while something there is unfinished. */
export function Bracket({ items: groves, inside, rows, kind }: { items: Item[]; inside: number; rows: Rows; kind: "forest" | "peaks" }) {
  const own = groves[inside]!, { top, bottom, middles } = rows, height = bottom - top;
  const inList = (y: number) => y >= 0 && y <= height, place = (grove: number) => middles[grove]! - top;
  const arms: { groves: number[]; y: number; done: boolean; edge?: "above" | "below" }[] = [];
  for (const { grove, done } of own.needs) {
    const y = place(grove);
    if (inList(y)) { arms.push({ groves: [grove], y, done }); continue; }
    // All that are out of sight on one side share an arm at the edge.
    const edge = y < 0 ? "above" : "below", same = arms.find((arm) => arm.edge === edge);
    if (same) { same.groves.push(grove); same.done &&= done; } else arms.push({ groves: [grove], y: edge === "above" ? EDGE : height - EDGE, done, edge });
  }
  const y = Math.min(height - EDGE, Math.max(EDGE, place(inside))), isSeen = inList(place(inside)), ends = [y, ...arms.map((arm) => arm.y)];
  return <svg className={`${kind}-bracket`} role="img" style={{ left: rows.right, top, height }}
    aria-label={`“${own.title}” needs ${own.needs.map(({ grove, done }) => named(groves[grove]!.title, done)).join(", ")}`}>
    {isSeen && <circle data-ring="" cx={ARM + RING} cy={y} r={RING} />}
    {isSeen && <path d={`M${ARM + 2 * RING} ${y}H${SPINE}`} />}
    <path d={`M${SPINE} ${Math.min(...ends)}V${Math.max(...ends)}`} />
    {arms.map((arm) => <path key={arm.groves.join()} data-arm={arm.groves.map((grove) => groves[grove]!.no).join(" ")} data-edge={arm.edge} data-unfinished={arm.done ? undefined : ""} d={`M${SPINE} ${arm.y}H${ARM}`} />)}
  </svg>;
}
