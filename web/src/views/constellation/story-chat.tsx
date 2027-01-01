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

interface ChatDraft { text: string; quote: string | null }
interface PendingDraft { id: string; draft: ChatDraft; project: boolean; restored?: ChatDraft; remaining?: ChatDraft }
type Attempt = { record: PendingDraft; phase: "sending" | "checking" | "retryable"; checks: number };
export const chatDraftKey = (key: string) => `${key}:discussion`;
const emptyDraft: ChatDraft = { text: "", quote: null };
const sameDraft = (a: ChatDraft, b: ChatDraft) => a.text === b.text && a.quote === b.quote;
const mergeDraft = (sent: ChatDraft, unsent: ChatDraft) => ({
  text: unsent.text ? `${sent.text}\n\n${unsent.text}` : sent.text, quote: unsent.quote || sent.quote,
});
const validState = (next: ChatState, storyId: string) => next.storyId === storyId && Array.isArray(next.messages) && Array.isArray(next.agents);

export function useStoryChat(storyId: string, storageKey: string, enabled: boolean) {
  const key = chatDraftKey(storageKey), pendingKey = `${key}:sending`;
  const [draft, setDraft] = useState(() => read(key, emptyDraft));
  const draftRef = useRef(draft);
  const updateDraft = (next: ChatDraft) => {
    draftRef.current = next; write(key, next); setDraft(next);
  };
  const [attempt, setAttempt] = useState<Attempt | null>(() => {
    const record = read<PendingDraft | null>(pendingKey, null);
    return record ? { record: { ...record, project: record.project ?? false }, phase: "checking", checks: 0 } : null;
  });
  const flight = useRef(attempt), sendSerial = useRef(0), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const transition = (next: Attempt | null) => {
    flight.current = next; setAttempt(next); write(pendingKey, next?.record ?? null);
  };
  const restore = (record: PendingDraft) => {
    if (record.restored) return record;
    const remaining = read(key, draftRef.current);
    const restored = mergeDraft(record.draft, remaining);
    updateDraft(restored);
    return { ...record, restored, remaining };
  };
  const [state, setState] = useState<ChatState | null>(null);
  const [operation, setOperation] = useState("");
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<ChatState | null>(null), confirmed = useRef<ChatState | null>(null);
  const active = useRef(false), version = useRef(0), posting = useRef("");
  const stopIntent = useRef<string | null>(null), stopInFlight = useRef(false);
  const getting = useRef<AbortController | null>(null);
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
  const command = (action: string, body: object, token: string) => request(prefix + action, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": token }, body: JSON.stringify(body),
  });
  const reconcile = (next: ChatState): void => {
    confirmed.current = next;
    const pending = flight.current;
    if (pending && next.messages.some(message => message.id === pending.record.id)) {
      const { restored, remaining, draft: sent } = pending.record, now = read(key, draftRef.current);
      if (restored && sameDraft(now, restored)) updateDraft(remaining || emptyDraft);
      // The message did arrive, so only the words added behind it are still unsent.
      else if (restored && now.text.startsWith(sent.text) && /^(\s|$)/.test(now.text.slice(sent.text.length)))
        updateDraft({ text: now.text.slice(sent.text.length).trimStart(), quote: now.quote === sent.quote ? null : now.quote });
      transition(null);
    }
    publish(next);
    const target = next.messages.find(message => message.id === stopIntent.current);
    if (target && target.state !== "running") stopIntent.current = null;
    else if (target && next.running && !stopInFlight.current) void issueStop(next);
  };
  const checkAgain = () => {
    const pending = flight.current;
    if (pending?.phase !== "checking") return;
    const checks = pending.checks + 1;
    if (checks < 5) transition({ ...pending, checks });
    else {
      transition({ record: restore(pending.record), phase: "retryable", checks });
      publish(confirmed.current);
      setError("The message arrival could not be confirmed. You can send it again.");
    }
  };
  const beginChecking = () => {
    const pending = flight.current;
    if (pending?.phase === "sending") {
      version.current++;
      getting.current?.abort(); getting.current = null;
      transition({ ...pending, phase: "checking", checks: 0 });
    }
  };
  const issueStop = async (before: ChatState): Promise<void> => {
    if (stopInFlight.current) return;
    stopInFlight.current = true; setStopping(true); setError(""); version.current++;
    getting.current?.abort(); getting.current = null;
    let repeat = false;
    try {
      const next = await command("stop", { storyId }, before.csrfToken);
      if (!mounted.current) return;
      if (!validState(next, storyId)) throw new Error("The stop could not be confirmed.");
      // Stop can reach the server before Send. If Send has already returned
      // in the meantime, its running message needs another Stop.
      if (stopIntent.current && !next.messages.some((message: Message) => message.id === stopIntent.current)) {
        const observed = current.current;
        repeat = Boolean(observed?.messages.some(message => message.id === stopIntent.current && message.state === "running") && !flight.current);
        if (!repeat) { reconcile(next); beginChecking(); }
      } else reconcile(next);
    } catch (failure) {
      if (!mounted.current) return;
      setError(errorText(failure));
      if (!flight.current) stopIntent.current = null;
      beginChecking();
    }
    finally {
      stopInFlight.current = false; setStopping(false);
      if (mounted.current) {
        if (repeat && current.current) void issueStop(current.current);
        else if (flight.current || current.current?.running) refreshRef.current();
      }
    }
  };
  useEffect(() => {
    if (!enabled) return;
    active.current = true;
    const refresh = async () => {
      if (!active.current || document.hidden || posting.current || stopInFlight.current || getting.current) return;
      const load = version.current;
      const controller = new AbortController();
      getting.current = controller;
      const timeout = flight.current?.phase === "checking" ? window.setTimeout(() => controller.abort(), 2000) : undefined;
      try {
        const next = await request(prefix + encodeURIComponent(storyId), { signal: controller.signal });
        if (active.current && load === version.current) {
          if (!validState(next, storyId)) throw new Error("The conversation could not be loaded.");
          // While the send request is open, an idle GET may simply have
          // reached the server first. Only an observed ID settles the send.
          const pending = flight.current;
          if (pending?.phase === "sending" && !next.messages.some((message: Message) => message.id === pending.record.id)) return;
          if (pending?.phase !== "retryable") setError("");
          reconcile(next); checkAgain();
          if (pending?.phase === "retryable" && !flight.current) setError("");
        }
      } catch (failure) {
        if (active.current && load === version.current) {
          if ((failure as { status?: number }).status === 404) { confirmed.current = null; publish(null); }
          else if (current.current && flight.current?.phase !== "checking") setError(errorText(failure));
          checkAgain();
        }
      } finally { window.clearTimeout(timeout); if (getting.current === controller) getting.current = null; }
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
    if (!enabled || !visible) return;
    if (attempt?.phase === "checking") {
      const timer = window.setInterval(() => refreshRef.current(), 2000);
      return () => window.clearInterval(timer);
    }
    // A message may still arrive late, so its words are not offered for a second sending longer than needed.
    if (!state?.running && attempt?.phase !== "retryable") return;
    const timer = window.setInterval(() => refreshRef.current(), state?.running ? 1000 : 5000);
    return () => window.clearInterval(timer);
  }, [enabled, visible, attempt?.phase, state?.running]);
  const post = async (action: string, body: object, optimistic?: ChatState): Promise<boolean> => {
    const before = current.current;
    if (!before || posting.current || flight.current?.phase === "sending" || flight.current?.phase === "checking") return false;
    const load = ++version.current;
    getting.current?.abort(); getting.current = null;
    posting.current = action; setOperation(action); setError("");
    if (optimistic) publish(optimistic);
    try {
      const data = await command(action, body, before.csrfToken);
      if (!mounted.current) return true;
      if (load === version.current) reconcile(action === "agent" ? { ...before, ...data } : data);
      else if (action === "retry" && stopIntent.current && data.running && !stopInFlight.current) void issueStop(data);
      return true;
    } catch (failure) {
      if (mounted.current && load === version.current) { publish(before); setError(errorText(failure)); }
      return false;
    } finally { posting.current = ""; setOperation(""); }
  };
  const send = async (project: boolean, storyText: string) => {
    const before = current.current, previous = flight.current;
    if (!before || before.running || posting.current || stopInFlight.current || (previous && previous.phase !== "retryable")) return;
    const sent = draftRef.current;
    if (!sent.text.trim()) return;
    const record: PendingDraft = previous && sameDraft(previous.record.draft, sent)
      ? { id: previous.record.id, draft: sent, project: previous.record.project }
      : { id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`, draft: sent, project };
    const serial = ++sendSerial.current;
    stopIntent.current = null;
    version.current++; getting.current?.abort(); getting.current = null; setError("");
    transition({ record, phase: "sending", checks: 0 });
    updateDraft(emptyDraft);
    const message: Message = { id: record.id, author: "owner", text: sent.text, quote: sent.quote, project: record.project, state: "running", error: null, elapsed: 0, replyTo: null, changes: [] };
    publish({ ...before, running: true, messages: [...before.messages, message] });
    // The server answers at once; a silent request is settled by asking for the message itself.
    const silent = window.setTimeout(() => {
      if (mounted.current && serial === sendSerial.current && flight.current?.phase === "sending") { beginChecking(); refreshRef.current(); }
    }, 10000);
    try {
      const next = await command("send", { storyId, messageId: record.id, text: sent.text, quote: sent.quote, storyText, agent: record.project ? "claude" : before.agent, project: record.project }, before.csrfToken);
      if (!validState(next, storyId)) throw new Error("The message arrival could not be confirmed.");
      if (mounted.current && serial === sendSerial.current && flight.current?.record.id === record.id) {
        reconcile(next);
        beginChecking();
      }
    } catch (failure) {
      if (!mounted.current || serial !== sendSerial.current || flight.current?.record.id !== record.id) return;
      if ((failure as { status?: number }).status) {
        restore(flight.current.record); transition(null);
        if (stopIntent.current === record.id) stopIntent.current = null;
        publish(confirmed.current || before); setError(errorText(failure));
      } else {
        beginChecking();
        refreshRef.current();
      }
    } finally { window.clearTimeout(silent); }
  };
  const stop = () => {
    const before = current.current;
    if (!before?.running || stopInFlight.current) return;
    stopIntent.current = before.messages.find(message => message.state === "running")?.id ?? null;
    void issueStop(before);
  };
  const pending = stopping ? "stop" : operation || (attempt?.phase === "sending" ? "send" : attempt?.phase === "checking" ? "checking" : "");
  const elapsed = () => current.current?.messages.find(message => message.state === "running")?.elapsed || 0;
  return { state, pending, error, post, stop, elapsed, draft, updateDraft, send, hasPending: Boolean(attempt) };
}
export type StoryChat = ReturnType<typeof useStoryChat>;

export function useChangeDecisions(key: string, acceptedKeys: string[]) {
  const storage = `${key}:changes`;
  const [, redraw] = useState(0);
  const raw = read<Record<string, string>>(storage, {}), accepted = JSON.stringify(acceptedKeys);
  const stored = JSON.stringify(raw);
  const decisions = useMemo(() => {
    const saved = { ...raw };
    for (const key of acceptedKeys) saved[key] = "accepted";
    return saved;
  }, [storage, stored, accepted]);
  const decide = (changes: OpenStoryChange[], decision: "declined") => {
    const next = read<Record<string, string>>(storage, {});
    for (const change of changes) next[changeKey(change)] = decision;
    write(storage, next); redraw(value => value + 1);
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
  chat: StoryChat; storyId: string; quote: { text: string; revision: number } | null;
  storyText: string; getStoryText: () => string; renderMarkdown: (text: string) => string;
  canAccept: boolean; decisions: Record<string, string>; decide: (changes: OpenStoryChange[], decision: "declined") => void;
  acceptChanges: (changes: OpenStoryChange[]) => OpenStoryChange[]; reveal: (key: string) => void;
  focusToken: number; visible: boolean; layoutKey: string;
}

export function StoryChatPanel({ chat, storyId, quote, storyText, getStoryText, renderMarkdown, canAccept, decisions, decide, acceptChanges, reveal, focusToken, visible, layoutKey }: Props) {
  const { state, pending, error, post, stop, draft, updateDraft: update } = chat;
  const [project, setProject] = useState(false), [menu, setMenu] = useState(false), [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  const area = useRef<HTMLTextAreaElement>(null), messages = useRef<HTMLDivElement>(null);
  const seenQuote = useRef(0);
  useEffect(() => { if (quote && quote.revision !== seenQuote.current) { seenQuote.current = quote.revision; update({ ...draft, quote: quote.text }); } }, [quote]);
  useEffect(() => { if (focusToken) area.current?.focus({ preventScroll: true }); }, [focusToken]);
  useEffect(() => setProject(false), [state?.agent]);
  useLayoutEffect(() => { if (area.current) { area.current.style.height = "auto"; area.current.style.height = `${area.current.scrollHeight}px`; } }, [draft.text, visible, layoutKey]);
  const last = state?.messages.at(-1);
  const wasRunning = useRef(false);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (state?.running && !wasRunning.current) setAnnouncement(`${label(state.agent)} is writing.`);
    else if (!state?.running && wasRunning.current) setAnnouncement(last?.error || "The answer is ready.");
    wasRunning.current = Boolean(state?.running);
  }, [state?.running, last?.error, state?.agent]);
  const scrollPlace = useRef<{ id: string; offset: number; top: number } | null>(null);
  const shownLast = useRef("");
  const rememberScroll = () => {
    const box = messages.current;
    if (!box?.getClientRects().length) return;
    const bounds = box.getBoundingClientRect();
    const children = Array.from(box.querySelectorAll<HTMLElement>("[data-chat-message]"));
    const first = children.find(child => child.getBoundingClientRect().bottom > bounds.top);
    scrollPlace.current = { id: first?.dataset.chatMessage || "", offset: first ? first.getBoundingClientRect().top - bounds.top : 0, top: box.scrollTop };
  };
  useLayoutEffect(() => {
    const box = messages.current, newest = box?.lastElementChild;
    if (!box?.getClientRects().length || !visible) return;
    const signature = last ? `${last.id}:${last.state}` : "";
    const saved = scrollPlace.current;
    if (shownLast.current === signature && saved) {
      const anchor = Array.from(box.querySelectorAll<HTMLElement>("[data-chat-message]")).find(child => child.dataset.chatMessage === saved.id);
      box.scrollTop = anchor ? box.scrollTop + anchor.getBoundingClientRect().top - box.getBoundingClientRect().top - saved.offset : saved.top;
    } else {
      box.scrollTop = box.scrollHeight;
      // A long answer is read from its first line.
      if (newest) box.scrollTop = Math.min(box.scrollTop, box.scrollTop + newest.getBoundingClientRect().top - box.getBoundingClientRect().top);
    }
    shownLast.current = signature;
    rememberScroll();
  }, [last?.id, last?.state, Boolean(state), visible, layoutKey]);
  const agent = state?.agents.find(option => option.id === state.agent);
  const canSend = Boolean(state && agent?.available && !state.running && !pending && draft.text.trim());
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!state || !canSend) return;
    void chat.send(project && state.agent === "claude", getStoryText());
    setProject(false); setNotice("");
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
      setNotice(`${accepted.length} ${accepted.length === 1 ? "change" : "changes"} accepted${accepted.length < changes.length ? `, ${changes.length - accepted.length} skipped` : ""}.`);
    } catch (failure) { setNotice(errorText(failure)); }
  };
  const rows = useMemo(() => state?.messages.map(message => ({
    message, html: message.author === "owner" ? "" : renderMarkdown(message.text),
    changes: message.changes.map(change => ({ change: { ...change, messageId: message.id }, fit: changeFit(storyText, change) })),
  })) || [], [state?.messages, storyText, renderMarkdown]);

  return <aside className="storychat" aria-label="Discussion">
    {state ? <><div className="storychatheader"><label>Who answers <select aria-label="Who answers" value={state.agent} disabled={Boolean(pending) || state.running} onChange={event => {
      const agent = event.target.value as Agent; setProject(false); void post("agent", { agent }, { ...state, agent });
    }}>{state.agents.map(option => <option key={option.id} value={option.id} disabled={!option.available}>{option.label} — {option.model}{option.available ? "" : " (not installed)"}</option>)}</select></label>
      <button type="button" aria-label="Conversation menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button></div>
    {menu && !confirm && <div className="storychatrow"><button type="button" disabled={Boolean(pending)} onClick={() => { setConfirm(true); setMenu(false); }}>Delete conversation</button></div>}
    {confirm && <div className="storychatconfirm">Delete this conversation? <button type="button" disabled={Boolean(pending)} onClick={() => {
      setConfirm(false); void post("delete", { storyId }, { ...state, messages: [], running: false });
    }}>Delete</button><button type="button" onClick={() => setConfirm(false)}>Keep</button></div>}
    <div ref={messages} className="storychatmessages" onScroll={rememberScroll}>
      {!rows.length && <p className="storysectionmissing">No messages yet.</p>}
      {rows.map(({ message, html, changes }) => {
        const open = changes.filter(({ change }) => !decisions[changeKey(change)]);
        return <article className={`storychatmessage ${message.author === "owner" ? "storychatowner" : ""}`} key={message.id} data-chat-message={message.id}>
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
    </> : <p>Loading conversation…</p>}
    <span className="storychatsr" role="status" aria-live="polite">{announcement}</span>
    <form className="storychatcompose" onSubmit={send}>
      {draft.quote && <div className="storychatrow"><blockquote>{draft.quote}</blockquote><button type="button" aria-label="Remove quote" onClick={() => update({ ...draft, quote: null })}>Remove</button></div>}
      <textarea ref={area} aria-label="Your message" placeholder="Ask, or say what should change" rows={2} maxLength={8000} value={draft.text} onChange={event => update({ ...draft, text: event.target.value })}
        onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); } }} />
      <div className="storychatrow"><label className="storychatproject"><input type="checkbox" role="switch" checked={project && state?.agent === "claude"} disabled={!agent?.project || Boolean(pending)} onChange={event => setProject(event.target.checked)} /> Look into the project</label>
        <button type="submit" className="storychatprimary" disabled={!canSend}>Send</button></div>
      {state?.agent === "codex" && <small>Only Claude can look into the project.</small>}
      {state && <small>{state.today} {state.today === 1 ? "message" : "messages"} sent today on this computer.</small>}
      {pending === "checking" && <p role="status">Checking whether the message arrived…</p>}{error && <p role="alert" className="storyreadererror">{error}</p>}{notice && <p role="status">{notice}</p>}
    </form>
  </aside>;
}
