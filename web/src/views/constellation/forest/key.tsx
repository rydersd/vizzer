import { useLayoutEffect, useMemo, useState } from "react";

import { useLandKey, type KeyRow } from "../land-key";
import { onColorChange, readTheme } from "../land-theme";
import { TINT } from "./draw";
import { KIND_ORDER, leafArt, type Kind } from "./kinds";
import type { LeafState } from "./model";
import { hash, random } from "./numbers";
import { css, type ForestTheme } from "./theme";

const KINDS = [...new Set(KIND_ORDER)];
const STATES = [
  ["done", "Finished", "filled in"],
  ["open", "Unfinished", "nothing in its way"],
  ["waiting", "Waiting", "needs something unfinished"],
] as const;

function sample(theme: ForestTheme, kind: Kind, state: LeafState, size = 8.6, broken = false) {
  const art = leafArt(kind, size, state, random(hash(`key:${kind}`)), theme.roughness, broken);
  const color = theme.leaves[kind][0];
  return <svg key={`${kind}:${size}:${broken}`} viewBox="-1 -13 27 26" aria-hidden="true">
    {art.fill && <path d={art.fill} fill={css(color)} fillOpacity={color === theme.ink ? TINT.ink : TINT.color} />}
    <path d={art.line} fill="var(--ink)" />
  </svg>;
}

export function useForestKey(hasSizes: boolean, enabled: boolean) {
  const [theme, setTheme] = useState(readTheme);
  useLayoutEffect(() => onColorChange(() => setTheme(readTheme())), []);
  const { rows, icon } = useMemo(() => {
    const rows: KeyRow[] = STATES.map(([state, name, text], slot) => ({
      name, text, slot, marks: KINDS.map((kind) => sample(theme, kind, state)),
    }));
    rows.push(hasSizes ? {
      name: "Size", text: "A bigger leaf is a bigger story. A broken outline has no size yet.",
      marks: [sample(theme, KINDS[0]!, "open", 4), sample(theme, KINDS[0]!, "open", 11), sample(theme, KINDS[0]!, "open", 8.6, true)],
    } : { name: "", text: "Sizes not recorded.", marks: [] });
    return { rows, icon: STATES.map(([state]) => <span key={state}>{sample(theme, KINDS[0]!, state)}</span>) };
  }, [theme, hasSizes]);
  return useLandKey("forest", rows, icon, "The kind of tree, the land, the rivers and the wind have no meaning.", enabled);
}
