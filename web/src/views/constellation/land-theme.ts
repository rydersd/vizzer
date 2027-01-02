import { blend, forestTheme, sixDigits, type ForestTheme, type ReadColor, type Rgb } from "./forest/theme";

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
export function readTheme(): ForestTheme {
  const page = getComputedStyle(document.documentElement);
  return forestTheme((name) => page.getPropertyValue(name), colorReader());
}

/** Calls back when the page's colours change, by its own choice or the computer's. */
export function onColorChange(changed: () => void): () => void {
  const observer = new MutationObserver(changed), dark = matchMedia("(prefers-color-scheme: dark)");
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  for (const sheet of document.querySelectorAll("style[data-vizzer-scheme]")) observer.observe(sheet, { attributes: true, attributeFilter: ["media"] });
  dark.addEventListener("change", changed);
  return () => { observer.disconnect(); dark.removeEventListener("change", changed); };
}
