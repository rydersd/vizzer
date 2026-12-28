import { useState } from "react";

import { languageName, type Save } from "./api";
import { topics, type CopyEntry, type Topic } from "./copy-table-model";

export function DiscussionBlock({
  entry,
  language,
  by,
  save,
}: {
  entry: CopyEntry;
  language: string;
  by: string;
  save: Save;
}) {
  const subject = language ? languageName(language) : "text";
  const thread = entry.discussion?.[language];
  const [flagging, setFlagging] = useState(false);
  const [topic, setTopic] = useState<Topic>("meaning");
  const [note, setNote] = useState("");

  function reset() {
    setFlagging(false);
    setNote("");
    setTopic("meaning");
  }

  async function submit(action: "flag" | "answer" | "close") {
    const target = { catalog: entry.catalog, key: entry.key, language, note: note.trim() };
    const saved = await save([action === "flag" ? { ...target, action, topic } : { ...target, action }]);
    if (saved) reset();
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
                onChange={(event) => setTopic(event.target.value as Topic)}
              >
                {Object.entries(topics).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="copy-field">
            <span>{thread?.open ? "Answer or closing note (optional when closing)" : "Note"}</span>
            <textarea
              aria-label={thread?.open ? `Answer for ${subject}` : `Note for ${subject}`}
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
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
