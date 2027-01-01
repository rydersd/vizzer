import { useEffect, useRef, useState } from "react";

import { inPieces } from "../forest/plant";
import { fitPeaks } from "./camera";
import { drawPeaks } from "./draw";
import type { Peaks } from "./model";
import { raise, type Raised, type Seeds } from "./raise";

/** Calls back when the page's colours change, by its own choice or the computer's. */
function onColorChange(changed: () => void): () => void {
  const observer = new MutationObserver(changed), dark = matchMedia("(prefers-color-scheme: dark)");
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  for (const sheet of document.querySelectorAll("style[data-vizzer-scheme]")) observer.observe(sheet, { attributes: true, attributeFilter: ["media"] });
  dark.addEventListener("change", changed);
  return () => { observer.disconnect(); dark.removeEventListener("change", changed); };
}

/** Waits until the frame that shows the list and "Drawing the peaks" is on the screen. */
const nextPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

/** The land with its cairns. The canvas is painted here and never by React. */
export function PeaksMap({ peaks, seeds, hidden }: { peaks: Peaks; seeds: Seeds; hidden: boolean }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), raised = useRef<Raised | null>(null);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");

  const draw = () => {
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !raised.current) return;
    const size = { width: box.current.clientWidth, height: box.current.clientHeight }, ratio = window.devicePixelRatio || 1;
    const { canvas: sheet } = context, width = Math.round(size.width * ratio), height = Math.round(size.height * ratio);
    if (sheet.width !== width) sheet.width = width;
    if (sheet.height !== height) sheet.height = height;
    const page = getComputedStyle(document.documentElement);
    const paint = { paper: page.getPropertyValue("--bg").trim(), ink: page.getPropertyValue("--ink").trim(), labelFont: getComputedStyle(box.current).fontFamily };
    drawPeaks(context, raised.current, fitPeaks(raised.current, size), size, ratio, paint);
  };

  useEffect(() => {
    const work = new AbortController();
    const make = async () => {
      setState("drawing");
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      raised.current = await inPieces(raise(peaks, seeds), work.signal);
      work.signal.throwIfAborted();
      draw();
      canvas.current!.dataset.ready = "true";
      setState("drawn");
    };
    make().catch((error: unknown) => {
      if (work.signal.aborted) return;
      console.error("Vizzer peaks:", error);
      setState("failed");
    });
    return () => work.abort();
  }, [peaks, seeds]);

  useEffect(() => {
    const sizes = new ResizeObserver(draw);
    sizes.observe(box.current!);
    const stopColors = onColorChange(draw);
    return () => { sizes.disconnect(); stopColors(); };
  }, []);

  const count = peaks.peaks.length;
  return <div className="peaks-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="img" aria-label={`Map of ${count} ${count === 1 ? "peak" : "peaks"} with cairns`} />
    {state === "drawing" && <p className="peaks-wait">Drawing the peaks…</p>}
    {state === "failed" && <p className="peaks-wait">The peaks could not be drawn. The list still holds every one.</p>}
  </div>;
}
