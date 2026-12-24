import type { ComponentType } from "react";

import { railRegions } from "./shell-rail";
import { topRegions } from "./shell-top";

/**
 * One area around the map (the story list, the counts, the live-work box, …).
 * The page's scripts hold the state and the rules; an area only draws its model
 * and calls its actions.
 */
export interface Region {
  /** The id of the page element the area fills. */
  container: string;
  Component: ComponentType<{ model: any; actions: any }>;
}

export const regions: Record<string, Region> = { ...railRegions, ...topRegions };
