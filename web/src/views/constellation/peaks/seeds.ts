import { useState } from "react";

import type { Seeds } from "./raise";

/** The land and stones chosen for a project, kept in this browser when it allows that. */

const keyFor = (scope: string) => `vizzer:peaks-seeds:${scope}`;

function stored(scope: string): Partial<Seeds> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(keyFor(scope)) ?? "{}");
    if (typeof value !== "object" || value === null) return {};
    const { land, stones } = value as Record<string, unknown>;
    return { ...(typeof land === "string" ? { land } : {}), ...(typeof stones === "string" ? { stones } : {}) };
  } catch {
    return {};
  }
}

function newSeed(): string {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 8 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
}

export function useSeeds(scope: string, project: string): [Seeds, (which: keyof Seeds) => void] {
  const [seeds, setSeeds] = useState<Seeds>(() => ({ land: project, stones: project, ...stored(scope) }));
  const renew = (which: keyof Seeds) => {
    const next = { ...seeds, [which]: newSeed() };
    setSeeds(next);
    try { localStorage.setItem(keyFor(scope), JSON.stringify(next)); } catch { /* It lasts for this visit. */ }
  };
  return [seeds, renew];
}
