import { useEffect, useMemo, useRef, useState } from "react";

import type { Snapshot } from "../model";
import { ForestMap, type MapControls } from "./forest-map";
import { buildForest, type Forest as ForestModel, type Grove } from "./model";
import { useSeeds } from "./seeds";

function barestText({ barest, groves }: ForestModel): string {
  if (!barest) return "Nothing waits.";
  const { title, waiting, total } = barest;
  const waits = `${waiting} of ${total} ${total === 1 ? "story waits" : "stories wait"} for something unfinished.`;
  // A single grove has none to compare with.
  return groves.length === 1 ? waits : `“${title}” is the barest grove: ${waits}`;
}

const groveText = ({ title, done, total }: Grove) => `“${title}”: ${done} of ${total} ${total === 1 ? "story is" : "stories are"} finished.`;

/** A project as a forest: groves are capabilities, trees are epics, leaves are stories. */
export function Forest({ snapshot }: { snapshot: Snapshot }) {
  const { data, selected } = snapshot;
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const forest = useMemo(() => buildForest(data, snapshot.groveName), [data]);
  const leaves = useMemo(() => new Set(forest.groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves.map((leaf) => leaf.index)))), [forest]);
  const map = useRef<MapControls>(null);
  const [seeds, renew] = useSeeds(snapshot.storageScope, data.projectId ?? "");
  const [chosen, choose] = useState<string | null>(null), inside = forest.groves.findIndex(({ id }) => id === chosen), grove = forest.groves[inside];
  const enter = (index: number) => { choose(forest.groves[index]!.id); map.current?.enter(index); };
  const leave = () => { choose(null); map.current?.look("whole"); };
  const isInside = grove !== undefined;
  useEffect(() => {
    if (!isInside) return;
    // On the document, so that an open menu or panel takes its Escape first and the page's own search and map come after.
    const escape = (event: KeyboardEvent) => {
      const typed = event.target instanceof HTMLInputElement && event.target.value;
      if (event.key !== "Escape" || event.defaultPrevented || typed || document.getElementById("dossier")?.classList.contains("open")) return;
      event.preventDefault();
      leave();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [isInside]);
  if (!forest.groves.length) return <section className="forest"><p className="forest-none">No delivery stories in this project.</p></section>;

  const story = data.nodes[selected];
  return <section className="forest" aria-label="Forest">
    <ol className="forest-list" aria-label="Groves, with finished stories">
      {forest.groves.map(({ id, no, title, done, total }, index) => <li key={id}>
        <button type="button" aria-current={index === inside || undefined} onClick={() => enter(index)}>
          <span className="forest-no">{no}</span>
          <span className="forest-name">{title}</span>
          <span className="forest-done">{done} of {total}</span>
        </button>
      </li>)}
    </ol>
    <ForestMap forest={forest} seeds={seeds} hidden={!snapshot.entries.length} selected={selected} inside={inside} onGrove={enter} controls={map} />
    <div className="forest-foot">
      <p className="forest-text" role="status">
        {grove ? groveText(grove) : barestText(forest)}
        {story && !leaves.has(selected) && <> “{story.t}” is not in the forest, because it is not a delivery story.</>}
      </p>
      <div className="forest-buttons">
        <button type="button" onClick={() => map.current?.look("above")}>From above</button>
        <button type="button" onClick={() => map.current?.look("side")}>From the side</button>
        <button type="button" onClick={leave}>Whole forest</button>
        <button type="button" onClick={() => renew("land")}>New land</button>
        <button type="button" onClick={() => renew("trees")}>New trees</button>
      </div>
    </div>
  </section>;
}
