import { useMemo, type ReactNode } from "react";

import { fit } from "../forest/camera";
import { useLandKey, type KeyRow } from "../land-key";
import { stack, stackSized, type StackedCairn } from "./cairn";
import { drawSample } from "./draw";
import type { StandingCairn } from "./raise";

/** The marks of the key. Its stones are cut and drawn by the code that draws the range, so the two cannot differ. */

const SIZE = { width: 32, height: 30 };
const PAINT = { paper: "var(--bg)", ink: "var(--ink)", labelFont: "" };
const ANGLE = { turn: 0.4, tilt: 0.3 };
/** The color of what needs attention, in the order the themes name it. */
const ATTENTION = "var(--red,var(--owner-override,var(--accent)))";

/** A pen for the range's drawing code that leaves paths of a picture instead of paint on a sheet. */
class PathPen {
  readonly canvas = { width: SIZE.width, height: SIZE.height };
  readonly paths: ReactNode[] = [];
  globalAlpha = 1;
  fillStyle = "";
  strokeStyle = "";
  lineWidth = 1;
  lineCap = "round" as const;
  lineJoin = "round" as const;
  private path = "";
  private dash = "";
  private to(letter: string, ...at: number[]) { this.path += letter + at.map((value) => value.toFixed(2)).join(" "); }
  beginPath() { this.path = ""; }
  moveTo(x: number, y: number) { this.to("M", x, y); }
  lineTo(x: number, y: number) { this.to("L", x, y); }
  quadraticCurveTo(a: number, b: number, x: number, y: number) { this.to("Q", a, b, x, y); }
  closePath() { this.path += "Z"; }
  setLineDash(dash: number[]) { this.dash = dash.map((value) => value.toFixed(2)).join(" "); }
  setTransform() { /* The picture has the measure of the drawing. */ }
  clearRect() { /* A new picture is empty. */ }
  fill() { this.paths.push(<path key={this.paths.length} d={this.path} fill={this.fillStyle} fillOpacity={this.globalAlpha} />); }
  stroke() {
    // A smooth stone has no lines on it.
    if (!this.path) return;
    this.paths.push(<path key={this.paths.length} d={this.path} fill="none" stroke={this.strokeStyle} strokeOpacity={this.globalAlpha} strokeWidth={this.lineWidth}
      strokeDasharray={this.dash || undefined} strokeLinecap={this.lineCap} strokeLinejoin={this.lineJoin} />);
  }
}

const cameraFor = (laid: StackedCairn) => fit(SIZE, ANGLE, [2, 2], (include) => {
  for (const { at: [x, y, z], cut } of laid.stones) for (const [a, b, c] of cut.corners) include(x + a, y + b, z + c);
});

/** A picture of a cairn that fills it, or has the scale of another picture. */
function draw(id: string, laid: StackedCairn, scale?: number): ReactNode {
  const standing: StandingCairn = { ...laid, peak: 0, x: 0, y: 0, z: 0 }, pen = new PathPen(), whole = cameraFor(laid), camera = scale ? { ...whole, scale } : whole;
  drawSample(pen as unknown as CanvasRenderingContext2D, standing, camera, SIZE, PAINT);
  return <svg key={id} viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} aria-hidden="true">{pen.paths}</svg>;
}

/** A cairn of these stones, from the lowest up: finished or not. */
const cairn = (id: string, ...stones: boolean[]) => draw(id, stack({ isEpic: true, id, title: "", stones: stones.map((done, index) => ({ index, id: `${id}${index}`, title: "", done })) }, "key"));

/** One stone in three sizes, side by side at one scale. */
function sizes(id: string): ReactNode[] {
  const [small, middle, big] = [1, 3, 5].map((size) => stackSized({ isEpic: false, id, title: "", stones: [{ index: 0, id, title: "", done: true, size }] }, "key")) as [StackedCairn, StackedCairn, StackedCairn];
  const { scale } = cameraFor(big);
  return [draw("size 1", small, scale), draw("size 3", middle, scale), draw("size 5", big)];
}

const WAY = "M2 25C10 24 9 15 16 15S23 7 30 5";
/** A trail from above: the bare strip between its edges, and its middle in color when it is a way. */
const trail = (id: string, way?: "solid" | "dashed") => <svg key={id} viewBox="0 0 32 30" fill="none" aria-hidden="true">
  <path d={WAY} stroke="var(--mut)" strokeWidth="8" />
  <path d={WAY} stroke="var(--bg)" strokeWidth="6.2" />
  {way && <path d={WAY} stroke={ATTENTION} strokeWidth="2.4" strokeDasharray={way === "dashed" ? "7 4" : undefined} />}
</svg>;

const disc = <svg key="disc" viewBox="0 0 32 30" aria-hidden="true">
  <circle cx="16" cy="15" r="10.5" fill="var(--ink)" />
  <text x="16" y="19.2" fill="var(--bg)" fontSize="12" fontWeight="700" textAnchor="middle">1</text>
</svg>;

// The names choose the stones: a block, a cobble and a slab in both rows, so that only their outlines differ.
const picture = (hasSizes: boolean): { rows: KeyRow[]; icon: ReactNode[] } => ({
  rows: [
    { name: "Finished", text: "a thick outline", slot: 0, marks: ["m", "h", "a"].map((id) => cairn(`done ${id}`, true)) },
    { name: "Unfinished", text: "a dotted outline, waiting or not", slot: 1, marks: ["e", "h", "b"].map((id) => cairn(`open ${id}`, false)) },
    { name: "Cairn", text: "an epic, built from its stories. A loose stone has no epic.", slot: 2, marks: [cairn("cairn 2", true, true, false), cairn("loose g", true)] },
    { name: "Peak", text: "a capability. A higher one has more stories.", marks: [disc] },
    { name: "Trail", text: "joins neighbours, no more. A colored one leads to what a peak needs, dashed where that is not finished.", marks: [trail("plain"), trail("solid", "solid"), trail("dashed", "dashed")] },
    hasSizes ? { name: "Size", text: "A bigger stone is a bigger story. One without a size yet is as big as a 3 of 5.", marks: sizes("c") } : { name: "", text: "Sizes not recorded.", marks: [] },
  ],
  icon: [cairn("icon done 1", true), cairn("icon open 5", false), cairn("cairn 2", true, true, false)].map((mark, slot) => <span key={slot}>{mark}</span>),
});

export function usePeaksKey(hasSizes: boolean, enabled: boolean) {
  // The colors come from the page, so a theme changes them without a new picture.
  const { rows, icon } = useMemo(() => picture(hasSizes), [hasSizes]);
  return useLandKey("peaks", rows, icon, `The ${hasSizes ? "" : "size and "}shape of a stone, the place of a peak, the mist and the rest of the land have no meaning.`, enabled);
}
