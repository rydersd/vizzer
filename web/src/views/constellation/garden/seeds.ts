import type { Seeds } from "./types";

/** Which garden is shown, what is selected in it and how it looks: kept in the page's address, and in this browser. */

/** Island and story by id, so that a link still opens the same one after the project has changed. */
export interface Place { seeds: Seeds; island: string | null; story: string | null }

const keyFor = (scope: string) => `vizzer:garden:${scope}`;
const isSeed = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9]{1,24}$/i.test(value);

function kept(scope: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(keyFor(scope)) ?? "{}");
    return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Remembers it for the next visit, when the browser allows that. */
export function keep(scope: string, values: Record<string, unknown>): void {
  try { localStorage.setItem(keyFor(scope), JSON.stringify({ ...kept(scope), ...values })); } catch { /* It lasts for this visit. */ }
}

export const keptLook = (scope: string) => (kept(scope).look === "ink" ? "ink" : "sand");
export const isKeySeen = (scope: string) => kept(scope).keySeen === true;

/** The address wins over what was kept, so that a link opens the garden it was made in. */
export function readPlace(scope: string, address: string): Place {
  const values = new URLSearchParams(address.split("?")[1] ?? ""), old = kept(scope);
  const seed = (name: keyof Seeds) => [values.get(name), old[name]].find(isSeed) ?? "1";
  return { seeds: { garden: seed("garden"), formations: seed("formations") }, island: values.get("island"), story: values.get("story") };
}

export function addressOf({ seeds, island, story }: Place): string {
  const values = new URLSearchParams({ garden: seeds.garden, formations: seeds.formations });
  // Stories without a capability have an island with an empty id.
  if (island !== null) values.set("island", island);
  if (story) values.set("story", story);
  return `#garden?${values}`;
}

/** Only these two buttons ask for real chance. */
export const newSeed = () => Math.floor(100 + Math.random() * 99_900).toString();
