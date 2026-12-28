import {
  columnGroupingFeature,
  constructTable,
  createColumnHelper,
  createGroupedRowModel,
  tableFeatures,
} from "@tanstack/react-table";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";

export interface CopyLanguage {
  text: string;
  state: string;
  forms?: Record<string, { text: string; state: string }>;
}

export interface CopyEntry {
  key: string;
  text: string;
  kind: string;
  category: string;
  owner: string | null;
  rule: string;
  storyChanged: boolean;
  variants?: string[];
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

function searchText(entry: CopyEntry): string {
  const cached = searchStrings.get(entry);
  if (cached !== undefined) return cached;
  const languages = Object.values(entry.languages ?? {}).flatMap((language) => [
    language.text,
    ...Object.values(language.forms ?? {}).map((form) => form.text),
  ]);
  const value = [entry.key, entry.note ?? "", entry.text, ...languages].join("\u0000").toLowerCase();
  searchStrings.set(entry, value);
  return value;
}

function matches(entry: CopyEntry, filters: CopyTableFilters): boolean {
  if (filters.catalog && entry.catalog !== filters.catalog) return false;
  if (filters.missing && !entry.missing?.includes(filters.missing)) return false;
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
    sorted = [...entries].sort(
      (left, right) =>
        collator.compare(left.category, right.category) ||
        collator.compare(left.catalog ?? "", right.catalog ?? "") ||
        collator.compare(left.key, right.key),
    );
    sortedEntries.set(entries, sorted);
  }
  return sorted;
}

/** Make grouped matching rows; paging belongs to the view, after grouping. */
export function createCopyTable(entries: CopyEntry[], filters: CopyTableFilters = {}) {
  const data = inOrder(entries).filter((entry) => matches(entry, filters));
  return constructTable({
    features,
    columns,
    data,
    getRowId: (entry) => `${entry.catalog ?? ""}\u0000${entry.key}`,
    initialState: { grouping: ["category"] },
  });
}
