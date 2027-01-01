import { useMemo } from "react";

import type { Grove, LeafState } from "./model";

const WORD: Record<LeafState, string> = { done: "finished", open: "open", waiting: "waiting" };

interface Props {
  grove: Grove;
  isOpen: boolean;
  onToggle: () => void;
  selected: number;
  /** Stories the filters exclude. They stay, and say so. */
  excluded: ReadonlySet<number>;
  onStory: (story: number, entry: HTMLElement) => void;
}

/** The stories of the chosen grove, below its row: the way to a leaf without a pointer. */
export function Stories({ grove, isOpen, onToggle, selected, excluded, onStory }: Props) {
  // By title. In the order of the trees they would look shuffled.
  const stories = useMemo(() => grove.trees.flatMap((tree) => tree.leaves).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }) || a.index - b.index), [grove]);
  return <div className="forest-stories">
    <button type="button" aria-expanded={isOpen} onClick={onToggle}>Stories</button>
    {isOpen && <ul aria-label={`Stories of “${grove.title}”`}>
      {stories.map(({ index, id, title, state }) => {
        const isOut = excluded.has(index);
        return <li key={id}>
          <button type="button" data-state={state} data-out={isOut || undefined} aria-current={index === selected || undefined}
            aria-label={`${title}, ${WORD[state]}${isOut ? ", filtered out" : ""}`} onClick={(event) => onStory(index, event.currentTarget)}>
            {title}
            {isOut && <small> filtered out</small>}
          </button>
        </li>;
      })}
    </ul>}
  </div>;
}
