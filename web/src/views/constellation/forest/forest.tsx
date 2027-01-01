import { useMemo, useRef } from "react";

import type { Snapshot } from "../model";
import { ForestMap, type MapControls } from "./forest-map";
import { buildForest, type Forest as ForestModel } from "./model";
import { useSeeds } from "./seeds";

function barestText({ barest, groves }: ForestModel): string {
  if (!barest) return "Nothing waits.";
  const { title, waiting, total } = barest;
  const waits = `${waiting} of ${total} ${total === 1 ? "story waits" : "stories wait"} for something unfinished.`;
  // A single grove has none to compare with.
  return groves.length === 1 ? waits : `“${title}” is the barest grove: ${waits}`;
}

/** A project as a forest: groves are capabilities, trees are epics, leaves are stories. */
export function Forest({ snapshot }: { snapshot: Snapshot }) {
  const { data, selected } = snapshot;
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const forest = useMemo(() => buildForest(data, snapshot.groveName), [data]);
  const leaves = useMemo(() => new Set(forest.groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves.map((leaf) => leaf.index)))), [forest]);
  const map = useRef<MapControls>(null);
  const [seeds, renew] = useSeeds(snapshot.storageScope, data.projectId ?? "");
  if (!forest.groves.length) return <section className="forest"><p className="forest-none">No delivery stories in this project.</p></section>;

  const story = data.nodes[selected];
  return <section className="forest" aria-label="Forest">
    <ol className="forest-list" aria-label="Groves, with finished stories">
      {forest.groves.map((grove) => <li key={grove.id}>
        <span className="forest-no">{grove.no}</span>
        <span className="forest-name">{grove.title}</span>
        <span className="forest-done">{grove.done} of {grove.total}</span>
      </li>)}
    </ol>
    <ForestMap forest={forest} seeds={seeds} hidden={!snapshot.entries.length} selected={selected} controls={map} />
    <div className="forest-foot">
      <p className="forest-text" role="status">
        {barestText(forest)}
        {story && !leaves.has(selected) && <> “{story.t}” is not in the forest, because it is not a delivery story.</>}
      </p>
      <div className="forest-buttons">
        <button type="button" onClick={() => map.current?.look("above")}>From above</button>
        <button type="button" onClick={() => map.current?.look("side")}>From the side</button>
        <button type="button" onClick={() => map.current?.look("whole")}>Whole forest</button>
        <button type="button" onClick={() => renew("land")}>New land</button>
        <button type="button" onClick={() => renew("trees")}>New trees</button>
      </div>
    </div>
  </section>;
}
