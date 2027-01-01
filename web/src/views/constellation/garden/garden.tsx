import { useEffect, useMemo, useRef, useState } from "react";

import type { Snapshot } from "../model";
import { useViewActions } from "../parts";
import { GardenKey } from "./garden-key";
import { GardenMap } from "./garden-map";
import { buildGarden } from "./model";
import { findStories, gardenText, islandText, storyText } from "./reading";
import { addressOf, keep, keptLook, newSeed, readPlace } from "./seeds";
import type { Spot } from "./stage";
import type { GardenModel, Look, Seeds } from "./types";

const isHere = () => /^#garden(\?|$)/.test(location.hash);

/** A project as a raked garden seen from above: islands are capabilities, formations are epics, pebbles are stories. */
export function Garden({ snapshot }: { snapshot: Snapshot }) {
  const { data, selected, storageScope: scope } = snapshot;
  // Built from every story, whatever the filters show. A status only changes with a new page.
  const model = useMemo(() => buildGarden(data, snapshot.groveName), [data]);
  if (model.islands.length) return <FullGarden key={scope} snapshot={snapshot} model={model} />;
  return <section className="garden"><p className="garden-none">No delivery stories in this project.{selected >= 0 && ` “${data.nodes[selected]!.t}” is not one.`}</p></section>;
}

function FullGarden({ snapshot, model }: { snapshot: Snapshot; model: GardenModel }) {
  const { data, selected, storageScope: scope } = snapshot, actions = useViewActions();
  const stories = useMemo(() => findStories(model), [model]);
  const [start] = useState(() => readPlace(scope, location.hash));
  const [seeds, setSeeds] = useState<Seeds>(start.seeds), [look, setLook] = useState<Look>(() => keptLook(scope));
  const [focus, setFocus] = useState<number | null>(start.island !== null && start.island <= model.islands.length ? start.island - 1 : null);
  const [spot, setSpot] = useState<Spot>(null), [listed, setListed] = useState<Spot>(null), [isAway, setAway] = useState(false);
  const chosen = stories.has(selected) ? selected : null;

  // The address always tells which garden this is and what is selected, so that it can be passed on.
  const addressFor = (which: Seeds) => addressOf({ seeds: which, island: focus === null ? null : focus + 1, story: chosen === null ? asked.current : data.nodes[chosen]!.id });
  // The page opens the story in the address only after this view is there, so it stays in the address until then.
  const asked = useRef(start.story);
  useEffect(() => {
    if (chosen !== null) asked.current = null;
    if (isHere()) history.replaceState(history.state, "", addressFor(seeds));
  }, [seeds, focus, chosen]);
  useEffect(() => {
    const back = () => {
      if (!isHere()) return;
      const place = readPlace(scope, location.hash);
      setSeeds((now) => (now.garden === place.seeds.garden && now.formations === place.seeds.formations ? now : place.seeds));
      setFocus(place.island !== null && place.island <= model.islands.length ? place.island - 1 : null);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [model]);
  // The story panel takes the first Escape. This one comes after it, and goes back to the whole garden.
  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || focus === null) return;
      event.preventDefault();
      setFocus(null);
    };
    addEventListener("keydown", leave);
    return () => removeEventListener("keydown", leave);
  }, [focus]);

  const rearrange = (which: Partial<Seeds>) => {
    const next = { ...seeds, ...which };
    history.pushState(null, "", addressFor(next));
    keep(scope, { ...next });
    setSeeds(next);
  };
  const [leaving, setLeaving] = useState(0);
  const leave = () => {
    if (chosen !== null) actions.closeNode();
    setFocus(null);
    setLeaving((count) => count + 1);
  };
  const other = look === "sand" ? "ink" : "sand";
  const changeLook = () => { keep(scope, { look: other }); setLook(other); };

  const at = spot ?? listed, story = at && "story" in at ? at.story : at ? null : chosen, island = at && "island" in at ? at.island : focus;
  const found = story === null ? undefined : stories.get(story), node = found && data.nodes[found.story.index]!;
  const text = found && node ? storyText(model, stories, found, node, snapshot.glab[node.g ?? ""] ?? "") : island !== null ? islandText(model, island) : gardenText(model);
  const marked = found ? found.island : island, needs = focus === null ? null : model.islands[focus]!.needs;
  const rows = focus === null || !needs?.size ? null : [focus, ...needs.keys()], first = rows && Math.min(...rows), last = rows && Math.max(...rows);
  const missing = selected >= 0 && chosen === null ? data.nodes[selected] : null;

  return <section className="garden" aria-label="Garden">
    <ol className="garden-list" aria-label="Capabilities, with finished stories">
      {model.islands.map((one, place) => {
        const link = needs?.get(place);
        return <li key={one.id} data-span={rows && place >= first! && place <= last! ? (place === first ? "first" : place === last ? "last" : "middle") : undefined}
          data-need={link ? (link.unfinished ? "open" : "done") : undefined}>
          <button type="button" aria-current={place === focus || undefined} data-marked={place === marked || undefined}
            onClick={() => (place === focus ? leave() : setFocus(place))}
            onPointerEnter={() => setListed({ island: place })} onPointerLeave={() => setListed(null)}
            onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setListed({ island: place }); }} onBlur={() => setListed(null)}>
            <span className="garden-no">{one.no}</span>
            <span className="garden-name">{one.title}</span>
            <span className="garden-done">{one.done} of {one.total}</span>
          </button>
        </li>;
      })}
    </ol>
    <GardenMap model={model} seeds={seeds} look={look} hidden={!snapshot.entries.length} chosen={chosen} focus={focus} spot={listed} leaving={leaving}
      asks={{
        point: setSpot,
        choose: (index) => (index === null ? actions.closeNode() : actions.openNode(index)),
        enter: setFocus,
        away: setAway,
      }} />
    <div className="garden-foot">
      <div className="garden-text" aria-live="polite">
        <h2>{text.title}</h2>
        {text.lines.map((line) => <p key={line}>{line}</p>)}
        {text.first && <p className="garden-first">{text.first}</p>}
        {missing && <p>“{missing.t}” is not in the garden, because it is not a delivery story.</p>}
      </div>
      <GardenKey scope={scope} sized={model.sized} hasStory={chosen !== null} />
      <div className="garden-buttons">
        {(isAway || focus !== null) && <button type="button" onClick={leave}>Whole garden</button>}
        <button type="button" onClick={changeLook}>Draw in {other}</button>
        <button type="button" onClick={() => rearrange({ formations: newSeed() })}>New formations</button>
        <button type="button" onClick={() => rearrange({ garden: newSeed(), formations: newSeed() })}>New garden</button>
      </div>
    </div>
  </section>;
}
