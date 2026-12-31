import { useEffect, useState, type ReactNode } from "react";

import { forEntry, languageName, type Edit, type Fields, type LivePage, type Save } from "./api";
import { appUnit, entryId, formNames, isAutomatedReviewer, reviewLabel, type CopyEntry } from "./copy-table-model";
import { DiscussionBlock, type DiscussionDraft } from "./discussion";
import { SlotLegend, SlotText, Words } from "./slots";

type Draft = {
  fields: Fields;
  texts: Record<string, string>;
  reasons: Record<string, string>;
  discussions: Record<string, DiscussionDraft>;
};

export type Drafts = Map<string, Draft>;
export type Editing = {
  by: string;
  saving: boolean;
  save: Save;
  languages: string[];
  reviewFilter?: string;
  discussionFilter?: string;
  reviewers: LivePage["reviewers"];
  drafts: Drafts;
  dirtyChanged: () => void;
};

const labels = { kind: "Kind", category: "Category", story: "Story", rule: "Rule" };
type Field = keyof typeof labels;
const fields = Object.keys(labels) as Field[];

function FieldInputs({
  entry,
  values,
  change,
}: {
  entry?: CopyEntry;
  values: Fields;
  change: (fields: Fields) => void;
}) {
  return (
    <div className="copy-fields">
      {fields.map((field) => {
        const original = entry?.[field === "story" ? "owner" : field] ?? "";
        const edited = Object.hasOwn(values, field);
        return (
          <label className="copy-field" key={field}>
            <span>{labels[field]}</span>
            <input
              list={field === "rule" ? undefined : `copy-${field}`}
              placeholder={entry ? "" : "Leave unchanged"}
              value={edited ? (values[field] ?? "") : original}
              onChange={(event) => {
                const next = { ...values };
                const value = event.target.value;
                if (value === original) delete next[field];
                else next[field] = value || null;
                change(next);
              }}
            />
            {edited && entry ? <small>Current {original || "—"}</small> : null}
          </label>
        );
      })}
    </div>
  );
}

export function BulkEditor({ rows, editing }: { rows: CopyEntry[]; editing: Editing }) {
  const { save, by, saving, drafts } = editing;
  const [values, setValues] = useState<Fields>(() => drafts.get("bulk")?.fields ?? {});
  function change(fields: Fields) {
    setValues(fields);
    if (Object.keys(fields).length) drafts.set("bulk", { ...emptyDraft(), fields });
    else drafts.delete("bulk");
  }
  const count = rows.length;
  return (
    <section className="copy-panel" aria-label={`${count} selected`}>
      <strong>{count} selected</strong>
      <fieldset disabled={saving}>
        <FieldInputs values={values} change={change} />
        <button
          type="button"
          disabled={!by || !Object.keys(values).length}
          onClick={async () => {
            if (await save(rows.map((row) => forEntry(row, { action: "set", ...values })))) change({});
          }}
        >
          Apply to {count}
        </button>
      </fieldset>
    </section>
  );
}

function initial(entry: CopyEntry, language: string, form: string) {
  return entry.review?.[language]?.[form]?.text ?? appUnit(entry, language, form)?.text ?? "";
}

function sameSource(left: CopyEntry, right: CopyEntry, source: string) {
  if (left.text !== right.text) return false;
  const a = left.languages?.[source]?.forms ?? {};
  const b = right.languages?.[source]?.forms ?? {};
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => a[key].text === b[key]?.text)
  );
}

function LanguageSection({
  entry,
  language,
  forms,
  draft,
  filtered,
  children,
}: {
  entry: CopyEntry;
  language: string;
  forms: string[];
  draft: Draft;
  filtered: boolean;
  children: ReactNode;
}) {
  const flagged = !!entry.discussion?.[language]?.open;
  const targets = forms.map((form) => JSON.stringify([language, form]));
  const values = targets.map((target) => draft.texts[target]);
  const dirty = !!draft.discussions[language] ||
    targets.some((target) => draft.texts[target] !== undefined || draft.reasons[target]);
  const [open, setOpen] = useState<boolean>(flagged || dirty || filtered);
  useEffect(() => {
    if (filtered) setOpen(true);
  }, [filtered]);
  const states = forms.map((form) => {
    const review = entry.review?.[language]?.[form];
    const label = reviewLabel(review);
    if (review && label) return isAutomatedReviewer(review.by) ? `${label} · ${review.by}` : label;
    const state = review?.state ?? (appUnit(entry, language, form) ? "unreviewed" : "missing");
    return state[0].toUpperCase() + state.slice(1);
  });
  const text = forms.map((form, i) => values[i] ?? initial(entry, language, form)).find(Boolean) ?? "";
  return (
    <details className="copy-language" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <strong>{languageName(language)}</strong> · {[...new Set(states)].join(" / ")}
        {flagged ? <span className="copy-badge">Flagged</span> : null}
        {dirty ? <span className="copy-badge">Unsaved changes</span> : null}
        {text ? <span className="copy-preview" lang={language}><SlotText text={text} limit={80} /></span> : null}
      </summary>
      {children}
    </details>
  );
}

const emptyDraft = (): Draft => ({ fields: {}, texts: {}, reasons: {}, discussions: {} });

export function Editor({
  entry,
  others,
  apps,
  editing,
  close,
}: {
  entry: CopyEntry;
  others: CopyEntry[];
  apps: Map<string, string>;
  editing: Editing;
  close: () => void;
}) {
  const { drafts, dirtyChanged, by, saving, save, languages, reviewers } = editing;
  const id = entryId(entry);
  const [draft, setDraft] = useState(() => drafts.get(id) ?? emptyDraft());
  const [also, setAlso] = useState<string[]>([]);
  const [asking, setAsking] = useState("");
  const eligible = others.filter((other) => sameSource(entry, other, languages[0]));
  const targets = [entry, ...eligible.filter((other) => also.includes(entryId(other)))];
  const reviewer = reviewers.find((person) => person.name === by);

  function remember(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    const dirty = Object.values(next).some((values) => Object.keys(values).length);
    const wasDirty = drafts.has(id);
    if (dirty) drafts.set(id, next);
    else drafts.delete(id);
    if (wasDirty !== dirty) dirtyChanged();
  }

  const proposals: Edit[] = [];
  if (Object.keys(draft.fields).length) proposals.push({ action: "set", ...draft.fields });
  for (const [target, text] of Object.entries(draft.texts)) {
    const [language, form] = JSON.parse(target);
    proposals.push({ action: "propose", language, form, text });
  }

  function send(edits: Edit[]) {
    return save(targets.flatMap((row) => edits.map((edit) => forEntry(row, edit))));
  }

  function renderForm(language: string, form: string) {
    const target = JSON.stringify([language, form]);
    const label = languageName(language) + (form ? `, ${form}` : "");
    const value = initial(entry, language, form);
    const review = entry.review?.[language]?.[form];
    const decision = review && isAutomatedReviewer(review.by) && review.state !== "proposed";
    function decisionText(row: CopyEntry) {
      const item = row.review?.[language]?.[form];
      if (item && (item.state === "proposed" || item.waiting || isAutomatedReviewer(item.by))) {
        return item.text;
      }
      return appUnit(row, language, form)?.text;
    }
    const typed = draft.texts[target];
    const reason = draft.reasons[target] ?? "";
    const unlike = targets.find((row) => !formNames(row, language).includes(form));
    const why = unlike
      ? `${apps.get(unlike.catalog!)} has different forms for ${languageName(language)}.`
      : !reviewers.length
        ? "No reviewers are configured."
        : !by
          ? "Choose a reviewer first."
          : !reviewer?.languages.includes(language)
            ? `${by} cannot review ${languageName(language)}.`
            : typed !== undefined && typed !== value
              ? "Save this text first."
              : targets.some((row) => !decisionText(row))
                ? "There is no text to review."
                : "";
    const approvalNote =
      why ||
      (targets.some((row) => {
        const item = row.review?.[language]?.[form];
        return item?.waiting && !isAutomatedReviewer(item.by);
      })
        ? "Already approved and waiting for the app."
        : "");
    return (
      <div className="copy-word" key={target}>
        <div>
          <small className="copy-note">In the app</small>
          <div className="copy-text">
            <Words text={appUnit(entry, language, form)?.text} language={language} />
          </div>
          {review ? (
            <small className="copy-note copy-text">
              {decision ? `${reviewLabel(review)} · ${review.by}` : "Current review"} ·{" "}
              <Words text={value} language={language} />
            </small>
          ) : null}
          {review?.state === "sent back" && !decision ? (
            <small className="copy-note">Approval covers the app text. Edit to propose again.</small>
          ) : null}
          {targets.slice(1).map((other) => (
            <small className="copy-note copy-text" key={entryId(other)}>
              {apps.get(other.catalog!)} · <Words text={decisionText(other)} language={language} />
            </small>
          ))}
        </div>
        <div>
          <label className="copy-field">
            <span>{label}</span>
            <textarea
              aria-label={label}
              lang={language}
              rows={2}
              value={typed ?? value}
              onChange={(event) => {
                const texts = { ...draft.texts };
                if (event.target.value === value) delete texts[target];
                else texts[target] = event.target.value;
                remember({ texts });
              }}
            />
          </label>
          <div className="copy-actions">
            <button
              type="button"
              disabled={!!approvalNote}
              title={approvalNote}
              onClick={() => send([{ action: "approve", language, form, reviewed: true }])}
            >
              Approve {label}
            </button>
            <button type="button" disabled={!!why} title={why} onClick={() => setAsking(target)}>
              Send {label} back
            </button>
          </div>
          {approvalNote ? <small className="copy-note">{approvalNote}</small> : null}
          {asking === target || reason ? (
            <div className="copy-actions">
              <label className="copy-field">
                <span>Reason</span>
                <input
                  autoFocus={asking === target}
                  value={reason}
                  onChange={(event) => {
                    const reasons = { ...draft.reasons };
                    if (event.target.value) reasons[target] = event.target.value;
                    else delete reasons[target];
                    remember({ reasons });
                  }}
                />
              </label>
              <button
                type="button"
                disabled={!!why || !reason.trim()}
                onClick={async () => {
                  if (await send([{ action: "return", reviewed: true, language, form, reason: reason.trim() }])) {
                    const reasons = { ...draft.reasons };
                    delete reasons[target];
                    remember({ reasons });
                    setAsking("");
                  }
                }}
              >
                Send back
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <section className="copy-editor" aria-label={`Edit ${entry.key} in ${apps.get(entry.catalog!)}`}>
      <fieldset disabled={saving}>
        <div className="copy-actions">
          <strong><SlotText text={entry.key} /></strong>
          {eligible.map((other) => (
            <label key={entryId(other)}>
              <input
                type="checkbox"
                checked={also.includes(entryId(other))}
                onChange={(event) =>
                  setAlso(
                    event.target.checked
                      ? [...also, entryId(other)]
                      : also.filter((key) => key !== entryId(other)),
                  )
                }
              />
              Also change {apps.get(other.catalog!)}
            </label>
          ))}
          <button type="button" onClick={close}>
            Close
          </button>
        </div>
        <FieldInputs entry={entry} values={draft.fields} change={(fields) => remember({ fields })} />
        <small className="copy-note">Clear a field to remove its override.</small>
        <SlotLegend text={entry.text} />
        {languages.map((language, index) => {
          const forms = formNames(entry, language);
          // The source language and the text itself share one discussion.
          const subject = index ? language : "";
          const content = (
            <>
              {forms.map((form) => renderForm(language, form))}
              <DiscussionBlock
                entry={entry}
                language={subject}
                by={by}
                save={save}
                draft={draft.discussions[subject]}
                change={(value) => {
                  const discussions = { ...draft.discussions };
                  if (value && (value.note || value.topic !== "meaning")) discussions[subject] = value;
                  else delete discussions[subject];
                  remember({ discussions });
                }}
              />
            </>
          );
          if (index === 0) return <div key={language}>{content}</div>;
          return (
            <LanguageSection
              key={language}
              entry={entry}
              language={language}
              forms={forms}
              draft={draft}
              filtered={
                editing.reviewFilter?.startsWith(`${language}:`) ||
                editing.discussionFilter === `language:${language}`
              }
            >
              {content}
            </LanguageSection>
          );
        })}
        <div className="copy-actions">
          <button
            type="button"
            disabled={!by || !proposals.length}
            onClick={async () => {
              if (await send(proposals)) remember({ fields: {}, texts: {} });
            }}
          >
            Save
          </button>
          {saving ? <span>Saving…</span> : null}
        </div>
      </fieldset>
    </section>
  );
}
