import { useMemo } from "react";

import type { Snapshot } from "../model";
import { buildPeaks, type Peaks as PeaksModel } from "./model";
import { PeaksMap } from "./peaks-map";
import { useSeeds } from "./seeds";

function mostLeftText({ mostLeft }: PeaksModel): string {
  if (!mostLeft) return "Everything is finished.";
  const { title, total, done } = mostLeft;
  return `“${title}” has the most left: ${total - done} of ${total} ${total === 1 ? "story is" : "stories are"} not finished.`;
}

/** A project as mountains: peaks are capabilities, cairns are epics, stones are stories. */
export function Peaks({ snapshot }: { snapshot: Snapshot }) {
  const { data, selected } = snapshot;
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const peaks = useMemo(() => buildPeaks(data, snapshot.groveName), [data]);
  const stones = useMemo(() => new Set(peaks.peaks.flatMap((peak) => peak.cairns.flatMap((cairn) => cairn.stones.map((stone) => stone.index)))), [peaks]);
  const [seeds, renew] = useSeeds(snapshot.storageScope, data.projectId ?? "");
  const story = data.nodes[selected];
  const elsewhere = story && !stones.has(selected) && <> “{story.t}” is not on a peak, because it is not a delivery story.</>;
  if (!peaks.peaks.length) return <section className="peaks"><p className="peaks-none" role="status">No delivery stories in this project.{elsewhere}</p></section>;

  return <section className="peaks" aria-label="Peaks">
    <ol className="peaks-list" aria-label="Peaks, with finished stories">
      {peaks.peaks.map((peak) => <li key={peak.id}>
        <span className="peaks-no">{peak.no}</span>
        <span className="peaks-name">{peak.title}</span>
        <span className="peaks-done">{peak.done} of {peak.total}</span>
      </li>)}
    </ol>
    <PeaksMap peaks={peaks} seeds={seeds} hidden={!snapshot.entries.length} />
    <div className="peaks-foot">
      <p className="peaks-text" role="status">
        {mostLeftText(peaks)}
        {elsewhere}
      </p>
      <div className="peaks-buttons">
        <button type="button" onClick={() => renew("land")}>New land</button>
        <button type="button" onClick={() => renew("stones")}>New stones</button>
      </div>
    </div>
  </section>;
}
