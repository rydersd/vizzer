import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { random, TAU } from "../forest/numbers";
import { isKeySeen, keep } from "./seeds";
import { wear } from "./stones";

/** What the marks mean. It opens by itself once, then folds into its button: after a while, or to make room for a chosen story. */

const OPEN_MS = 14_000;

function outline(seed: number, reach = 11): string {
  const corners = wear(random(seed)).outline.map(([x, y]) => [x * reach, y * reach] as const);
  const middle = (i: number) => { const [ax, ay] = corners.at(i - 1)!, [bx, by] = corners[i % corners.length]!; return `${((ax + bx) / 2).toFixed(1)} ${((ay + by) / 2).toFixed(1)}`; };
  return `M${middle(0)}${corners.map(([x, y], i) => `Q${x.toFixed(1)} ${y.toFixed(1)} ${middle(i + 1)}`).join("")}Z`;
}
/** Part of a circle, clockwise from the top. */
function arc(reach: number, from: number, to: number): string {
  const at = (share: number) => `${(Math.sin(share * TAU) * reach).toFixed(1)} ${(-Math.cos(share * TAU) * reach).toFixed(1)}`;
  return `M${at(from)}A${reach} ${reach} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(to)}`;
}
const Rings = ({ count, share }: { count: number; share: number }) => <>{Array.from({ length: count }, (_, i) => {
  const reach = 12 - i * (count > 2 ? 2.7 : 3.6);
  return <g key={i}><path d={arc(reach, 0, share)} className="garden-line" />{share < 0.99 && <path d={arc(reach, share + 0.03, 0.985)} className="garden-dots" />}</g>;
})}</>;
const wave = (y: number) => `M-13 ${y}${Array.from({ length: 14 }, (_, i) => `L${(-13 + (i + 1) * 1.86).toFixed(1)} ${(y + Math.sin(i * 0.95 + 1) * 2.6).toFixed(1)}`).join("")}`;
const MOSS = [[-5, -4], [3, -6], [6, 2], [-1, 1], [-6, 5], [2, 7]] as const;

function marks(sized: boolean): { name: string; text: string; drawing: ReactNode }[] {
  return [
    { name: "Finished", text: sized ? "a pebble; bigger means more work" : "a pebble; sizes not recorded", drawing: <path d={outline(4)} className="garden-pebble" /> },
    { name: "Not finished", text: `an empty place; faint if it waits${sized ? ", half covered without a size" : ""}`, drawing: <path d={outline(4)} className="garden-dots" /> },
    { name: "How far", text: "rings are raked as far as it is finished", drawing: <Rings count={2} share={0.68} /> },
    { name: "Reach", text: "more rings, more need it", drawing: <Rings count={4} share={0.996} /> },
    { name: "Rough sand", text: "stories wait near here", drawing: [-8, -3, 2, 7].map((y) => <path key={y} d={wave(y)} className="garden-line" />) },
    { name: "Moss", text: "every story is finished", drawing: <><circle r="11.5" className="garden-moss" />{MOSS.map(([x, y]) => <path key={x} d={`M${x - 2} ${y - 1}L${x} ${y + 1}L${x + 2} ${y - 1.4}`} className="garden-tuft" />)}</> },
  ];
}

export function GardenKey({ scope, sized, hasStory }: { scope: string; sized: boolean; hasStory: boolean }) {
  const [isOpen, setOpen] = useState(() => !isKeySeen(scope)), id = useId(), box = useRef<HTMLDivElement>(null);
  const first = useRef(isOpen);
  useEffect(() => {
    if (!first.current) return;
    keep(scope, { keySeen: true });
    // Not while someone reads it, and not while the page is out of sight.
    let left = OPEN_MS;
    const timer = setInterval(() => {
      if (!document.hidden && !box.current?.matches(":hover,:focus-within")) left -= 250;
      if (left > 0) return;
      clearInterval(timer);
      if (first.current) setOpen(false);
    }, 250);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { if (hasStory && first.current) setOpen(false); }, [hasStory]);
  return <div className="garden-key" data-open={isOpen} ref={box}>
    {isOpen && <dl id={id}>{marks(sized).map(({ name, text, drawing }) => <div key={name}>
      <svg viewBox="-13 -15 26 30" aria-hidden="true">{drawing}</svg>
      <dt>{name}</dt><dd>{text}</dd>
    </div>)}</dl>}
    <button type="button" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onClick={() => { first.current = false; setOpen(!isOpen); }}>{isOpen ? "Hide key" : "Show key"}</button>
  </div>;
}
