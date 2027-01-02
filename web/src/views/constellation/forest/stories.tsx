import { useMemo } from "react";

import type { Grove } from "./model";
import { Stories as LandStories } from "../land-list";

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
  return <LandStories kind="forest" title={grove.title} stories={stories} {...{ isOpen, onToggle, selected, excluded, onStory }} />;
}
