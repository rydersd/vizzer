import type { LeafState } from "../forest/model";

/** What the parts of the garden hand to each other. Islands are clusters, formations are epics, stones are stories. */

export type Point = [number, number];

export interface Stone {
  /** The story's place in the page's node list. */
  index: number;
  id: string;
  title: string;
  state: LeafState;
  /** The stories it needs, as places in the node list. */
  needs: number[];
  /** Titles of unfinished things it needs that are not in the garden, such as a reference page. */
  others: string[];
  /** The shared size from 1 to 5, or null when none is recorded. */
  size: number | null;
}

export interface Formation {
  id: string;
  /** The epic's title, or null for stories joined by dependencies and for loose stones. */
  title: string | null;
  loose: boolean;
  stones: Stone[];
}

export interface Island {
  no: number;
  id: string;
  title: string;
  formations: Formation[];
  total: number;
  done: number;
  waiting: number;
  /** Islands it needs, by their place in the list, with how many of the needed stories are unfinished. */
  needs: Map<number, { all: number; unfinished: number }>;
  /** How many other islands need it. */
  neededBy: number;
}

export interface GardenModel {
  /** Seeds every random choice, so two projects never share a garden. */
  project: string;
  islands: Island[];
  /** False while the project has no size at all: then every stone is whole and equally large. */
  sized: boolean;
  /** The stories that need a story, both as places in the node list. */
  neededBy: Map<number, number[]>;
}

/** Chosen with "New garden" and "New formations", and kept for the project in this browser. */
export interface Seeds { garden: string; formations: string }

export interface PlacedStone {
  story: Stone;
  /** Its island's place in the list. */
  island: number;
  /** The title of its formation, or null. */
  formation: string | null;
  /** Middle and reach in the bed's units. */
  x: number;
  y: number;
  r: number;
  turn: number;
  /** Corners around the middle in a circle of radius 1, and how broad that shape is. */
  outline: Point[];
  breadth: number;
  kind: StoneKind;
  tint: number;
  seed: number;
  /** An unfinished story without a size, in a project that has sizes: sand lies over part of it. */
  covered: boolean;
}

export type StoneKind = "basalt" | "granite" | "banded" | "ringed" | "pale" | "veined" | "ochre" | "schist" | "flecked";

export interface PlacedIsland {
  island: Island;
  x: number;
  y: number;
  /** The reach of its outermost ring. */
  radius: number;
  /** Distance from the middle in RIM_STEPS directions: the shore first, then every raked ring. */
  rims: number[][];
  /** Share of finished stories, and how rough the sand near it is, both 0 to 1. */
  finished: number;
  rough: number;
  stones: PlacedStone[];
}

export const RIM_STEPS = 144;

/** The whole garden, worked out without any drawing code: the line-drawn garden uses it too. */
export interface Layout {
  width: number;
  height: number;
  /** Distance between two furrows. */
  gap: number;
  islands: PlacedIsland[];
  /** Every stone by its story's place in the node list. */
  stones: Map<number, PlacedStone>;
}

/** The point of the bed in the middle of the view, the zoom, and the turn in radians. The view is always from straight above. */
export interface Camera { x: number; y: number; zoom: number; turn: number }
export interface Size { width: number; height: number }
export type Look = "sand" | "ink";
