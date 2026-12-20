import {
  columnGroupingFeature,
  constructTable,
  createColumnHelper,
  createGroupedRowModel,
  tableFeatures,
} from "@tanstack/react-table";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";

export interface CopyEntry {
  key: string;
  text: string;
  kind: string;
  category: string;
  owner: string | null;
  rule: string;
  storyChanged: boolean;
  variants?: string[];
}

export interface CopyTableFilters {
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

function matches(entry: CopyEntry, filters: CopyTableFilters): boolean {
  if (filters.kind && entry.kind !== filters.kind) return false;
  if (filters.category && entry.category !== filters.category) return false;
  if (filters.owner && entry.owner !== filters.owner) return false;
  if (filters.unowned && entry.owner !== null) return false;

  const keyword = filters.keyword?.trim().toLocaleLowerCase();
  return !keyword || entry.text.toLocaleLowerCase().includes(keyword);
}

/**
 * Make the read-only inventory table's final row model. Filtering is resolved
 * before TanStack groups the stable, category-sorted entry list.
 */
export function createCopyTable(entries: CopyEntry[], filters: CopyTableFilters = {}) {
  const data = entries
    .filter((entry) => matches(entry, filters))
    .sort((left, right) => (
      left.category.localeCompare(right.category) || left.key.localeCompare(right.key)
    ));

  return constructTable({
    features,
    columns,
    data,
    getRowId: (entry) => entry.key,
    initialState: { grouping: ["category"] },
  });
}
