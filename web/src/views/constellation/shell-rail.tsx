import type { Region } from "./shell";
import { BulkPlan, FocusExit, RailMenu } from "./rail-overlays";
import { Rail } from "./rail-list";

/** The story list on the left and what grows out of it. */
export const railRegions: Record<string, Region> = {
  rail: { container: "rail", Component: Rail },
  "rail-menu": { container: "vizzer-react-rail-menu", Component: RailMenu },
  "bulk-plan": { container: "vizzer-react-bulk-plan", Component: BulkPlan },
  "focus-exit": { container: "vizzer-react-focus-exit", Component: FocusExit },
};
