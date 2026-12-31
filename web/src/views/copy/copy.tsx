import { Checkbox } from "@base-ui/react/checkbox";
import { Input } from "@base-ui/react/input";
import { useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { Heading } from "../../components/ui/heading";
import {
  languageName,
  loadPage,
  Refused,
  saveChanges,
  type CopyProps,
  type LivePage,
  type Save,
} from "./api";
import {
  discussionKeys,
  entryId,
  matchingEntries,
  replaceEntries,
  reviewKeys,
  topics,
  type CopyEntry,
  type CopyTableFilters,
} from "./copy-table-model";
import { BulkEditor, type Drafts, type Editing } from "./editor";
import { Table } from "./table";
import { PageThemes } from "./themes";

export type { CopyProps } from "./api";

const PAGE_SIZE = 50;
const collator = new Intl.Collator(undefined, { sensitivity: "base" });
const READ_ONLY = "Open this page from Vizzer to edit.";
const NO_LANGUAGES: string[] = [];
const NO_CATALOGS: { id: string; title: string; path: string }[] = [];
const reviewerKey = "vizzer.copy.reviewer";
const reviewLabels = {
  missing: "missing",
  unreviewed: "not reviewed",
  proposed: "proposed",
  approved: "approved",
  waiting: "approved but not in the app yet",
  "sent back": "sent back",
};

function reviewOptions(entries: CopyEntry[], codes: string[]) {
  return codes.map((code) => {
    const counts = new Map<string, number>();
    for (const row of entries) {
      for (const key of reviewKeys(row, code)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const name = languageName(code);
    return (
      <optgroup key={code} label={name}>
        {Object.entries(reviewLabels).map(([state, label]) => {
          const key = `${code}:${state}`;
          const count = counts.get(key);
          return count ? (
            <option key={key} value={key}>
              {name}: {label} ({count})
            </option>
          ) : null;
        })}
      </optgroup>
    );
  });
}

function discussionOptions(entries: CopyEntry[], codes: string[]) {
  const counts = new Map<string, number>();
  for (const row of entries) {
    if (!row.discussion) continue;
    for (const key of discussionKeys(row)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  function option(key: string, label: string) {
    return (
      <option key={key} value={key}>
        {label} ({counts.get(key) ?? 0})
      </option>
    );
  }
  return (
    <>
      <option value="">All ({entries.length})</option>
      {option("open", "Open")}
      <optgroup label="Open by topic">
        {Object.entries(topics).map(([key, label]) => option(key, label))}
      </optgroup>
      <optgroup label="Open by language">
        {option("language:", languageName(codes[0] ?? "en"))}
        {codes.slice(1).map((code) => option(`language:${code}`, languageName(code)))}
      </optgroup>
    </>
  );
}

function optionValues(entries: CopyEntry[], field: "kind" | "category" | "owner") {
  return [
    ...new Set(
      entries.map((entry) => entry[field]).filter((value): value is string => typeof value === "string"),
    ),
  ].sort(collator.compare);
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

export function CopyView(initial: CopyProps) {
  const [live, setLive] = useState<LivePage | null>(null);
  const [hubUrl, setHubUrl] = useState<string>();
  const [customName, setCustomName] = useState(false);
  const [offline, setOffline] = useState("");
  const [name, setName] = useState("");
  const [alert, setAlert] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [drafts] = useState<Drafts>(() => new Map());
  const [, dirtyChanged] = useReducer((count: number) => count + 1, 0);
  const [open, setOpen] = useState("");
  const [selection, setSelection] = useState(new Set<string>());
  const [filters, setFilters] = useState<CopyTableFilters>({});
  const [pageIndex, setPage] = useState(0);
  const {
    available,
    entries,
    stories,
    reason,
    catalogs = NO_CATALOGS,
    languages = NO_LANGUAGES,
    sourceLanguage,
    automatedReviewers,
    gitRef,
  } = live ?? initial;

  useEffect(() => {
    const controller = new AbortController();
    loadPage(controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setHubUrl(page?.hubUrl);
        if (
          !page?.available ||
          !page.catalogs?.length ||
          !page.sourceLanguage ||
          !page.entries.every((entry) => entry.version)
        ) {
          setOffline(READ_ONLY);
          return;
        }
        try {
          const stored = localStorage.getItem(reviewerKey) ?? "";
          if (!page.automatedReviewers?.includes(stored.trim())) {
            setName(stored);
            setCustomName(!!stored && !page.reviewers.some((r) => r.name === stored));
          }
        } catch {
          // Local storage is optional.
        }
        setLive(page);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setOffline(error instanceof Refused ? error.message : READ_ONLY);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (!drafts.size && !pending.current) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [drafts]);

  function identify(value: string) {
    setName(value);
    try {
      localStorage.setItem(reviewerKey, value);
    } catch {
      // The name still works for this page.
    }
  }

  const automated = useMemo(() => new Set(automatedReviewers), [automatedReviewers]);
  const by = automated.has(name.trim()) ? "" : name.trim();
  const save: Save = async (changes) => {
    if (!live || pending.current || !by || !changes.length) return false;
    pending.current = true;
    setSaving(true);
    setAlert("");
    try {
      const result = await saveChanges(live.csrfToken, by, changes);
      const discussionOnly = changes.every((change) => "topic" in change || "flag" in change);
      const updated = replaceEntries(entries, result.entries, discussionOnly);
      setLive({ ...live, entries: updated, stories: result.stories ?? stories });
      if (result.stale) {
        // A new category or review state may have moved the editor off this page.
        if (open && changes.some((change) => `${change.catalog}/${change.key}` === open)) {
          const active = (row: CopyEntry) => entryId(row) === open;
          let index = matchingEntries(updated, filters).findIndex(active);
          if (index < 0) {
            setFilters({});
            index = matchingEntries(updated, {}).findIndex(active);
          }
          if (index >= 0) setPage(Math.floor(index / PAGE_SIZE));
        }
        setAlert(result.error || "The text changed. Check it before saving again.");
        return false;
      }
      // A select cannot display an active filter once its last option is gone.
      setFilters((current) => {
        const next = { ...current };
        for (const field of ["category", "kind", "owner", "review", "discussion"] as const) {
          if (current[field] && !matchingEntries(updated, { [field]: current[field] }).length)
            delete next[field];
        }
        return next;
      });
      return true;
    } catch (error) {
      setAlert(error instanceof Error ? error.message : "Could not save. Please try again.");
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const codes = useMemo(
    () => [...new Set(sourceLanguage ? [sourceLanguage, ...languages] : languages)],
    [sourceLanguage, languages],
  );
  const facts = useMemo(
    () => ({
      kinds: optionValues(entries, "kind"),
      categories: optionValues(entries, "category"),
      owners: optionValues(entries, "owner"),
      options: reviewOptions(entries, codes),
      discussions: discussionOptions(entries, codes),
    }),
    [entries, codes],
  );
  const layout = useMemo(
    () => ({
      stories,
      automated,
      source: sourceLanguage,
      languages: languages.filter((code) => code !== sourceLanguage),
      apps: new Map(catalogs.map((catalog) => [catalog.id, catalog.title])),
      hasRule: entries.some((entry) => entry.rule),
    }),
    [entries, catalogs, languages, sourceLanguage, stories, automated],
  );
  // The box shows each key at once; drawing a page of new rows may follow a frame later.
  const settled = useDeferredValue(filters);
  const matches = useMemo(() => matchingEntries(entries, settled), [entries, settled]);
  const selected = useMemo(() => matches.filter((row) => selection.has(entryId(row))), [matches, selection]);
  // Remove hidden rows permanently, even if the next filter brings them back.
  useEffect(() => {
    if (selected.length !== selection.size) setSelection(new Set(selected.map(entryId)));
  }, [selected, selection]);

  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const page = Math.min(pageIndex, pageCount - 1);
  const first = matches.length ? page * PAGE_SIZE + 1 : 0;
  const last = Math.min(matches.length, (page + 1) * PAGE_SIZE);
  const visible = useMemo(() => matches.slice(page * PAGE_SIZE, last), [matches, page, last]);
  const editing: Editing | null = live
    ? {
        save,
        saving,
        by,
        drafts,
        dirtyChanged,
        reviewers: live.reviewers,
        reviewFilter: settled.review,
        discussionFilter: settled.discussion,
        languages: codes.filter(
          (code) =>
            code === sourceLanguage || !live.editableLanguages || live.editableLanguages.includes(code),
        ),
      }
    : null;

  function toggle(id: string) {
    const next = new Set(selection);
    if (!next.delete(id)) next.add(id);
    setSelection(next);
  }

  const breadcrumb = (
    <nav className="copy-breadcrumb" aria-label="Breadcrumb">
      {hubUrl ? (
        <>
          <a href={hubUrl}>Projects</a>
          <span aria-hidden="true">/</span>
        </>
      ) : null}
      <a href="constellation.html">{live?.projectName ?? initial.projectName ?? "Project"}</a>
      <span aria-hidden="true">/</span>
      <span aria-current="page">User interface text</span>
    </nav>
  );

  if (!available)
    return (
      <main className="copy-page">
        {breadcrumb}
        <header className="copy-heading">
          <Heading level={1}>User interface text</Heading>
          <PageThemes />
        </header>
        <p className="copy-unavailable">
          {reason ?? "User interface text is unavailable. Configure [interface_copy] to view it."}
        </p>
      </main>
    );

  const update = (change: Partial<CopyTableFilters>) => {
    setPage(0);
    setFilters((current) => ({ ...current, ...change }));
  };
  return (
    <main className="copy-page">
      {breadcrumb}
      <header className="copy-heading">
        <div>
          <Heading level={1}>User interface text</Heading>
          <p>
            {entries.length.toLocaleString()} entries · {matches.length.toLocaleString()} match
            {matches.length === 1 ? "" : "es"}
          </p>
          {refDescription(gitRef) ? <p>{refDescription(gitRef)}</p> : null}
        </div>
        <PageThemes />
      </header>
      {live ? (
        <section className="copy-actions">
          {live.reviewers.length ? (
            <label className="copy-field">
              <span>Reviewing as</span>
              <select
                value={customName ? "other:" : name}
                onChange={(event) => {
                  const other = event.target.value === "other:";
                  setCustomName(other);
                  identify(other ? "" : event.target.value);
                }}
                disabled={saving}
              >
                <option value="">Choose a reviewer</option>
                {live.reviewers.map(({ name }) => (
                  <option key={name}>{name}</option>
                ))}
                <option value="other:">Other name…</option>
              </select>
            </label>
          ) : null}
          {!live.reviewers.length || customName ? (
            <label className="copy-field">
              <span>Your name</span>
              <input value={name} onChange={(event) => identify(event.target.value)} disabled={saving} />
            </label>
          ) : null}
          {!live.reviewers.length ? (
            <small className="copy-note">
              No reviewers are configured for this page. You can edit, propose and discuss text. Approval and send back are
              unavailable.
            </small>
          ) : null}
          {automated.has(name.trim()) ? (
            <small className="copy-note">That name belongs to an automated reviewer. Enter your own name.</small>
          ) : !by ? (
            <small className="copy-note">Choose or enter your name to save, discuss or review.</small>
          ) : null}
          {saving ? <span role="status">Saving…</span> : null}
        </section>
      ) : catalogs.length ? (
        <p className="copy-note" role="status">
          {offline || "Loading the editing tools…"}
        </p>
      ) : null}
      <section className="copy-filters" aria-label="User interface text filters">
        <label className="copy-field copy-keyword">
          <span>Search</span>
          <Input
            placeholder="Search user interface text"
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
        {codes.length ? (
          <label className="copy-field">
            <span>Review</span>
            <select
              aria-label="Review"
              value={filters.review ?? ""}
              onChange={(event) => update({ review: event.target.value || undefined })}
            >
              <option value="">All reviews</option>
              {facts.options}
            </select>
          </label>
        ) : null}
        {codes.length ? (
          <label className="copy-field">
            <span>Discussion</span>
            <select
              aria-label="Discussion"
              value={filters.discussion ?? ""}
              onChange={(event) => update({ discussion: event.target.value || undefined })}
            >
              {facts.discussions}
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
      {editing ? (
        <>
          <datalist id="copy-kind">
            {facts.kinds.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="copy-category">
            {facts.categories.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="copy-story">
            {facts.owners.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <label className="copy-actions">
            <input
              type="checkbox"
              checked={!!matches.length && matches.length === selected.length}
              disabled={!matches.length}
              onChange={(event) => setSelection(new Set(event.target.checked ? matches.map(entryId) : []))}
            />
            Select all {matches.length.toLocaleString()} matches
          </label>
          {selected.length ? <BulkEditor rows={selected} editing={editing} /> : null}
        </>
      ) : null}
      {alert ? (
        <p className="copy-panel" role="alert">
          {alert}
        </p>
      ) : null}
      <Table
        entries={entries}
        matches={matches}
        visible={visible}
        layout={layout}
        controls={{ editing, selected: selection, toggle, open, setOpen }}
      />
      {matches.length ? (
        <nav className="copy-pager" aria-label="User interface text pages">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span>
            {first.toLocaleString()}–{last.toLocaleString()} of {matches.length.toLocaleString()}
          </span>
          <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </nav>
      ) : null}
    </main>
  );
}
