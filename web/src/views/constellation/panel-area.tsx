import { useState, type FormEvent } from "react";

import { Markdown } from "./panel-markdown";
import type { AreaPanelModel, PlainRecord } from "./panel-model";
import { usePanelActions } from "./panel";

export function AreaIdentity({ model }: { model: AreaPanelModel }) {
  return (
    <>
      <h2>{model.identity.title}</h2>
      {model.identity.summary ? <p className="dossiersummary">{model.identity.summary}</p> : null}
    </>
  );
}

function Message({ message }: { message: PlainRecord }) {
  return (
    <article>
      <b>{message.author}</b>
      <time>{message.createdAtText}</time>
      <div className="areamessagebody">{message.text}</div>
    </article>
  );
}

export function AreaBody({ model }: { model: AreaPanelModel }) {
  const actions = usePanelActions();
  const [view, setView] = useState<"overview" | "chat">("overview");
  if (model.loading) return <p>Loading purpose, plans and discussion…</p>;
  if (model.error) return <>{model.error}</>;
  const messages = model.messages || [];
  const status = model.status || (!messages.length
    ? "Ready for your first question"
    : model.pending
      ? `${model.pending} question${model.pending === 1 ? "" : "s"} saved · awaiting desktop response`
      : "All saved questions answered");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void actions.submitAreaMessage(model.id);
  };
  return (
    <>
      <div className="seg areatabs" role="group" aria-label="Capability view">
        <button type="button" data-area-view="overview" aria-pressed={view === "overview"} className={view === "overview" ? "on" : undefined} onClick={() => setView("overview")}>Overview &amp; plans</button>
        <button type="button" data-area-view="chat" aria-pressed={view === "chat"} className={view === "chat" ? "on" : undefined} onClick={() => setView("chat")}>Chat</button>
      </div>
      <div data-area-overview="" hidden={view !== "overview"}>
        <Markdown {...model.purpose!} />
        <details className="structuregroup" open><summary><span><b>Plans</b></span></summary><Markdown {...model.plans!} /></details>
      </div>
      <section className="areachat" hidden={view !== "chat"}>
        <h3>Discussion</h3>
        <p>{model.storageNote || "Saved in this project’s product spec."}</p>
        <p>Codex checks on a 15-minute desktop timer when available. Replies appear here automatically.</p>
        <div className="areamessages" aria-label="Planning messages">
          {messages.length ? messages.map((message) => <Message key={message.id} message={message} />) : <p>No messages yet. Start the discussion below.</p>}
        </div>
        <p className="areastatus" role="status">{model.busy ? "Saving…" : status}</p>
        <form onSubmit={submit}>
          <label htmlFor="areaquestion">Ask about this capability</label>
          <textarea id="areaquestion" rows={4} maxLength={16000} placeholder="Ask a question, explore alternatives, or propose a plan…" value={model.draft || ""} onChange={(event) => actions.updateAreaDraft(model.id, event.currentTarget.value)} />
          <button type="submit" disabled={model.busy}>Send to planning</button>
        </form>
      </section>
    </>
  );
}
