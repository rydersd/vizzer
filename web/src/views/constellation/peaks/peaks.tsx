import { useEffect, useMemo, useRef, useState } from "react";

import { StoryCard, unplacedLinks } from "../land-story";
import { useViewActions } from "../parts";
import type { Snapshot } from "../model";
import { buildPeaks, type Peak, type Peaks as PeaksModel } from "./model";
import { PeaksMap, type MapControls } from "./peaks-map";
import { useSeeds } from "./seeds";

function mostLeftText({ mostLeft }: PeaksModel): string {
  if (!mostLeft) return "Everything is finished.";
  const { title, total, done } = mostLeft;
  return `“${title}” has the most left: ${total - done} of ${total} ${total === 1 ? "story is" : "stories are"} not finished.`;
}

const peakText = ({ title, done, total }: Peak) => `“${title}”: ${done} of ${total} ${total === 1 ? "story is" : "stories are"} finished.`;

/** A project as mountains: peaks are capabilities, cairns are epics, stones are stories. */
export function Peaks({ snapshot }: { snapshot: Snapshot }) {
  const { data, selected } = snapshot, { openNode, closeNode } = useViewActions();
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const peaks = useMemo(() => buildPeaks(data, snapshot.groveName), [data]);
  const stones = useMemo(() => new Set(peaks.peaks.flatMap((peak) => peak.cairns.flatMap((cairn) => cairn.stones.map((stone) => stone.index)))), [peaks]);
  const [seeds, renew] = useSeeds(snapshot.storageScope, data.projectId ?? "");
  const map = useRef<MapControls>(null);
  const [chosen, choose] = useState<string | null>(null), inside = peaks.peaks.findIndex(({ id }) => id === chosen), peak = peaks.peaks[inside];
  const enter = (index: number) => { choose(peaks.peaks[index]!.id); map.current?.enter(index); };
  const leave = () => { choose(null); map.current?.look("whole"); };
  const [pointed, point] = useState({ story: -1, low: false });
  const isInside = inside >= 0;
  useEffect(() => {
    if (!isInside) return;
    // Let the story panel, menus and search take Escape first, as in the forest.
    const escape = (event: KeyboardEvent) => {
      const typed = event.target instanceof HTMLInputElement && event.target.value;
      if (event.key !== "Escape" || event.defaultPrevented || typed || document.getElementById("dossier")?.classList.contains("open")) return;
      event.preventDefault();
      leave();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [isInside]);
  const story = data.nodes[selected], stoneless = unplacedLinks(selected, stones, peaks, data), state = peaks.states.get(pointed.story);
  const elsewhere = story && !stones.has(selected) && <> “{story.t}” is not on a peak, because it is not a delivery story.</>;
  if (!peaks.peaks.length) return <section className="peaks"><p className="peaks-none" role="status">No delivery stories in this project.{elsewhere}</p></section>;

  return <section className="peaks" aria-label="Peaks">
    <ol className="peaks-list" aria-label="Peaks, with finished stories">
      {peaks.peaks.map((peak, index) => <li key={peak.id}>
        <button type="button" aria-current={index === inside || undefined} onClick={() => enter(index)}>
          <span className="peaks-no">{peak.no}</span>
          <span className="peaks-name">{peak.title}</span>
          <span className="peaks-done">{peak.done} of {peak.total}</span>
        </button>
      </li>)}
    </ol>
    <PeaksMap peaks={peaks} seeds={seeds} hidden={!snapshot.entries.length} selected={selected} inside={inside} onPeak={enter}
      onStone={(story, low) => point({ story, low })} onStory={(story, opener) => { if (story < 0) closeNode(); else openNode(story, opener); }} controls={map}>
      {state && <StoryCard key={pointed.story} {...pointed} state={state} needs={peaks.needs.get(pointed.story) ?? []} snapshot={snapshot} kind="peaks" />}
    </PeaksMap>
    <div className="peaks-foot">
      <p className="peaks-text" role="status">
        {peak ? peakText(peak) : mostLeftText(peaks)}
        {elsewhere}
        {stoneless.length > 0 && ` Linked to it without a stone: ${stoneless.join("; ")}.`}
      </p>
      <div className="peaks-buttons">
        <button type="button" onClick={() => map.current?.look("above")}>From above</button>
        <button type="button" onClick={() => map.current?.look("side")}>From the side</button>
        <button type="button" onClick={leave}>Whole range</button>
        <button type="button" onClick={() => renew("land")}>New land</button>
        <button type="button" onClick={() => renew("stones")}>New stones</button>
      </div>
    </div>
  </section>;
}
