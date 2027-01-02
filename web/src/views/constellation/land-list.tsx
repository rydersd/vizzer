import { useLayoutEffect, useMemo, useRef, useId } from "react";
import type { LeafState } from "./forest/model";

const WORD: Record<LeafState, string> = { done: "finished", open: "open", waiting: "waiting" };

export interface Entry { index: number; id: string; title: string; state: LeafState }
export interface Group { id: string; title: string; stories: Entry[] }

/** Keep the set stable when a search changes but the same stories remain shown. */
export function useExcluded(stories: ReadonlySet<number>, entries: readonly { index: number }[]): ReadonlySet<number> {
  const shown = new Set(entries.map(({ index }) => index)), key = [...stories].filter((index) => !shown.has(index)).join(" ");
  return useMemo(() => new Set(key ? key.split(" ").map(Number) : []), [key]);
}

const NONE: ReadonlySet<number> = new Set();
/** The stories that a filter or search leaves, or none while nothing is left out. */
export const foundOf = (stories: ReadonlySet<number>, excluded: ReadonlySet<number>): ReadonlySet<number> =>
  (excluded.size ? new Set([...stories].filter((index) => !excluded.has(index))) : NONE);

/** How many stories of a row match, beside its name. Nothing without a match. */
export const Matches = ({ count }: { count: number }) => (count > 0 ? <span className="land-matches">{count} match</span> : null);

interface Props {
  kind: "forest" | "peaks";
  title: string;
  stories: Entry[];
  groups?: Group[];
  isOpen: boolean;
  onToggle: () => void;
  selected: number;
  excluded?: ReadonlySet<number>;
  onStory: (story: number, entry: HTMLElement) => void;
  pointed?: number;
  onMark?: (story: number) => void;
}

/** A folding list with its own scrolling box, so the other rows stay near. */
export function Stories({ kind, title, stories, groups, isOpen, onToggle, selected, excluded, onStory, pointed, onMark }: Props) {
  const box = useRef<HTMLDivElement>(null), heading = useId();
  /** The entries under the mouse and with the keyboard's focus. Either can end without the other, and the mouse comes first. */
  const at = useRef({ mouse: -1, keys: -1 });
  const mark = (change: Partial<typeof at.current>) => {
    Object.assign(at.current, change);
    onMark?.(at.current.mouse >= 0 ? at.current.mouse : at.current.keys);
  };
  useLayoutEffect(() => {
    const scroll = box.current, entry = scroll?.querySelector<HTMLElement>("[data-marked]");
    if (!scroll || !entry) return;
    // Scroll only this box, even if the peak itself is outside the visible list.
    const outer = scroll.getBoundingClientRect(), inner = entry.getBoundingClientRect();
    if (inner.top < outer.top) scroll.scrollTop += inner.top - outer.top;
    else if (inner.bottom > outer.bottom) scroll.scrollTop += inner.bottom - outer.bottom;
  }, [pointed, isOpen, groups]);
  const entries = (items: Entry[]) => items.map(({ index, id, title, state }) => {
    const isOut = excluded?.has(index);
    return <li key={id}>
      <button type="button" data-state={state} data-out={isOut || undefined} aria-current={index === selected || undefined}
        data-marked={index === pointed || undefined} aria-label={`${title}, ${WORD[state]}${isOut ? ", filtered out" : ""}`}
        onPointerEnter={onMark && ((event) => { if (event.pointerType !== "touch") mark({ mouse: index }); })}
        onPointerLeave={onMark && (() => mark({ mouse: -1 }))} onFocus={onMark && ((event) => { if (event.currentTarget.matches(":focus-visible")) mark({ keys: index }); })} onBlur={onMark && (() => mark({ keys: -1 }))}
        onClick={(event) => onStory(index, event.currentTarget)}>
        {title}
        {isOut && <small> filtered out</small>}
      </button>
    </li>;
  });
  return <div className={`${kind}-stories`}>
    <button type="button" aria-expanded={isOpen} onClick={() => { mark({ mouse: -1, keys: -1 }); onToggle(); }}>Stories</button>
    {isOpen && (kind === "forest" ? <ul aria-label={`Stories of “${title}”`}>{entries(stories)}</ul> :
      <div className="peaks-story-box" ref={box} aria-label={`Stories of “${title}”`} role="group">
        {groups ? groups.map((group, index) => <div key={group.id} role="group" aria-labelledby={`${heading}-${index}`}>
          <h3 id={`${heading}-${index}`}>{group.title}</h3>
          <ul>{entries(group.stories)}</ul>
        </div>) : <ul>{entries(stories)}</ul>}
      </div>)}
  </div>;
}
