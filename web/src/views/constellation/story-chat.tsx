import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Markdown } from "./panel-markdown";
import { changeFit, changeKey, changedWords, unwrapped, type OpenStoryChange, type StoryChange } from "./story-changes";

type Agent = "claude" | "codex";
interface AgentOption { id: Agent; label: string; model: string; available: boolean; project: boolean }
interface Message {
  id: string; author: Agent | "owner"; text: string; quote: string | null; project: boolean;
  state: "running" | "done" | "failed" | "stopped"; error: string | null; elapsed?: number;
  replyTo: string | null; changes: StoryChange[]; droppedChanges?: number;
}
interface ChatState { storyId: string; agent: Agent; agents: AgentOption[]; messages: Message[]; running: boolean; today: number; csrfToken: string }
const prefix = "/api/story-chat/";
const label = (agent: Agent | "owner") => agent === "owner" ? "You" : agent === "claude" ? "Claude" : "Codex";
const errorText = (error: unknown) => error instanceof TypeError ? "The Vizzer server could not be reached." : error instanceof Error ? error.message : String(error);
const read = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The field still works in this session. */ } };
const sameMessages = (a: Message[], b: Message[]) => JSON.stringify(a.map(({ elapsed, ...message }) => message)) === JSON.stringify(b.map(({ elapsed, ...message }) => message));

async function request(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `The conversation could not be reached (${response.status}).`), { status: response.status });
  return data;
}

export function useStoryChat(storyId: string, enabled: boolean) {
  const [state, setState] = useState<ChatState | null>(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const current = useRef<ChatState | null>(null), active = useRef(false), version = useRef(0);
  const operation = useRef<Promise<boolean> | null>(null), getting = useRef<AbortController | null>(null);
  const [visible, setVisible] = useState(!document.hidden);
  const refreshRef = useRef<() => void>(() => {});
  const publish = (next: ChatState | null) => {
    const previous = current.current;
    current.current = next;
    if (next && previous && sameMessages(previous.messages, next.messages)
      && next.agent === previous.agent && next.today === previous.today && next.running === previous.running
      && next.csrfToken === previous.csrfToken && JSON.stringify(next.agents) === JSON.stringify(previous.agents)) return;
    setState(next);
  };
  useEffect(() => {
    if (!enabled) return;
    active.current = true;
    const refresh = async () => {
      if (!active.current || document.hidden || operation.current || getting.current) return;
      const load = version.current;
      const controller = new AbortController();
      getting.current = controller;
      try {
        const next = await request(prefix + encodeURIComponent(storyId), { signal: controller.signal });
        if (active.current && load === version.current) {
          publish(next.storyId === storyId && Array.isArray(next.messages) && Array.isArray(next.agents) ? next : null);
          setError("");
        }
      } catch (failure) {
        if (active.current && load === version.current) {
          if ((failure as { status?: number }).status === 404) publish(null);
          else if (current.current) setError(errorText(failure));
        }
      } finally { if (getting.current === controller) getting.current = null; }
    };
    refreshRef.current = refresh;
    const focus = () => void refresh();
    const visibility = () => { setVisible(!document.hidden); focus(); };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visibility);
    void refresh();
    return () => {
      active.current = false; version.current++;
      getting.current?.abort(); getting.current = null;
      window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled, storyId]);
  useEffect(() => {
    if (!enabled || !visible || !state?.running) return;
    const timer = window.setInterval(() => refreshRef.current(), 1000);
    return () => window.clearInterval(timer);
  }, [enabled, visible, state?.running]);
  const post = (action: string, body: object, optimistic?: ChatState): Promise<boolean> => {
    const before = current.current;
    if (!before || operation.current) return Promise.resolve(false);
    version.current++;
    setPending(action); setError("");
    if (optimistic) publish(optimistic);
    const result = request(prefix + action, { method: "POST", headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": before.csrfToken }, body: JSON.stringify(body) })
      .then(data => {
        publish(action === "agent" ? { ...before, ...data } : data);
        return true;
      }).catch(failure => {
        publish(before); setError(errorText(failure));
        return false;
      }).finally(() => { operation.current = null; setPending(""); });
    operation.current = result;
    return result;
  };
  const stop = async () => {
    if (operation.current) { setPending("stop"); await operation.current; }
    if (current.current?.running) await post("stop", { storyId });
  };
  const elapsed = () => current.current?.messages.find(message => message.state === "running")?.elapsed || 0;
  return { state, pending, error, post, stop, elapsed };
}
export type StoryChat = ReturnType<typeof useStoryChat>;

interface ChatDraft { text: string; quote: string | null }
interface PendingDraft { id: string; draft: ChatDraft }
export const chatDraftKey = (key: string) => `${key}:discussion`;
const emptyDraft: ChatDraft = { text: "", quote: null };
const mergeDraft = (sent: ChatDraft, unsent: ChatDraft) => ({
  text: unsent.text ? `${sent.text}\n\n${unsent.text}` : sent.text, quote: unsent.quote || sent.quote,
});
export function useChangeDecisions(key: string) {
  const storage = `${key}:changes`;
  const [decisions, setDecisions] = useState<Record<string, "accepted" | "declined">>(() => read(storage, {}));
  const decide = (changes: OpenStoryChange[], decision: "accepted" | "declined") => {
    const next = { ...decisions };
    for (const change of changes) next[changeKey(change)] = decision;
    write(storage, next); setDecisions(next);
  };
  return { decisions, decide };
}
export function latestOpenChanges(state: ChatState | null, decisions: Record<string, string>, text: string) {
  const answer = state?.messages.slice().reverse().find(message => message.author !== "owner");
  return (answer?.changes || []).map(change => ({ ...change, messageId: answer!.id }))
    .filter(change => !decisions[changeKey(change)] && changeFit(text, change) === "ok");
}

const Elapsed = memo(function Elapsed({ agent, elapsed, stopping }: { agent: Agent; elapsed: number; stopping: boolean }) {
  const [seconds, setSeconds] = useState(elapsed);
  useEffect(() => {
    const start = Date.now(); setSeconds(elapsed);
    const timer = setInterval(() => setSeconds(elapsed + Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [elapsed]);
  return <span>{stopping ? "Stopping…" : `${label(agent)} is writing, ${seconds} s`}</span>;
});

function ChangeCard({ change, fit, decision, disabled, accept, decline, reveal }: {
  change: OpenStoryChange; fit: string; decision?: string; disabled: boolean;
  accept: () => void; decline: () => void; reveal: () => void;
}) {
  const diff = changedWords(unwrapped(change.old), unwrapped(change.new));
  return <article className="storychatcard">
    <button type="button" className="storychatdiff" onClick={reveal} aria-label={`Show change ${change.id} in story`}>
      {diff.before}{diff.removed && <del>{diff.removed}</del>}{diff.added && <ins>{diff.added}</ins>}{diff.after}
    </button>
    <p>{change.why}</p>
    {decision ? <small>{decision === "accepted" ? "Accepted" : "Declined"}</small> : <>
      {fit === "gone" && <p>No longer fits</p>}{fit === "refused" && <p>Not possible here: this part of the story is protected</p>}
      <div className="storychatrow">{fit === "ok" && <button type="button" className="storychatprimary" disabled={disabled} onClick={accept}>Accept</button>}
        <button type="button" onClick={decline}>Decline</button></div>
    </>}
  </article>;
}

interface Props {
  chat: StoryChat; storyId: string; storageKey: string; quote: { text: string; revision: number } | null;
  storyText: string; getStoryText: () => string; renderMarkdown: (text: string) => string;
  canAccept: boolean; decisions: Record<string, string>; decide: (changes: OpenStoryChange[], decision: "accepted" | "declined") => void;
  acceptChanges: (changes: OpenStoryChange[]) => OpenStoryChange[]; reveal: (key: string) => void;
  focusToken: number;
}

export function StoryChatPanel({ chat, storyId, storageKey, quote, storyText, getStoryText, renderMarkdown, canAccept, decisions, decide, acceptChanges, reveal, focusToken }: Props) {
  const { state, pending, error, post, stop } = chat;
  const key = chatDraftKey(storageKey);
  const pendingKey = `${key}:sending`;
  const [draft, setDraft] = useState(() => {
    const saved = read<ChatDraft>(key, emptyDraft);
    const unconfirmed = read<PendingDraft | null>(pendingKey, null);
    return unconfirmed && !state?.messages.some(message => message.id === unconfirmed.id) ? mergeDraft(unconfirmed.draft, saved) : saved;
  });
  const [project, setProject] = useState(false), [menu, setMenu] = useState(false), [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  const area = useRef<HTMLTextAreaElement>(null), messages = useRef<HTMLDivElement>(null);
  const draftRef = useRef(draft), seenQuote = useRef(0), sending = useRef(false), mounted = useRef(true);
  const update = (next: ChatDraft) => { draftRef.current = next; write(key, next); setDraft(next); };
  useEffect(() => {
    mounted.current = true;
    write(key, draftRef.current); write(pendingKey, null);
    return () => { mounted.current = false; };
  }, [key]);
  useEffect(() => { if (quote && quote.revision !== seenQuote.current) { seenQuote.current = quote.revision; update({ ...draftRef.current, quote: quote.text }); } }, [quote]);
  useEffect(() => { if (focusToken) area.current?.focus({ preventScroll: true }); }, [focusToken]);
  useEffect(() => setProject(false), [state?.agent]);
  useLayoutEffect(() => { if (area.current) { area.current.style.height = "auto"; area.current.style.height = `${area.current.scrollHeight}px`; } }, [draft.text]);
  const last = state?.messages.at(-1);
  const wasRunning = useRef(false);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (state?.running && !wasRunning.current) setAnnouncement(`${label(state.agent)} is writing.`);
    else if (!state?.running && wasRunning.current) setAnnouncement(last?.error || "The answer is ready.");
    wasRunning.current = Boolean(state?.running);
  }, [state?.running, last?.error, state?.agent]);
  useLayoutEffect(() => {
    const box = messages.current, newest = box?.lastElementChild;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
    // A long answer is read from its first line.
    if (newest) box.scrollTop = Math.min(box.scrollTop, box.scrollTop + newest.getBoundingClientRect().top - box.getBoundingClientRect().top);
  }, [last?.id, last?.state]);
  const agent = state?.agents.find(option => option.id === state.agent);
  const canSend = Boolean(state && agent?.available && !state.running && !pending && draft.text.trim());
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!state || !canSend || sending.current) return;
    const sent = draftRef.current, messageId = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const story = getStoryText();
    const message: Message = { id: messageId, author: "owner", text: sent.text, quote: sent.quote, project: project && state.agent === "claude", state: "running", error: null, elapsed: 0, replyTo: null, changes: [] };
    sending.current = true;
    write(pendingKey, { id: messageId, draft: sent });
    update(emptyDraft); setProject(false); setNotice("");
    const ok = await post("send", { storyId, messageId, text: sent.text, quote: sent.quote, storyText: story, agent: state.agent, project: message.project }, { ...state, running: true, messages: [...state.messages, message] });
    const unconfirmed = read<PendingDraft | null>(pendingKey, null);
    if (!ok && (mounted.current || unconfirmed?.id === messageId)) {
      const saved = mounted.current ? draftRef.current : read<ChatDraft>(key, emptyDraft);
      update(mergeDraft(sent, saved));
    }
    if (unconfirmed?.id === messageId) write(pendingKey, null);
    sending.current = false;
  };
  const retry = (message: Message) => {
    if (!state || state.running || pending) return;
    setProject(false); setNotice("");
    void post("retry", { storyId, messageId: message.id, storyText: getStoryText() }, { ...state, agent: message.project ? "claude" : state.agent, running: true,
      messages: [...state.messages.filter(row => row.id !== message.id), { ...message, state: "running", error: null, elapsed: 0 }] });
  };
  const accept = (changes: OpenStoryChange[]) => {
    try {
      const accepted = acceptChanges(changes);
      decide(accepted, "accepted");
      setNotice(`${accepted.length} ${accepted.length === 1 ? "change" : "changes"} accepted${accepted.length < changes.length ? `, ${changes.length - accepted.length} skipped` : ""}.`);
    } catch (failure) { setNotice(errorText(failure)); }
  };
  const rows = useMemo(() => state?.messages.map(message => ({
    message, html: message.author === "owner" ? "" : renderMarkdown(message.text),
    changes: message.changes.map(change => ({ change: { ...change, messageId: message.id }, fit: changeFit(storyText, change) })),
  })) || [], [state?.messages, storyText, renderMarkdown]);
  if (!state) return <aside className="storychat" aria-label="Discussion"><p>Loading conversation…</p></aside>;
  return <aside className="storychat" aria-label="Discussion">
    <div className="storychatheader"><label>Who answers <select aria-label="Who answers" value={state.agent} disabled={Boolean(pending) || state.running} onChange={event => {
      const agent = event.target.value as Agent; setProject(false); void post("agent", { agent }, { ...state, agent });
    }}>{state.agents.map(option => <option key={option.id} value={option.id} disabled={!option.available}>{option.label} — {option.model}{option.available ? "" : " (not installed)"}</option>)}</select></label>
      <button type="button" aria-label="Conversation menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button></div>
    {menu && !confirm && <div className="storychatrow"><button type="button" disabled={Boolean(pending)} onClick={() => { setConfirm(true); setMenu(false); }}>Delete conversation</button></div>}
    {confirm && <div className="storychatconfirm">Delete this conversation? <button type="button" disabled={Boolean(pending)} onClick={() => {
      setConfirm(false); void post("delete", { storyId }, { ...state, messages: [], running: false });
    }}>Delete</button><button type="button" onClick={() => setConfirm(false)}>Keep</button></div>}
    <div ref={messages} className="storychatmessages">
      {!rows.length && <p className="storysectionmissing">No messages yet.</p>}
      {rows.map(({ message, html, changes }) => {
        const open = changes.filter(({ change }) => !decisions[changeKey(change)]);
        return <article className={`storychatmessage ${message.author === "owner" ? "storychatowner" : ""}`} key={message.id}>
          <b>{label(message.author)}</b>{message.quote && <blockquote>{message.quote}</blockquote>}
          {message.author === "owner" ? <p className="storychatplain">{message.text}</p> : <Markdown className="storymd" html={html} />}
          {message.error && <p className="storyreadererror">{message.error}</p>}
          {(message.state === "failed" || message.state === "stopped") && <button type="button" disabled={state.running || Boolean(pending)} onClick={() => retry(message)}>Send again</button>}
          {open.length > 1 && <button type="button" className="storychatprimary" disabled={!canAccept || !open.some(({ fit }) => fit === "ok")} onClick={() => accept(open.map(({ change }) => change))}>Accept all</button>}
          {changes.map(({ change, fit }) => <ChangeCard key={change.id} change={change} fit={fit} decision={decisions[changeKey(change)]} disabled={!canAccept}
            accept={() => accept([change])} decline={() => decide([change], "declined")} reveal={() => reveal(changeKey(change))} />)}
          {Boolean(message.droppedChanges) && <p>{message.droppedChanges} proposed {message.droppedChanges === 1 ? "change could" : "changes could"} not be shown.</p>}
        </article>;
      })}
    </div>
    {state.running && <div className="storychatrow storychatrunning"><Elapsed agent={state.agent} elapsed={chat.elapsed()} stopping={pending === "stop"} />
      <button type="button" disabled={pending === "stop"} onClick={() => void stop()}>Stop</button></div>}
    <span className="storychatsr" role="status" aria-live="polite">{announcement}</span>
    <form className="storychatcompose" onSubmit={send}>
      {draft.quote && <div className="storychatrow"><blockquote>{draft.quote}</blockquote><button type="button" aria-label="Remove quote" onClick={() => update({ ...draft, quote: null })}>Remove</button></div>}
      <textarea ref={area} aria-label="Your message" placeholder="Ask, or say what should change" rows={2} maxLength={8000} value={draft.text} onChange={event => update({ ...draft, text: event.target.value })}
        onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); } }} />
      <div className="storychatrow"><label className="storychatproject"><input type="checkbox" role="switch" checked={project && state.agent === "claude"} disabled={!agent?.project || Boolean(pending)} onChange={event => setProject(event.target.checked)} /> Look into the project</label>
        <button type="submit" className="storychatprimary" disabled={!canSend}>Send</button></div>
      {state.agent === "codex" && <small>Only Claude can look into the project.</small>}
      <small>{state.today} {state.today === 1 ? "message" : "messages"} sent today on this computer.</small>
      {error && <p role="alert" className="storyreadererror">{error}</p>}{notice && <p role="status">{notice}</p>}
    </form>
  </aside>;
}
