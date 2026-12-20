import { Checkbox } from "@base-ui/react/checkbox";
import { Input } from "@base-ui/react/input";
import { useMemo, useState } from "react";

import { Heading } from "../../components/ui/heading";
import {
  createCopyTable,
  type CopyEntry,
  type CopyTableFilters,
} from "./copy-table-model";

export interface CopyProps {
  available: boolean;
  entries: CopyEntry[];
  stories: Record<string, { copyChanged: boolean }>;
  reason?: string;
}

function optionValues(entries: CopyEntry[], field: "kind" | "category" | "owner") {
  return [...new Set(entries.map((entry) => entry[field]).filter((value): value is string => (
    typeof value === "string"
  )))].sort((left, right) => left.localeCompare(right));
}

function changeBadges(entry: CopyEntry, stories: CopyProps["stories"]) {
  const copyChanged = entry.owner !== null && stories[entry.owner]?.copyChanged;
  if (!entry.storyChanged && !copyChanged) return null;

  return (
    <span className="copy-flags" aria-label="Changed status">
      {entry.storyChanged ? <span className="copy-badge">Story changed</span> : null}
      {copyChanged ? <span className="copy-badge">Copy changed</span> : null}
    </span>
  );
}

export function CopyView({ available, entries, stories, reason }: CopyProps) {
  const [filters, setFilters] = useState<CopyTableFilters>({ keyword: "", unowned: false });
  const table = useMemo(() => createCopyTable(entries, filters), [entries, filters]);

  if (!available) {
    return (
      <main className="copy-page">
        <Heading level={1}>Interface copy</Heading>
        <p className="copy-unavailable">
          {reason ?? "Interface copy is unavailable. Configure [interface_copy] to view this inventory."}
        </p>
      </main>
    );
  }

  const update = (change: Partial<CopyTableFilters>) => {
    setFilters((current) => ({ ...current, ...change }));
  };

  return (
    <main className="copy-page">
      <header className="copy-heading">
        <div>
          <Heading level={1}>Interface copy</Heading>
          <p>{entries.length} tracked entries</p>
        </div>
      </header>

      <section className="copy-filters" aria-label="Copy filters">
        <label className="copy-field copy-keyword">
          <span>Search text</span>
          <Input
            placeholder="Search interface text"
            value={filters.keyword ?? ""}
            onValueChange={(keyword) => update({ keyword })}
          />
        </label>
        <label className="copy-field">
          <span>Kind</span>
          <select value={filters.kind ?? ""} onChange={(event) => update({ kind: event.target.value || undefined })}>
            <option value="">All kinds</option>
            {optionValues(entries, "kind").map((kind) => <option key={kind}>{kind}</option>)}
          </select>
        </label>
        <label className="copy-field">
          <span>Category</span>
          <select value={filters.category ?? ""} onChange={(event) => update({ category: event.target.value || undefined })}>
            <option value="">All categories</option>
            {optionValues(entries, "category").map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>
        <label className="copy-field">
          <span>Owner</span>
          <select value={filters.owner ?? ""} onChange={(event) => update({ owner: event.target.value || undefined })}>
            <option value="">All owners</option>
            {optionValues(entries, "owner").map((owner) => <option key={owner}>{owner}</option>)}
          </select>
        </label>
        <label className="copy-unowned">
          <Checkbox.Root checked={filters.unowned ?? false} onCheckedChange={(unowned) => update({ unowned })}>
            <Checkbox.Indicator>✓</Checkbox.Indicator>
          </Checkbox.Root>
          <span>Unowned only</span>
        </label>
      </section>

      <section className="copy-table-wrap" aria-label="Interface copy inventory">
        <table className="copy-table">
          <thead>
            <tr>
              <th>Key</th>
              <th>Text</th>
              <th>Kind</th>
              <th>Owner</th>
              <th>Rule</th>
            </tr>
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr className="copy-empty-row">
                <td colSpan={5}>{entries.length === 0 ? "No interface copy in this catalog" : "No entries match these filters"}</td>
              </tr>
            ) : (
              table.getRowModel().rows.map((group) => (
                <GroupRows key={group.id} category={group.getValue<string>("category")} entries={group.subRows.map((row) => row.original)} stories={stories} />
              ))
            )}
          </tbody>
        </table>
      </section>
    </main>
  );
}

function GroupRows({ category, entries, stories }: {
  category: string;
  entries: CopyEntry[];
  stories: CopyProps["stories"];
}) {
  return (
    <>
      <tr className="copy-category-row"><th colSpan={5}>{category} <span>{entries.length}</span></th></tr>
      {entries.map((entry) => (
        <tr key={entry.key}>
          <td><code>{entry.key}</code></td>
          <td>{entry.text} {changeBadges(entry, stories)}</td>
          <td>{entry.kind}</td>
          <td>{entry.owner ?? "unowned"}</td>
          <td>{entry.rule}</td>
        </tr>
      ))}
    </>
  );
}
