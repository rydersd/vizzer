import { useEffect, useRef, useState } from "react";

import { fitCamera } from "./camera";
import { drawForest } from "./draw";
import type { Forest } from "./model";
import { inPieces, plant, type Planted, type Seeds } from "./plant";
import { blend, forestTheme, sixDigits, type ForestTheme, type ReadColor, type Rgb } from "./theme";

/** Reads a colour in any way CSS can write it, by painting one pixel with it. */
function colorReader(): ReadColor {
  let pixel: CanvasRenderingContext2D | null = null;
  return (written, behind) => {
    const known = sixDigits(written);
    if (known || !CSS.supports("color", written)) return known;
    pixel ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    if (!pixel) return null;
    pixel.clearRect(0, 0, 1, 1);
    // A word that only means something on the page leaves it see-through.
    pixel.fillStyle = "transparent";
    pixel.fillStyle = written;
    pixel.fillRect(0, 0, 1, 1);
    const [red, green, blue, cover] = pixel.getImageData(0, 0, 1, 1).data;
    return cover ? blend(behind, [red!, green!, blue!], cover / 255).map(Math.round) as Rgb : null;
  };
}

/** The page's theme as it is now. */
function readTheme(): ForestTheme {
  const page = getComputedStyle(document.documentElement);
  return forestTheme((name) => page.getPropertyValue(name), colorReader());
}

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

/** With more stories than this, drawing can take longer than an answer may (60 ms). */
const LARGE = 500;

/** The land with its trees. The canvas is painted here and never by React. */
export function ForestMap({ forest, seeds, hidden }: { forest: Forest; seeds: Seeds; hidden: boolean }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), planted = useRef<Planted | null>(null);
  const theme = useRef<ForestTheme>(null), plantedFrom = useRef<Forest>(null), plantedSeeds = useRef<Seeds>(null);
  theme.current ??= readTheme();
  const [roughness, setRoughness] = useState(theme.current.roughness);
  const [state, setState] = useState<"drawing" | "drawn" | "failed">("drawing");

  const draw = () => {
    const context = canvas.current?.getContext("2d");
    if (!context || !box.current || !planted.current) return;
    const size = { width: box.current.clientWidth, height: box.current.clientHeight }, ratio = window.devicePixelRatio || 1;
    const { canvas: sheet } = context, width = Math.round(size.width * ratio), height = Math.round(size.height * ratio);
    if (sheet.width !== width) sheet.width = width;
    if (sheet.height !== height) sheet.height = height;
    drawForest(context, planted.current, fitCamera(planted.current, size), size, ratio, { theme: theme.current!, labelFont: getComputedStyle(box.current).fontFamily });
  };

  useEffect(() => {
    const work = new AbortController();
    const make = async () => {
      // Other lines for the same trees: the drawing stays until they are ready, already in the new colours.
      const same = plantedFrom.current === forest && plantedSeeds.current === seeds;
      if (!same) setState("drawing");
      delete canvas.current!.dataset.ready;
      await nextPaint();
      work.signal.throwIfAborted();
      planted.current = await inPieces(plant(forest, seeds, roughness), work.signal);
      work.signal.throwIfAborted();
      plantedFrom.current = forest;
      plantedSeeds.current = seeds;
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
  }, [forest, seeds, roughness]);

  useEffect(() => {
    let changes = 0, drawnChanges = 0;
    // A theme with another typeface changes the size as well. One drawing does for both.
    const sizes = new ResizeObserver(() => {
      if (drawnChanges !== changes) return;
      const { width, height } = canvas.current!, ratio = window.devicePixelRatio || 1;
      if (width !== Math.round(box.current!.clientWidth * ratio) || height !== Math.round(box.current!.clientHeight * ratio)) draw();
    });
    sizes.observe(box.current!);
    const stopColors = onColorChange(async () => {
      const change = changes += 1;
      theme.current = readTheme();
      setRoughness(theme.current.roughness);
      // A large forest lets the page change first and follows it.
      if ((planted.current?.groves ?? []).reduce((sum, { grove }) => sum + grove.total, 0) > LARGE) await nextPaint();
      if (change !== changes) return;
      drawnChanges = change;
      draw();
    });
    // The numbers on the land take the theme's font once it is there. A drawing that is still to come will have it.
    const fontsCame = () => { if (drawnChanges === changes) draw(); };
    document.fonts.addEventListener("loadingdone", fontsCame);
    return () => { sizes.disconnect(); stopColors(); document.fonts.removeEventListener("loadingdone", fontsCame); };
  }, []);

  return <div className="forest-map" ref={box} data-hidden={hidden || undefined}>
    <canvas ref={canvas} role="img" aria-label={`Forest map of ${forest.groves.length} ${forest.groves.length === 1 ? "grove" : "groves"}`} />
    {state === "drawing" && <p className="forest-wait">Drawing the forest…</p>}
    {state === "failed" && <p className="forest-wait">The forest could not be drawn. The list still holds every grove.</p>}
  </div>;
}
