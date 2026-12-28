import { Checkbox } from "@base-ui/react/checkbox";
import { Input } from "@base-ui/react/input";
import { useDeferredValue, useMemo, useState } from "react";

import { Heading } from "../../components/ui/heading";
import { createCopyTable, type CopyEntry, type CopyTableFilters } from "./copy-table-model";

const PAGE_SIZE = 100;
const collator = new Intl.Collator(undefined, { sensitivity: "base" });

// Stable defaults, so a page without them does not recompute on every render.
const NO_LANGUAGES: string[] = [];
const NO_CATALOGS: { id: string; title: string; path: string }[] = [];

export interface CopyProps {
  available: boolean;
  entries: CopyEntry[];
  stories: Record<string, { copyChanged: boolean }>;
  reason?: string;
  catalogs?: { id: string; title: string; path: string }[];
  languages?: string[];
  sourceLanguage?: string;
  gitRef?: { name: string; commit: string; date: string };
}

function optionValues(entries: CopyEntry[], field: "kind" | "category" | "owner") {
  return [
    ...new Set(
      entries.map((entry) => entry[field]).filter((value): value is string => typeof value === "string"),
    ),
  ].sort(collator.compare);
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

const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });

function languageName(code: string) {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code; // a catalog can hold a code the browser does not know
  }
}

/** Xcode numbers the values in a text ("%1$@") where its key has plain ones ("%@"). */
function sameWords(text: string, key: string) {
  return text === key || text.replace(/%\d+\$/g, "%") === key;
}

function refDescription(gitRef: CopyProps["gitRef"]) {
  if (!gitRef) return null;
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(gitRef.date));
  return `From ${gitRef.name} at ${gitRef.commit.slice(0, 9)}, ${date}`;
}

export function CopyView({
  available,
  entries,
  stories,
  reason,
  catalogs = NO_CATALOGS,
  languages = NO_LANGUAGES,
  sourceLanguage,
  gitRef,
}: CopyProps) {
  const [filters, setFilters] = useState<CopyTableFilters>({ keyword: "", unowned: false });
  const [page, setPage] = useState(0);
  const keyword = useDeferredValue(filters.keyword ?? "");
  const table = useMemo(() => createCopyTable(entries, { ...filters, keyword }), [entries, filters, keyword]);
  const groups = table.getRowModel().rows;
  const matches = useMemo(
    () => groups.flatMap((group) => group.subRows.map((row) => row.original)),
    [groups],
  );
  const pageEntries = new Set(matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE));
  const facts = useMemo(
    () => ({
      hasRule: entries.some((entry) => entry.rule),
      kinds: optionValues(entries, "kind"),
      categories: optionValues(entries, "category"),
      owners: optionValues(entries, "owner"),
      missing: new Map(
        languages.map((language) => [
          language,
          entries.filter((entry) => entry.missing?.includes(language)).length,
        ]),
      ),
    }),
    [entries, languages],
  );
  const { hasRule } = facts;
  const hasApps = catalogs.length > 0;
  const hasLanguages = languages.length > 0;
  const catalogById = new Map(catalogs.map((catalog) => [catalog.id, catalog]));
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const first = matches.length ? page * PAGE_SIZE + 1 : 0;
  const last = Math.min(matches.length, (page + 1) * PAGE_SIZE);

  if (!available)
    return (
      <main className="copy-page">
        <Heading level={1}>Interface copy</Heading>
        <p className="copy-unavailable">
          {reason ?? "Interface copy is unavailable. Configure [interface_copy] to view this inventory."}
        </p>
      </main>
    );

  const update = (change: Partial<CopyTableFilters>) => {
    setPage(0);
    setFilters((current) => ({ ...current, ...change }));
  };
  const columns = 3 + Number(hasLanguages) + Number(hasApps) + Number(hasRule);

  return (
    <main className="copy-page">
      <header className="copy-heading">
        <div>
          <Heading level={1}>Interface copy</Heading>
          <p>
            {entries.length.toLocaleString()} entries · {matches.length.toLocaleString()} match
            {matches.length === 1 ? "" : "es"}
          </p>
          {refDescription(gitRef) ? <p>{refDescription(gitRef)}</p> : null}
        </div>
      </header>
      <section className="copy-filters" aria-label="Copy filters">
        <label className="copy-field copy-keyword">
          <span>Search</span>
          <Input
            placeholder="Search interface text"
            value={filters.keyword ?? ""}
            onValueChange={(value) => update({ keyword: value })}
          />
        </label>
        {catalogs.length > 1 ? (
          <label className="copy-field">
            <span>App</span>
            <select
              value={filters.catalog ?? ""}
              onChange={(event) => update({ catalog: event.target.value || undefined })}
            >
              <option value="">All apps</option>
              {catalogs.map((catalog) => (
                <option value={catalog.id} key={catalog.id}>
                  {catalog.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {languages.length ? (
          <label className="copy-field">
            <span>Missing language</span>
            <select
              value={filters.missing ?? ""}
              onChange={(event) => update({ missing: event.target.value || undefined })}
            >
              <option value="">All languages</option>
              {languages.map((language) => (
                <option key={language} value={language}>
                  {languageName(language)} ({(facts.missing.get(language) ?? 0).toLocaleString()} missing)
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="copy-field">
          <span>Kind</span>
          <select
            value={filters.kind ?? ""}
            onChange={(event) => update({ kind: event.target.value || undefined })}
          >
            <option value="">All kinds</option>
            {facts.kinds.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="copy-field">
          <span>Category</span>
          <select
            value={filters.category ?? ""}
            onChange={(event) => update({ category: event.target.value || undefined })}
          >
            <option value="">All categories</option>
            {facts.categories.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="copy-field">
          <span>Owner</span>
          <select
            value={filters.owner ?? ""}
            onChange={(event) => update({ owner: event.target.value || undefined })}
          >
            <option value="">All owners</option>
            {facts.owners.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="copy-unowned">
          <Checkbox.Root
            checked={filters.unowned ?? false}
            onCheckedChange={(unowned) => update({ unowned })}
          >
            <Checkbox.Indicator>✓</Checkbox.Indicator>
          </Checkbox.Root>
          <span>Unowned only</span>
        </label>
      </section>
      <section className="copy-table-wrap" aria-label="Interface copy inventory">
        <table className="copy-table">
          <thead>
            <tr>
              <th>Text{sourceLanguage ? ` (${sourceLanguage})` : ""}</th>
              {hasLanguages ? <th>Translations</th> : null}
              {hasApps ? <th>App</th> : null}
              <th>Kind</th>
              <th>Owner</th>
              {hasRule ? <th>Rule</th> : null}
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr className="copy-empty-row">
                <td colSpan={columns}>
                  {entries.length === 0
                    ? "No interface copy in this catalog"
                    : "No entries match these filters"}
                </td>
              </tr>
            ) : (
              groups.map((group) => {
                const visible = group.subRows
                  .map((row) => row.original)
                  .filter((entry) => pageEntries.has(entry));
                if (!visible.length) return null;
                return (
                  <GroupRows
                    key={group.id}
                    category={group.getValue<string>("category")}
                    count={group.subRows.length}
                    entries={visible}
                    stories={stories}
                    languages={languages}
                    sourceLanguage={sourceLanguage}
                    catalogById={catalogById}
                    columns={columns}
                    hasRule={hasRule}
                  />
                );
              })
            )}
          </tbody>
        </table>
      </section>
      {matches.length ? (
        <nav className="copy-pager" aria-label="Copy pages">
          <button type="button" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>
            Previous
          </button>
          <span>
            {first.toLocaleString()}–{last.toLocaleString()} of {matches.length.toLocaleString()}
          </span>
          <button
            type="button"
            disabled={page >= pageCount - 1}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </nav>
      ) : null}
    </main>
  );
}

function GroupRows({
  category,
  count,
  entries,
  stories,
  languages,
  sourceLanguage,
  catalogById,
  columns,
  hasRule,
}: {
  category: string;
  count: number;
  entries: CopyEntry[];
  stories: CopyProps["stories"];
  languages: string[];
  sourceLanguage: string | undefined;
  catalogById: Map<string, { id: string; title: string; path: string }>;
  columns: number;
  hasRule: boolean;
}) {
  return (
    <>
      <tr className="copy-category-row">
        <th colSpan={columns}>
          {category} <span>{count}</span>
        </th>
      </tr>
      {entries.map((entry) => (
        <tr
          data-copy-entry={`${entry.catalog ?? ""}/${entry.key}`}
          key={`${entry.catalog ?? ""}/${entry.key}`}
        >
          <td>
            {sameWords(entry.text, entry.key) ? null : <code>{entry.key}</code>}
            <div>
              {entry.text} {changeBadges(entry, stories)}
            </div>
            {Object.entries(sourceForms(entry, sourceLanguage)).map(([name, form]) => (
              <small className="copy-note" key={name}>
                {name}: <span>{form.text}</span>
              </small>
            ))}
            {entry.note ? <small className="copy-note">{entry.note}</small> : null}
          </td>
          {languages.length ? (
            <td>
              {languages
                .filter((language) => entry.languages?.[language])
                .map((language) => (
                  <Translation key={language} language={language} entry={entry} />
                ))}
              {entry.missing?.length ? (
                <mark className="copy-missing">Missing {entry.missing.map(languageName).join(", ")}</mark>
              ) : null}
            </td>
          ) : null}
          {catalogById.size ? (
            <td>
              {entry.catalog ? (
                <>
                  {catalogById.get(entry.catalog)?.title ?? entry.catalog}
                  {entry.alsoIn?.length ? (
                    <small className="copy-note">
                      also in {entry.alsoIn.map((id) => catalogById.get(id)?.title ?? id).join(", ")}
                    </small>
                  ) : null}
                </>
              ) : null}
            </td>
          ) : null}
          <td>
            {entry.kind}
            {ruleNote(entry) ? <small className="copy-note">{ruleNote(entry)}</small> : null}
          </td>
          <td>{entry.owner ?? "unowned"}</td>
          {hasRule ? <td>{entry.rule}</td> : null}
        </tr>
      ))}
    </>
  );
}

/** Rows sit under their category, so both notes go beside the kind. */
function ruleNote({ sources }: CopyEntry) {
  if (sources?.kind === "rule") return sources.category === "rule" ? "kind and category by rule" : "by rule";
  return sources?.category === "rule" ? "category by rule" : null;
}

function sourceForms(entry: CopyEntry, sourceLanguage: string | undefined) {
  return (sourceLanguage && entry.languages?.[sourceLanguage]?.forms) || {};
}

function Translation({ language, entry }: { language: string; entry: CopyEntry }) {
  const value = entry.languages?.[language];
  if (!value) return null;
  const forms: [string, { text: string; state: string }][] =
    value.forms && Object.keys(value.forms).length ? Object.entries(value.forms) : [["", value]];
  return (
    <div className="copy-translation">
      <span className="copy-note">{languageName(language)}</span>
      <div>
        {forms.map(([name, form]) => (
          <div key={name}>
            {name ? <span className="copy-form">{name}: </span> : null}
            {form.text}
            {form.state && form.state !== "translated" ? (
              <small className="copy-note">Catalog state: {form.state}</small>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
