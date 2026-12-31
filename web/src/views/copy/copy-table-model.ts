import {
  columnGroupingFeature,
  constructTable,
  createColumnHelper,
  createGroupedRowModel,
  tableFeatures,
} from "@tanstack/react-table";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";

import { hasNoWords } from "./slots";

export interface CopyLanguage {
  text: string;
  state: string;
  forms?: Record<string, { text: string; state: string }>;
}

export interface Review {
  state: "missing" | "unreviewed" | "proposed" | "approved" | "sent back";
  text: string;
  inApp: string;
  by: string;
  waiting: boolean;
  reason?: string;
  reopened?: string;
}

export function isAutomatedReviewer(name: string) {
  return name.endsWith(".auto");
}

export function reviewLabel(review: Review | undefined) {
  if (review?.state === "proposed") return "Proposed";
  if (review?.state !== "approved" && review?.state !== "sent back") return "";
  const status = review.state === "approved" ? "Approved" : "Sent back";
  const label = isAutomatedReviewer(review.by) ? `${status} by automated review` : status;
  return review.waiting ? `${label}, not in the app yet` : label;
}

export const topics = { meaning: "Meaning", culture: "Cultural", length: "Length", other: "Other" };
export type Topic = keyof typeof topics;

export interface Discussion {
  id: string | null;
  open: boolean;
  topic: Topic;
  notes: { by: string; at: string; action: "flag" | "answer" | "close"; note: string }[];
}

export interface CopyEntry {
  discussion?: Record<string, Discussion>;
  version?: string;
  review?: Record<string, Record<string, Review>>;
  reviewForms?: Record<string, string[]>;
  key: string;
  text: string;
  kind: string;
  category: string;
  owner: string | null;
  rule: string;
  storyChanged: boolean;
  variants?: string[];
  deviceForms?: string[];
  catalog?: string;
  alsoIn?: string[];
  note?: string;
  languages?: Record<string, CopyLanguage>;
  missing?: string[];
  sources?: {
    kind: "set" | "comment" | "rule" | "default";
    category: "set" | "comment" | "rule" | "default";
    owner: "set" | "comment" | "default";
    rule: "set" | "comment" | "default";
  };
}

export interface CopyTableFilters {
  catalog?: string;
  missing?: string;
  review?: string;
  discussion?: string;
  kind?: string;
  category?: string;
  owner?: string;
  unowned?: boolean;
  keyword?: string;
}

const features = tableFeatures({
  coreReactivityFeature: storeReactivityBindings(),
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
});
const helper = createColumnHelper<typeof features, CopyEntry>();
const columns = helper.columns([
  helper.accessor("key", { header: "Key" }),
  helper.accessor("text", { header: "Text" }),
  helper.accessor("kind", { header: "Kind" }),
  helper.accessor("category", { header: "Category" }),
  helper.accessor("owner", { header: "Owner" }),
  helper.accessor("rule", { header: "Rule" }),
]);
const collator = new Intl.Collator(undefined, { sensitivity: "base" });
const sortedEntries = new WeakMap<CopyEntry[], CopyEntry[]>();
const searchStrings = new WeakMap<CopyEntry, string>();
const discussionFilters = new WeakMap<CopyEntry, Set<string>>();

function searchText(entry: CopyEntry): string {
  const cached = searchStrings.get(entry);
  if (cached !== undefined) return cached;
  const languages = Object.values(entry.languages ?? {}).flatMap((language) => [
    language.text,
    ...Object.values(language.forms ?? {}).map((form) => form.text),
  ]);
  const reviewed = Object.values(entry.review ?? {}).flatMap((forms) =>
    Object.values(forms).map((review) => review.text),
  );
  const value = [entry.key, entry.note ?? "", entry.text, ...languages, ...reviewed]
    .join("\u0000")
    .toLowerCase();
  searchStrings.set(entry, value);
  return value;
}

export function discussionKeys(entry: CopyEntry) {
  const cached = discussionFilters.get(entry);
  if (cached) return cached;
  const keys = new Set<string>();
  for (const [language, thread] of Object.entries(entry.discussion ?? {})) {
    if (!thread.open) continue;
    keys.add("open");
    keys.add(thread.topic);
    keys.add(`language:${language}`);
  }
  discussionFilters.set(entry, keys);
  return keys;
}

function matches(entry: CopyEntry, filters: CopyTableFilters): boolean {
  if (filters.catalog && entry.catalog !== filters.catalog) return false;
  if (filters.discussion && (!entry.discussion || !discussionKeys(entry).has(filters.discussion))) return false;
  if (filters.missing && !entry.missing?.includes(filters.missing)) return false;
  if (filters.review && !reviewKeys(entry, filters.review.split(":")[0]).has(filters.review)) return false;
  if (filters.kind && entry.kind !== filters.kind) return false;
  if (filters.category && entry.category !== filters.category) return false;
  if (filters.owner && entry.owner !== filters.owner) return false;
  if (filters.unowned && entry.owner !== null) return false;
  const keyword = filters.keyword?.trim().toLowerCase();
  return !keyword || searchText(entry).includes(keyword);
}

/** Sorting is the slow part, so each entry list is sorted once and then only filtered. */
function inOrder(entries: CopyEntry[]): CopyEntry[] {
  let sorted = sortedEntries.get(entries);
  if (sorted === undefined) {
    const wordless = new Set(entries.filter((entry) => hasNoWords(entry.text)));
    sorted = [...entries].sort(
      (left, right) =>
        collator.compare(left.category, right.category) ||
        Number(wordless.has(left)) - Number(wordless.has(right)) ||
        collator.compare(left.catalog ?? "", right.catalog ?? "") ||
        collator.compare(left.key, right.key),
    );
    sortedEntries.set(entries, sorted);
  }
  return sorted;
}

export const entryId = (entry: CopyEntry) => `${entry.catalog ?? ""}/${entry.key}`;

export function replaceEntries(entries: CopyEntry[], updates: CopyEntry[], discussionOnly = false) {
  const byId = new Map(updates.map((entry) => [entryId(entry), entry]));
  let moved = false;
  const replaced = inOrder(entries).map((entry) => {
    const update = byId.get(entryId(entry));
    // A discussion requires no version. Keep any edits bound to the wording the author saw.
    if (update && discussionOnly) return { ...entry, discussion: update.discussion };
    // A saved wording comes back without the Story flag, which it cannot change.
    const next = update ? { ...update, storyChanged: update.storyChanged ?? entry.storyChanged } : entry;
    if (next.category !== entry.category) moved = true;
    return next;
  });
  if (!moved) sortedEntries.set(replaced, replaced);
  return replaced;
}

export function formNames(entry: CopyEntry, language: string): string[] {
  if (entry.reviewForms?.[language]) return entry.reviewForms[language];
  const names = Object.keys(entry.languages?.[language]?.forms ?? {});
  const reviewed = Object.keys(entry.review?.[language] ?? {});
  return [...new Set([...(names.length ? names : (entry.variants ?? [""])), ...reviewed])];
}

export function appUnit(entry: CopyEntry, language: string, form: string) {
  const app = entry.languages?.[language];
  const find = (name: string) => (name ? app?.forms?.[name] : app?.forms ? undefined : app);
  // A plain translation of a plural text is its "other" form.
  const plain = form.match(/^(?:(.+)\.)?other$/);
  return find(form) ?? (plain && !entry.deviceForms?.includes(form) ? find(plain[1] ?? "") : undefined);
}

export function reviewKeys(entry: CopyEntry, language: string) {
  const keys = new Set<string>();
  for (const form of formNames(entry, language)) {
    const review = entry.review?.[language]?.[form];
    const state = review?.state ?? (appUnit(entry, language, form) ? "unreviewed" : "missing");
    keys.add(`${language}:${review?.waiting ? "waiting" : state}`);
  }
  return keys;
}

export function matchingEntries(entries: CopyEntry[], filters: CopyTableFilters) {
  return inOrder(entries).filter((entry) => matches(entry, filters));
}

/** Make grouped matching rows; paging belongs to the view, after grouping. */
export function createCopyTable(entries: CopyEntry[], filters: CopyTableFilters = {}) {
  const data = matchingEntries(entries, filters);
  return constructTable({
    features,
    columns,
    data,
    getRowId: (entry) => `${entry.catalog ?? ""}\u0000${entry.key}`,
    initialState: { grouping: ["category"] },
  });
}
