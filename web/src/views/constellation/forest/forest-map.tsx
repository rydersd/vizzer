import { useEffect, useRef, useState } from "react";

import { fitCamera } from "./camera";
import { drawForest } from "./draw";
import type { Forest } from "./model";
import { inPieces, plant, type Planted, type Seeds } from "./plant";

/** Calls back when the page's colours change, by its own choice or the computer's. */
function onColorChange(changed: () => void): () => void {
  const observer = new MutationObserver(changed), dark = matchMedia("(prefers-color-scheme: dark)");
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  for (const sheet of document.querySelectorAll("style[data-vizzer-scheme]")) observer.observe(sheet, { attributes: true, attributeFilter: ["media"] });
  dark.addEventListener("change", changed);
  return () => { observer.disconnect(); dark.removeEventListener("change", changed); };
}

/** Waits until the frame that shows the list and "Drawing the forest" is on the screen. */
const nextPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

/** The land with its trees. The canvas is painted here and never by React. */
export function ForestMap({ forest, seeds, hidden }: { forest: Forest; seeds: Seeds; hidden: boolean }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), planted = useRef<Planted | null>(null);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");

  const draw = () => {
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !planted.current) return;
    const size = { width: box.current.clientWidth, height: box.current.clientHeight }, ratio = window.devicePixelRatio || 1;
    const { canvas: sheet } = context, width = Math.round(size.width * ratio), height = Math.round(size.height * ratio);
    if (sheet.width !== width) sheet.width = width;
    if (sheet.height !== height) sheet.height = height;
    const page = getComputedStyle(document.documentElement);
    const paint = { paper: page.getPropertyValue("--bg").trim(), ink: page.getPropertyValue("--ink").trim(), labelFont: getComputedStyle(box.current).fontFamily };
    drawForest(context, planted.current, fitCamera(planted.current, size), size, ratio, paint);
  };

  useEffect(() => {
    const work = new AbortController();
    const make = async () => {
      setState("drawing");
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      planted.current = await inPieces(plant(forest, seeds), work.signal);
      work.signal.throwIfAborted();
      draw();
      canvas.current!.dataset.ready = "true";
      setState("drawn");
    };
    make().catch((error: unknown) => {
      if (work.signal.aborted) return;
      console.error("Vizzer forest:", error);
      setState("failed");
    });
    return () => work.abort();
  }, [forest, seeds]);

  useEffect(() => {
    const sizes = new ResizeObserver(draw);
    sizes.observe(box.current!);
    const stopColors = onColorChange(draw);
    return () => { sizes.disconnect(); stopColors(); };
  }, []);

  return <div className="forest-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="img" aria-label={`Forest map of ${forest.groves.length} ${forest.groves.length === 1 ? "grove" : "groves"}`} />
    {state === "drawing" && <p className="forest-wait">Drawing the forest…</p>}
    {state === "failed" && <p className="forest-wait">The forest could not be drawn. The list still holds every grove.</p>}
  </div>;
}
