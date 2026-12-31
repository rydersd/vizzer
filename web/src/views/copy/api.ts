import type { CopyEntry, Topic } from "./copy-table-model";

export interface CopyProps {
  projectName?: string;
  available: boolean;
  entries: CopyEntry[];
  stories: Record<string, { copyChanged: boolean }>;
  reason?: string;
  catalogs?: { id: string; title: string; path: string }[];
  languages?: string[];
  sourceLanguage?: string;
  gitRef?: { name: string; commit: string; date: string };
}

export interface LivePage extends CopyProps {
  hubUrl?: string;
  csrfToken: string;
  reviewers: { name: string; languages: string[] }[];
  editableLanguages?: string[];
}

export type Fields = Partial<Record<"kind" | "category" | "story" | "rule", string | null>>;
export type Edit =
  | ({ action: "set" } & Fields)
  | ({ language: string; form: string } & (
      | { action: "propose"; text: string }
      // The page showed the reviewed wording, not only the text in the app.
      | { action: "approve"; reviewed: true }
      | { action: "return"; reason: string; reviewed: true }
    ));

export type DiscussionChange = Pick<CopyEntry, "catalog" | "key"> & { language: string } & (
  | { action: "flag"; topic: Topic; note: string }
  | { action: "answer"; flag: string; note: string }
  | { action: "close"; flag: string; note?: string }
);
export type Change = (Edit & Pick<CopyEntry, "catalog" | "key" | "version">) | DiscussionChange;
export type Save = (changes: Change[]) => Promise<boolean>;

export function forEntry({ catalog, key, version }: CopyEntry, edit: Edit): Change {
  return { ...edit, catalog, key, version };
}

const url = "/api/interface-copy";

export class Refused extends Error {}

/** Even a read-only or unavailable page may know the way back to the hub. */
export async function loadPage(signal: AbortSignal): Promise<LivePage | null> {
  if (location.protocol === "file:") return null;
  const response = await fetch(url, { signal });
  if (!response.ok) {
    const refused: { error?: string } | null = await response.json().catch(() => null);
    if (refused?.error) throw new Refused(refused.error);
    return null;
  }
  const page: LivePage = await response.json();
  if (!page.csrfToken || !Array.isArray(page.reviewers) || !Array.isArray(page.entries)) return null;
  return page;
}

export async function saveChanges(token: string, by: string, changes: Change[]) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": token },
    body: JSON.stringify({ by, changes }),
  });
  const result: { entries?: CopyEntry[]; stories?: CopyProps["stories"]; error?: string } =
    await response.json();
  if (!response.ok && response.status !== 409) throw new Error(result.error || "Could not save.");
  if (!Array.isArray(result.entries))
    throw new Error(result.error || "No entries came back. Check the page.");
  return { ...result, entries: result.entries, stale: response.status === 409 };
}

const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });

export function languageName(code: string) {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}
