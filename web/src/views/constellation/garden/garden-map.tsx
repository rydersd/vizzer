import { useEffect, useRef, useState } from "react";

import { inPieces } from "../forest/plant";
import { layOut } from "./layout";
import { makePainter } from "./paint";
import { Stage, type Asks, type Spot } from "./stage";
import type { GardenModel, Look, Seeds } from "./types";

interface Props {
  model: GardenModel;
  seeds: Seeds;
  look: Look;
  hidden: boolean;
  /** The selected story's place in the node list, or null when it is not in the garden. */
  chosen: number | null;
  /** The island that is close, by its id. */
  focus: string | null;
  /** What the list points at. */
  spot: Spot;
  /** Counts the requests for the whole garden, which also come while no island is close. */
  leaving: number;
  asks: Asks;
}

const HOW = "Garden seen from above. Left and right arrow keys turn it, with Shift all four move it, plus and minus zoom. "
  + "Up and down go from story to story, Enter opens one, Escape closes it and then shows the whole garden.";

/** Waits until the frame that shows the list and "Raking the garden" is on the screen. */
const nextPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

export function GardenMap({ model, seeds, look, hidden, chosen, focus, spot, leaving, asks }: Props) {
  const box = useRef<HTMLDivElement>(null), base = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null), latest = useRef(asks), entered = useRef(focus);
  const [state, setState] = useState<"raking" | "raked" | "failed">("raking");
  latest.current = asks;

  useEffect(() => {
    const made = stage.current = new Stage(base.current!, over.current!, look, {
      point: (where) => latest.current.point(where), choose: (story) => latest.current.choose(story),
      enter: (island) => latest.current.enter(island), away: (isAway) => latest.current.away(isAway),
    });
    const fitBox = () => made.resize({ width: Math.max(1, box.current!.clientWidth), height: Math.max(1, box.current!.clientHeight) }, Math.min(window.devicePixelRatio || 1, 2));
    const sizes = new ResizeObserver(fitBox);
    fitBox();
    sizes.observe(box.current!);
    Object.assign(box.current!, { vizzerGarden: made });
    return () => { sizes.disconnect(); made.dispose(); stage.current = null; };
  }, []);

  useEffect(() => {
    const work = new AbortController(), { signal } = work;
    const make = async () => {
      setState("raking");
      delete over.current!.dataset.ready;
      await nextPaint();
      signal.throwIfAborted();
      const layout = await inPieces(layOut(model, seeds), signal);
      const painter = await inPieces(makePainter(layout, seeds), signal), isFirst = !stage.current!.isShown;
      await stage.current!.show({ model, layout, painter }, signal);
      if (isFirst && entered.current !== null) stage.current!.enter(entered.current, false);
      over.current!.dataset.ready = "true";
      setState("raked");
    };
    make().catch((error: unknown) => {
      if (signal.aborted) return;
      console.error("Vizzer garden:", error);
      setState("failed");
    });
    return () => work.abort();
  }, [model, seeds.garden, seeds.formations]);

  useEffect(() => stage.current!.setLook(look), [look]);
  useEffect(() => stage.current!.choose(chosen), [chosen, state]);
  useEffect(() => stage.current!.point(spot), [spot]);
  const left = useRef(leaving);
  useEffect(() => {
    if (entered.current === focus && left.current === leaving) return;
    entered.current = focus;
    left.current = leaving;
    stage.current!.enter(focus);
  }, [focus, leaving]);
  // The panel gives the keyboard back to the map it knows, which is hidden here.
  const last = useRef(chosen);
  useEffect(() => {
    const active = document.activeElement;
    if (last.current !== null && chosen === null && (!active || active === document.body || active.closest("#dossier"))) over.current!.focus({ preventScroll: true });
    last.current = chosen;
  }, [chosen]);

  return <div className="garden-map" ref={box} data-hidden={hidden || undefined}>
    <div className="garden-base"><canvas ref={base} aria-hidden="true" /></div>
    <canvas ref={over} className="garden-over" tabIndex={0} role="application" aria-label={HOW} />
    {state === "raking" && <p className="garden-wait">Raking the garden…</p>}
    {state === "failed" && <p className="garden-wait">The garden could not be drawn. The list still holds every capability.</p>}
  </div>;
}
