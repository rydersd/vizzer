import { memo, useLayoutEffect, useMemo, useRef } from "react";

import { languageName, type CopyProps } from "./api";
import { appUnit, createCopyTable, discussionKeys, entryId, formNames, type CopyEntry } from "./copy-table-model";
import { Editor, type Editing } from "./editor";
import { hasNoWords, SlotText } from "./slots";

function Wording({ entry, language }: { entry: CopyEntry; language: string }) {
  return (
    <>
      {formNames(entry, language).map((form) => {
        const app = appUnit(entry, language, form);
        const review = entry.review?.[language]?.[form];
        const status =
          review?.state === "proposed"
            ? "Proposed"
            : review?.state === "approved"
              ? review.waiting
                ? "Approved, not in the app yet"
                : "Approved"
              : review?.state === "sent back"
                ? "Sent back"
                : "";
        const compare =
          review && (review.state === "proposed" || review.waiting || review.state === "sent back");
        return (
          <div key={form}>
            {form ? <span className="copy-form">{form}: </span> : null}
            <span className="copy-text" lang={language}>
              <SlotText text={compare ? review.text : app?.text || "Missing"} />
            </span>
            {status ? (
              <small className="copy-note">
                {status} · {review?.by}
                {review?.reason ? ` — ${review.reason}` : ""}
              </small>
            ) : null}
            {compare ? (
              <small className="copy-note copy-text">
                In the app · <span lang={language}><SlotText text={app?.text || "Missing"} /></span>
              </small>
            ) : null}
            {review?.reopened ? <small className="copy-note">{review.reopened}</small> : null}
            {app?.state && app.state !== "translated" ? (
              <small className="copy-note">Catalog state: {app.state}</small>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function ruleNote({ sources }: CopyEntry) {
  if (sources?.kind === "rule") return sources.category === "rule" ? "kind and category by rule" : "by rule";
  return sources?.category === "rule" ? "category by rule" : null;
}

type Layout = {
  stories: CopyProps["stories"];
  languages: string[];
  apps: Map<string, string>;
  source?: string;
  hasRule: boolean;
};

// Unchanged cells can stay in place through selection, edits and saves.
const Cells = memo(function Cells({ entry, layout }: { entry: CopyEntry; layout: Layout }) {
  const { languages, source, apps, stories, hasRule } = layout;
  const copyChanged = entry.owner !== null && stories[entry.owner]?.copyChanged;
  const showKey = entry.text !== entry.key && entry.text.replace(/%\d+\$/g, "%") !== entry.key;
  const missing = entry.missing?.filter((code) => !entry.review?.[code]);
  return (
    <>
      <td>
        {showKey ? <code>{entry.key}</code> : null}
        {source && entry.languages?.[source] ? <Wording entry={entry} language={source} /> : <SlotText text={entry.text} />}
        {hasNoWords(entry.text) ? <small className="copy-note">No words to translate.</small> : null}
        {entry.discussion && discussionKeys(entry).has("open") ? (
          <span className="copy-badge">Open discussion</span>
        ) : null}
        {entry.storyChanged || copyChanged ? (
          <span className="copy-flags" aria-label="Changed status">
            {entry.storyChanged ? <span className="copy-badge">Story changed</span> : null}
            {copyChanged ? <span className="copy-badge">Text changed</span> : null}
          </span>
        ) : null}
        {entry.note ? <small className="copy-note">{entry.note}</small> : null}
      </td>
      {languages.length ? (
        <td>
          {languages
            .filter((code) => entry.languages?.[code] || entry.review?.[code])
            .map((code) => (
              <div key={code} className="copy-translation">
                <span className="copy-note">{languageName(code)}</span>
                <div>
                  <Wording language={code} entry={entry} />
                </div>
              </div>
            ))}
          {missing?.length ? (
            <mark className="copy-missing">Missing {missing.map(languageName).join(", ")}</mark>
          ) : null}
        </td>
      ) : null}
      {apps.size ? (
        <td data-label="App">
          {apps.get(entry.catalog!)}
          {entry.alsoIn?.length ? (
            <small className="copy-note">
              also in {entry.alsoIn.map((id) => apps.get(id) ?? id).join(", ")}
            </small>
          ) : null}
        </td>
      ) : null}
      <td data-label="Kind">
        {entry.kind}
        {ruleNote(entry) ? <small className="copy-note">{ruleNote(entry)}</small> : null}
      </td>
      <td data-label="Owner">{entry.owner ?? "unowned"}</td>
      {hasRule ? <td data-label="Rule">{entry.rule}</td> : null}
    </>
  );
});

type Controls = {
  editing: Editing | null;
  selected: Set<string>;
  toggle: (id: string) => void;
  open: string;
  setOpen: (id: string) => void;
};

function Row({
  entry,
  layout,
  controls,
  columns,
  byId,
}: {
  entry: CopyEntry;
  layout: Layout;
  controls: Controls;
  columns: number;
  byId: Map<string, CopyEntry>;
}) {
  const { editing, selected, toggle, open, setOpen } = controls;
  const button = useRef<HTMLButtonElement>(null);
  const id = entryId(entry);
  const label = `${entry.key} in ${layout.apps.get(entry.catalog!)}`;
  const opening = useRef(false);
  const panel = useRef<HTMLTableCellElement>(null);
  useLayoutEffect(() => {
    if (open === id && opening.current) {
      panel.current?.querySelector<HTMLInputElement>(".copy-fields input")?.focus();
      opening.current = false;
    }
  }, [id, open]);

  function close() {
    setOpen("");
    button.current?.focus();
  }
  return (
    <>
      <tr data-copy-entry={id}>
        {editing ? (
          <td>
            <input
              type="checkbox"
              aria-label={`Select ${label}`}
              checked={selected.has(id)}
              onChange={() => toggle(id)}
            />
            <button
              type="button"
              ref={button}
              aria-label={`Edit ${label}`}
              aria-expanded={open === id}
              onClick={() => {
                if (open === id) close();
                else {
                  opening.current = true;
                  setOpen(id);
                }
              }}
            >
              Edit
            </button>
            {editing.drafts.has(id) ? <small className="copy-note">Unsaved changes</small> : null}
          </td>
        ) : null}
        <Cells entry={entry} layout={layout} />
      </tr>
      {editing && open === id ? (
        <tr className="copy-editor-row">
          <td colSpan={columns} ref={panel}>
            <Editor
              entry={entry}
              others={(entry.alsoIn ?? [])
                .map((app) => byId.get(`${app}/${entry.key}`))
                .filter((row): row is CopyEntry => !!row)}
              apps={layout.apps}
              editing={editing}
              close={close}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function Table({
  entries,
  matches,
  visible,
  layout,
  controls,
}: {
  entries: CopyEntry[];
  matches: CopyEntry[];
  visible: CopyEntry[];
  layout: Layout;
  controls: Controls;
}) {
  const { source, apps, languages, hasRule } = layout;
  const columns =
    3 + Number(!!languages.length) + Number(!!apps.size) + Number(hasRule) + Number(!!controls.editing);
  const byId = useMemo(() => new Map(entries.map((entry) => [entryId(entry), entry])), [entries]);
  const counts = useMemo(() => {
    const totals = new Map<string, number>();
    for (const { category } of matches) totals.set(category, (totals.get(category) ?? 0) + 1);
    return totals;
  }, [matches]);
  const groups = useMemo(() => createCopyTable(visible).getRowModel().rows, [visible]);

  return (
    <section className="copy-table-wrap" aria-label="User interface text">
      <table className="copy-table">
        <thead>
          <tr>
            {controls.editing ? <th>Select</th> : null}
            <th>Text{source ? ` (${source})` : ""}</th>
            {languages.length ? <th>Translations</th> : null}
            {apps.size ? <th>App</th> : null}
            <th>Kind</th>
            <th>Owner</th>
            {hasRule ? <th>Rule</th> : null}
          </tr>
        </thead>
        {groups.length ? (
          groups.map((group) => {
            const category = group.getValue<string>("category");
            return (
              <tbody key={group.id}>
                <tr className="copy-category-row">
                  <th colSpan={columns}>
                    {category} <span>{counts.get(category)}</span>
                  </th>
                </tr>
                {group.subRows.map(({ original }) => (
                  <Row
                    key={entryId(original)}
                    entry={original}
                    layout={layout}
                    controls={controls}
                    columns={columns}
                    byId={byId}
                  />
                ))}
              </tbody>
            );
          })
        ) : (
          <tbody>
            <tr className="copy-empty-row">
              <td colSpan={columns}>
                {entries.length ? "No entries match these filters" : "No interface text in this catalog"}
              </td>
            </tr>
          </tbody>
        )}
      </table>
    </section>
  );
}
