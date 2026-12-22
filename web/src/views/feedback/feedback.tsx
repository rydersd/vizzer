import { Fragment, useEffect, useState } from "react";

export interface FeedbackDraft {
  item: string;
  fields: Array<{ label: string; value: string }>;
}

export interface FeedbackProps {
  watcherStatus: string;
  problem: string;
  untriaged: Array<{ id: string; captured: string }>;
  rulings: Record<"Awaiting ruling" | "Parked" | "Accepted" | "Declined", Array<{ item: string; proposal?: string }>>;
  drafts: FeedbackDraft[];
  messages: {
    noManualSources: string;
    unavailable: string;
    savedPrefix: string;
    savedSuffix: string;
    notSavedPrefix: string;
    notSaved: string;
  };
}

interface FeedbackSources {
  sources: string[];
  csrfToken: string;
}

export async function loadFeedbackSources(fetcher: typeof fetch = fetch): Promise<FeedbackSources> {
  const response = await fetcher("/api/feedback");
  if (!response.ok) throw new Error();
  return response.json() as Promise<FeedbackSources>;
}

export async function saveFeedback(
  source: string,
  text: string,
  summary: string,
  csrfToken: string,
  fallbackMessage: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const body: { source: string; text: string; summary?: string } = { source, text };
  if (summary.trim()) body.summary = summary;
  const response = await fetcher("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": csrfToken },
    body: JSON.stringify(body),
  });
  const data = await response.json() as { id?: string; error?: string };
  if (!response.ok) throw new Error(data.error || fallbackMessage);
  return data.id ?? "";
}

/** The served form keeps the legacy request contract exactly, including its CSRF header. */
export function FeedbackView({ watcherStatus, problem, untriaged, rulings, drafts, messages }: FeedbackProps) {
  const [sources, setSources] = useState<string[]>([]);
  const [csrfToken, setCsrfToken] = useState("");
  const [source, setSource] = useState("");
  const [text, setText] = useState("");
  const [summary, setSummary] = useState("");
  const [status, setStatus] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    void loadFeedbackSources().then((data) => {
      setCsrfToken(data.csrfToken);
      setSources(data.sources);
      setSource(data.sources[0] ?? "");
      if (data.sources.length === 0) setStatus(messages.noManualSources);
    }).catch(() => {
      setUnavailable(true);
      setStatus(messages.unavailable);
    });
  }, [messages]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const id = await saveFeedback(source, text, summary, csrfToken, messages.notSaved);
      setText("");
      setSummary("");
      setStatus(`${messages.savedPrefix}${id}${messages.savedSuffix}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : messages.notSaved;
      setStatus(`${messages.notSavedPrefix}${message}`);
    }
  }

  return (
    <>
      <h1>Feedback proposals</h1>
      <p>{watcherStatus}</p>
      {problem ? <p className="problem">{problem}</p> : null}
      <h2>Add feedback</h2>
      <form id="feedback-paste" onSubmit={submit}>
        <label>Source <select name="source" value={source} onChange={(event) => setSource(event.target.value)}>
          {sources.map((id) => <option key={id} value={id}>{id}</option>)}
        </select></label>
        <p><textarea name="text" rows={5} cols={70} required value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Paste the feedback exactly as it was given" /></p>
        <p><label>Your summary (optional) <input name="summary" size={50} value={summary}
          onChange={(event) => setSummary(event.target.value)} /></label></p>
        <p><button type="submit" disabled={unavailable}>Save feedback</button> <span id="feedback-paste-status" role="status">{status}</span></p>
      </form>
      <h2>{untriaged.length} untriaged</h2><ul>
        {untriaged.map((entry) => <li key={entry.id}><code>{entry.id}</code> — {entry.captured}</li>)}
      </ul>
      {(Object.entries(rulings) as Array<[keyof FeedbackProps["rulings"], FeedbackProps["rulings"][keyof FeedbackProps["rulings"]]]>).map(([heading, items]) => (
        <Fragment key={heading}>
          <h2 id={`feedback-${heading}`}>{heading}</h2><ul>
            {items.map((ruling) => <li key={ruling.item}><code>{ruling.item}</code>
              {heading === "Accepted" && ruling.proposal ? ` — ${ruling.proposal}` : null}
            </li>)}
          </ul>
        </Fragment>
      ))}
      <h2>Drafted items</h2>
      {drafts.map((draft) => <section key={draft.item}>
        <h3><span className="badge">Proposed</span> {draft.item}</h3><dl>
          {draft.fields.map((field) => <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}
        </dl>
      </section>)}
    </>
  );
}
