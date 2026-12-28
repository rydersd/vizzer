import { useState } from "react";

import { languageName, type Save } from "./api";
import { topics, type CopyEntry, type Topic } from "./copy-table-model";

export type DiscussionDraft = { topic: Topic; note: string };

export function DiscussionBlock({
  entry,
  language,
  draft,
  change,
  by,
  save,
}: {
  entry: CopyEntry;
  language: string;
  draft?: DiscussionDraft;
  change: (draft?: DiscussionDraft) => void;
  by: string;
  save: Save;
}) {
  const subject = language ? languageName(language) : "text";
  const thread = entry.discussion?.[language];
  const [flagging, setFlagging] = useState(!thread?.open && !!draft);
  const { topic, note }: DiscussionDraft = draft ?? { topic: "meaning", note: "" };

  function reset() {
    setFlagging(false);
    change();
  }

  async function submit(action: "flag" | "answer" | "close") {
    const target = { catalog: entry.catalog, key: entry.key, language, note: note.trim() };
    if (action === "flag") {
      if (await save([{ ...target, action, topic }])) reset();
    } else if (thread?.id && await save([{ ...target, action, flag: thread.id }])) {
      reset();
    }
  }

  return (
    <section className="copy-discussion" aria-label={`Discussion for ${subject}`}>
      {thread ? (
        <>
          <strong>{topics[thread.topic]} · {thread.open ? "Open" : "Closed"}</strong>
          <ol>
            {thread.notes.map(({ by, at, action, note }, index) => (
              <li key={index}>
                <small className="copy-note">
                  {by} · {action === "flag" ? "Flagged" : action === "answer" ? "Answered" : "Closed"} ·{" "}
                  <time dateTime={at}>{new Date(at).toLocaleString()}</time>
                </small>
                {note ? <div className="copy-text">{note}</div> : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {!thread?.open && !flagging ? (
        <button type="button" aria-label={`Flag ${subject} for discussion`} onClick={() => setFlagging(true)}>
          Flag for discussion
        </button>
      ) : (
        <>
          {!thread?.open ? (
            <label className="copy-field">
              <span>Topic</span>
              <select
                aria-label={`Topic for ${subject}`}
                value={topic}
                onChange={(event) => change({ topic: event.target.value as Topic, note })}
              >
                {Object.entries(topics).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="copy-field">
            <span>{thread?.open ? "Answer or closing note (optional when closing)" : "Note"} for {subject}</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(event) => change({ topic, note: event.target.value })}
            />
          </label>
          <div className="copy-actions">
            {thread?.open ? (
              <>
                <button type="button" aria-label={`Answer ${subject}`} disabled={!by || !note.trim()}
                  onClick={() => submit("answer")}>
                  Answer
                </button>
                <button type="button" aria-label={`Close discussion for ${subject}`} disabled={!by}
                  onClick={() => submit("close")}>
                  Close discussion
                </button>
              </>
            ) : (
              <>
                <button type="button" aria-label={`Flag ${subject}`} disabled={!by || !note.trim()}
                  onClick={() => submit("flag")}>
                  Flag
                </button>
                <button type="button" aria-label={`Cancel flag for ${subject}`} onClick={reset}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
