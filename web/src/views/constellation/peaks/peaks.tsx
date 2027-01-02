import { useEffect, useMemo, useRef, useState } from "react";

import { Stories, useExcluded, type Entry, type Group } from "../land-list";
import { Bracket, useRows } from "../land-brackets";
import { StoryCard, unplacedLinks } from "../land-story";
import { useViewActions } from "../parts";
import type { Snapshot } from "../model";
import { peaksOf, type Peak, type Peaks as PeaksModel } from "./model";
import { usePeaksKey } from "./key";
import { PeaksMap, type MapControls } from "./peaks-map";
import { useMist, useSeeds } from "./seeds";

/** Reading order is independent of the order in which stones are laid. */
function storyList(peak: Peak, states: PeaksModel["states"]): { stories: Entry[]; groups?: Group[] } {
  const byTitle = (a: Entry, b: Entry) => Number(a.state === "done") - Number(b.state === "done") || a.title.localeCompare(b.title, undefined, { numeric: true }) || a.index - b.index;
  const storiesOf = (stones: Peak["cairns"][number]["stones"]) => stones.map(({ index, id, title }) => ({ index, id, title, state: states.get(index)! })).sort(byTitle);
  const epics = peak.cairns.filter(({ isEpic }) => isEpic).map(({ id, title, stones }) => ({
    id, title, stories: storiesOf(stones), done: stones.filter((stone) => stone.done).length,
  })).sort((a, b) => Number(a.done === a.stories.length) - Number(b.done === b.stories.length) || a.title.localeCompare(b.title, undefined, { numeric: true }) || a.id.localeCompare(b.id));
  const loose = storiesOf(peak.cairns.filter(({ isEpic }) => !isEpic).flatMap(({ stones }) => stones));
  if (!epics.length) return { stories: loose };
  const groups = epics.map(({ id, title, stories, done }) => ({ id: "epic " + id, title: `${title}, ${done} of ${stories.length}`, stories }));
  if (loose.length) groups.push({ id: "loose", title: "Without an epic", stories: loose });
  return { stories: [], groups };
}

function mostLeftText({ mostLeft }: PeaksModel): string {
  if (!mostLeft) return "Everything is finished.";
  const { title, total, done } = mostLeft;
  return `“${title}” has the most left: ${total - done} of ${total} ${total === 1 ? "story is" : "stories are"} not finished.`;
}

const peakText = ({ title, done, total }: Peak) => `“${title}”: ${done} of ${total} ${total === 1 ? "story is" : "stories are"} finished.`;

/** What the colored trails of a chosen peak say. */
function waysText({ needs }: Peak): string {
  const open = needs.filter(({ done }) => !done).length, one = needs.length === 1;
  return ` The colored ${one ? "trail leads" : "trails lead"} to what it needs${!open ? "" : open < needs.length ? ", dashed where that is not finished" : one ? ", dashed because that is not finished" : ", dashed because none of it is finished"}.`;
}

/** A project as mountains: peaks are capabilities, cairns are epics, stones are stories. */
export function Peaks({ snapshot }: { snapshot: Snapshot }) {
  const { data, selected } = snapshot, { openNode, closeNode } = useViewActions();
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const peaks = useMemo(() => peaksOf(data, snapshot.groveName), [data]);
  const stones = useMemo(() => new Set(peaks.peaks.flatMap((peak) => peak.cairns.flatMap((cairn) => cairn.stones.map((stone) => stone.index)))), [peaks]);
  const excluded = useExcluded(stones, snapshot.entries);
  const [seeds, renew] = useSeeds(snapshot.storageScope, data.projectId ?? "");
  const [mist, changeMist] = useMist();
  const map = useRef<MapControls>(null);
  const [chosen, choose] = useState<string | null>(null), inside = peaks.peaks.findIndex(({ id }) => id === chosen), peak = peaks.peaks[inside];
  const [isListed, setListed] = useState(true), [marked, mark] = useState(-1), [aimed, aim] = useState(-1);
  const list = useRef<HTMLOListElement>(null), rows = useRows(list, peaks.peaks);
  const entries = useMemo(() => peak ? storyList(peak, peaks.states) : null, [peak, peaks]);
  const enter = (index: number) => { mark(-1); aim(-1); choose(peaks.peaks[index]!.id); map.current?.enter(index); };
  /** When the pointer leaves, the peak that the keyboard is on counts again. */
  const aimAt = (index: number) => aim(index >= 0 || !list.current ? index : [...list.current.children].findIndex(({ firstElementChild }) => firstElementChild?.matches(":focus-visible")));
  const leave = () => { mark(-1); choose(null); map.current?.look("whole"); };
  const [pointed, point] = useState({ story: -1, low: false });
  const isInside = inside >= 0;
  useEffect(() => {
    if (!isInside) return;
    // Let the story panel, menus and search take Escape first, as in the forest.
    const escape = (event: KeyboardEvent) => {
      const typed = event.target instanceof HTMLInputElement && event.target.value;
      if (event.key !== "Escape" || event.defaultPrevented || typed || document.getElementById("dossier")?.classList.contains("open")) return;
      event.preventDefault();
      document.activeElement?.closest(".peaks-stories")?.parentElement?.querySelector("button")?.focus();
      leave();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [isInside]);
  const story = data.nodes[selected], stoneless = unplacedLinks(selected, stones, peaks, data), state = peaks.states.get(pointed.story);
  const key = usePeaksKey(peaks.hasSizes, peaks.peaks.length > 0);
  const elsewhere = story && !stones.has(selected) && <> “{story.t}” is not on a peak, because it is not a delivery story.</>;
  if (!peaks.peaks.length) return <section className="peaks"><p className="peaks-none" role="status">No delivery stories in this project.{elsewhere}</p></section>;

  return <section className="peaks" aria-label="Peaks">
    <ol ref={list} className="peaks-list" aria-label="Peaks, with finished stories">
      {peaks.peaks.map((peak, index) => <li key={peak.id}>
        <button type="button" aria-current={index === inside || undefined} data-marked={index === aimed || undefined} onClick={() => enter(index)}
          onPointerEnter={(event) => { if (event.pointerType !== "touch") aim(index); }} onPointerLeave={() => aimAt(-1)}
          onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) aim(index); }} onBlur={() => aim(-1)}>
          <span className="peaks-no">{peak.no}</span>
          <span className="peaks-name">{peak.title}</span>
          <span className="peaks-done">{peak.done} of {peak.total}</span>
        </button>
        {index === inside && entries && <Stories kind="peaks" title={peak.title} {...entries} isOpen={isListed}
          onToggle={() => setListed(!isListed)} selected={selected} excluded={excluded} pointed={pointed.story} onMark={mark} onStory={openNode} />}
      </li>)}
    </ol>
    <PeaksMap peaks={peaks} seeds={seeds} hidden={snapshot.allFiltered} mist={mist} selected={selected} excluded={excluded} inside={inside} marked={marked} aimed={aimed} onPeak={enter} onAim={aimAt}
      onStone={(story, low) => point({ story, low })} onStory={(story, opener) => { if (story < 0) closeNode(); else openNode(story, opener); }} controls={map}>
      {state && <StoryCard key={pointed.story} {...pointed} state={state} size={peaks.sizes.get(pointed.story)} needs={peaks.needs.get(pointed.story) ?? []} snapshot={snapshot} kind="peaks" />}
    </PeaksMap>
    {key.box}
    {peak && rows && peak.needs.length > 0 && <Bracket kind="peaks" items={peaks.peaks} inside={inside} rows={rows} />}
    <div className="peaks-foot">
      <p className="peaks-text" role="status">
        {peak ? peakText(peak) : mostLeftText(peaks)}
        {peak && peak.needs.length > 0 && waysText(peak)}
        {peak && peak.needsElsewhere.length > 0 && ` It also needs work that has no peak here: ${peak.needsElsewhere.map((title) => `“${title}”`).join(", ")}.`}
        {elsewhere}
        {stoneless.length > 0 && ` Linked to it without a stone: ${stoneless.join("; ")}.`}
      </p>
      <div className="peaks-buttons">
        <button type="button" onClick={() => map.current?.look("above")}>From above</button>
        <button type="button" onClick={() => map.current?.look("side")}>From the side</button>
        <button type="button" onClick={leave}>Whole range</button>
        <button type="button" onClick={() => renew("land")}>New land</button>
        <button type="button" onClick={() => renew("stones")}>New stones</button>
        <button type="button" aria-pressed={mist} onClick={changeMist}>Mist</button>
        {key.button}
      </div>
    </div>
  </section>;
}
