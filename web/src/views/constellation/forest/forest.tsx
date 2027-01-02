import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { StoryCard, unplacedLinks } from "../land-story";
import type { Snapshot } from "../model";
import { useViewActions } from "../parts";
import { Bracket, measureRows, type Rows } from "./brackets";
import type { Disc } from "./draw";
import { ForestMap, type MapControls } from "./forest-map";
import { buildForest, type Forest as ForestModel, type Grove } from "./model";
import { clamp } from "./numbers";
import { useSeeds } from "./seeds";
import { Stories } from "./stories";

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
  const { data, selected } = snapshot, { openNode } = useViewActions();
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const forest = useMemo(() => buildForest(data, snapshot.groveName), [data]);
  const leaves = useMemo(() => new Set(forest.groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves.map((leaf) => leaf.index)))), [forest]);
  // A new set only for other stories, because each one draws the land again.
  const shown = new Set(snapshot.entries.map(({ index }) => index)), key = [...leaves].filter((index) => !shown.has(index)).join(" ");
  const excluded = useMemo(() => new Set(key ? key.split(" ").map(Number) : []), [key]);
  const map = useRef<MapControls>(null);
  const [seeds, renew] = useSeeds(snapshot.storageScope, data.projectId ?? "");
  const [chosen, choose] = useState<string | null>(null), inside = forest.groves.findIndex(({ id }) => id === chosen), grove = forest.groves[inside];
  /** Whether the chosen grove shows its stories in the list. It stays so from grove to grove. */
  const [isListed, setListed] = useState(false);
  const list = useRef<HTMLOListElement>(null), [rows, setRows] = useState<Rows | null>(null);
  const [marked, mark] = useState(-1), join = useRef<SVGSVGElement>(null), discs = useRef<readonly Disc[]>([]);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => setRows(measureRows(box)), sizes = new ResizeObserver(measure);
    sizes.observe(box);
    for (const row of box.children) sizes.observe(row);
    box.addEventListener("scroll", measure, { passive: true });
    return () => { sizes.disconnect(); box.removeEventListener("scroll", measure); };
  }, [forest]);
  /** Draws the line from the marked grove in the list to its number on the land. Not through React: it follows every frame. */
  const drawJoin = () => {
    const sheet = join.current, land = sheet?.parentElement?.querySelector<HTMLElement>(".forest-map"), row = list.current?.children[Number(sheet?.dataset.grove)];
    const disc = discs.current.find(({ grove }) => grove === Number(sheet?.dataset.grove));
    if (!sheet || !land || !row || !disc) return;
    const { right, top, bottom, middles } = measureRows(list.current!), from = [right + 2, clamp(middles[disc.grove]!, top, bottom)] as const;
    const x = land.offsetLeft + clamp(disc.x, 0, land.clientWidth), y = land.offsetTop + clamp(disc.y, 0, land.clientHeight), isOnMap = x === land.offsetLeft + disc.x && y === land.offsetTop + disc.y;
    const reach = disc.radius + 5, length = Math.hypot(x - from[0], y - from[1]) || 1, rest = isOnMap ? Math.max(0, 1 - reach / length) : 1;
    sheet.querySelector("path")!.setAttribute("d", `M${from[0]} ${from[1]}L${from[0] + (x - from[0]) * rest} ${from[1] + (y - from[1]) * rest}`);
    const ring = sheet.querySelector("circle")!;
    // In a grove the land has no number for most others, so the ring brings it.
    const number = sheet.querySelector("text")!, isMissing = isOnMap && !disc.drawn;
    sheet.toggleAttribute("data-number", isMissing);
    number.textContent = isMissing ? String(forest.groves[disc.grove]!.no) : "";
    number.setAttribute("x", String(x));
    number.setAttribute("y", String(y));
    for (const [name, value] of [["cx", x], ["cy", y], ["r", isOnMap ? reach : 0]] as const) ring.setAttribute(name, String(value));
  };
  useLayoutEffect(drawJoin, [marked, rows, inside, snapshot.allFiltered]);
  const enter = (index: number) => { choose(forest.groves[index]!.id); map.current?.enter(index); };
  const leave = () => { choose(null); map.current?.look("whole"); };
  const [pointed, point] = useState({ story: -1, low: false });
  const isInside = grove !== undefined;
  useEffect(() => {
    if (!isInside) return;
    // On the document, so that an open menu or panel takes its Escape first and the page's own search and map come after.
    const escape = (event: KeyboardEvent) => {
      const typed = event.target instanceof HTMLInputElement && event.target.value;
      if (event.key !== "Escape" || event.defaultPrevented || typed || document.getElementById("dossier")?.classList.contains("open")) return;
      event.preventDefault();
      // The stories go with the grove. Their place in the list takes the keyboard.
      const stories = document.activeElement?.closest(".forest-stories");
      stories?.parentElement?.querySelector("button")?.focus();
      leave();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [isInside]);
  if (!forest.groves.length) return <section className="forest"><p className="forest-none">No delivery stories in this project.</p></section>;

  const story = data.nodes[selected], leafless = unplacedLinks(selected, leaves, forest, data);
  const leaf = pointed.story < 0 ? undefined : forest.groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves)).find(({ index }) => index === pointed.story);
  return <section className="forest" aria-label="Forest">
    <ol className="forest-list" ref={list} aria-label="Groves, with finished stories">
      {forest.groves.map(({ id, no, title, done, total }, index) => <li key={id}>
        <button type="button" aria-current={index === inside || undefined} data-marked={index === marked || undefined} onClick={() => enter(index)}
          onPointerEnter={(event) => { if (event.pointerType !== "touch") mark(index); }} onPointerLeave={() => mark(-1)}>
          <span className="forest-no">{no}</span>
          <span className="forest-name">{title}</span>
          <span className="forest-done">{done} of {total}</span>
        </button>
        {grove && index === inside && <Stories grove={grove} isOpen={isListed} onToggle={() => setListed(!isListed)} selected={selected} excluded={excluded} onStory={openNode} />}
      </li>)}
    </ol>
    <ForestMap forest={forest} seeds={seeds} hidden={snapshot.allFiltered} selected={selected} excluded={excluded} inside={inside} onGrove={enter} onNumber={mark} onDrawn={(drawn) => { discs.current = drawn; drawJoin(); }} onLeaf={(story, low) => point({ story, low })} onStory={(story) => openNode(story)} controls={map}>
      {leaf && <StoryCard key={pointed.story} {...pointed} state={leaf.state} size={leaf.size} needs={forest.needs.get(pointed.story) ?? []} snapshot={snapshot} kind="forest" />}
    </ForestMap>
    {grove && rows && grove.needs.length > 0 && <Bracket forest={forest} inside={inside} rows={rows} />}
    {marked >= 0 && !snapshot.allFiltered && <svg className="forest-join" ref={join} data-grove={marked} aria-hidden="true"><path /><circle /><text /></svg>}
    <div className="forest-foot">
      <p className="forest-text" role="status">
        {grove ? groveText(grove) : barestText(forest)}
        {grove && grove.needsElsewhere.length > 0 && ` It also needs work that has no grove here: ${grove.needsElsewhere.map((title) => `“${title}”`).join(", ")}.`}
        {story && !leaves.has(selected) && <> “{story.t}” is not in the forest, because it is not a delivery story.</>}
        {leafless.length > 0 && ` Linked to it without a leaf: ${leafless.join("; ")}.`}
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
