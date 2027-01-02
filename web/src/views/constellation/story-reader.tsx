import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent } from "react";

import { Editor, type EditorActions, type EditorModel } from "./editor";
import { Markdown } from "./panel-markdown";
import type { PlainRecord } from "./panel-model";
import { StoryChatPanel, latestOpenChanges, useChangeDecisions, useStoryChat } from "./story-chat";
import { clearStoryMarks, markStory } from "./story-marking";
import { splitFrontMatter } from "./keep-markdown";
import type { OpenStoryChange } from "./story-changes";
import chatStyles from "./story-chat.css?inline";

const StoryMarkdown = memo(Markdown);
const noChanges: OpenStoryChange[] = [];

export interface StoryReaderModel {
  session: number;
  place: "pane" | "page";
  hasPane: boolean;
  preview: Pick<StoryReaderModel, "title" | "fields" | "bodyHtml"> | null;
  previewSection: number | null;
  status: "loading" | "ready" | "error";
  slug: string;
  storyId: string;
  path: string;
  title: string;
  fields: Array<{ key: string; valueHtml: string }>;
  bodyHtml: string;
  error: string;
  comments: PlainRecord[];
  commentsError: string;
  canComment: boolean;
  hasPrevious: boolean;
  backLabel: string;
  canEdit: boolean;
  /** What happened to the last edit, said once above the story. */
  notice: string;
  editor: EditorModel | null;
  storyText: string;
  chatKey: string;
  chatReady: boolean;
  accepted: number;
  acceptedKeys: string[];
  draftConflict: boolean;
  draftBusy: boolean;
}

export interface StoryReaderActions {
  close(): void;
  togglePlace(): void;
  previous(): void;
  openStory(storyId: string): void;
  findQuoteSegments(texts: string[], quote: string, occurrence: number): Array<{ node: number; start: number; end: number }> | null;
  carryOccurrence(from: string[], to: string[], quote: string, occurrence: number): number | null;
  quoteOccurrenceAt(texts: string[], quote: string, node: number, offset: number): number;
  selectionQuote(text: string): string;
  saveComment(input: PlainRecord): Promise<void>;
  deleteComment(id: string): Promise<void>;
  edit(): void;
  editor: EditorActions;
  prepareChat(): Promise<void>;
  currentStoryText(): string;
  acceptStoryChanges(changes: OpenStoryChange[]): OpenStoryChange[];
  discardChatDraft(): void;
  chooseStoryDraft(useMine: boolean): void;
  saveChatDraft(): void;
  renderMarkdown(text: string): string;
  keptWords(a: string[], b: string[]): number[];
}

interface ComposeState {
  quote: string;
  heading: string;
  occurrence: number;
  rewritten: boolean;
}

function textNodes(root: HTMLElement) {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

/** A selection reads as displayed, so a heading shown in capitals comes in capitals; the file has the letters of the range. */
function asWritten(displayed: string, written: string) {
  const letters = written.replace(/\s/g, "");
  let at = 0;
  return displayed.replace(/\s/g, "").length === letters.length ? displayed.replace(/\S/g, () => letters[at++]) : displayed;
}

function unwrapMarks(root: HTMLElement) {
  root.querySelectorAll("mark.storycommentmark").forEach((mark) => mark.replaceWith(...mark.childNodes));
  root.normalize();
}

function headingAbove(body: HTMLElement, range: Range) {
  let found = "";
  for (const heading of body.querySelectorAll<HTMLElement>(".mdh,.storyreadertitle")) {
    if ((heading.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)
        || heading.contains(range.startContainer)) found = heading.textContent || "";
  }
  return found.trim();
}

function CommentList({ model, anchored, actions }: {
  model: StoryReaderModel;
  anchored: Set<string>;
  actions: StoryReaderActions;
}) {
  const [error, setError] = useState("");
  const comments = model.comments.filter((comment) => comment && typeof comment === "object");
  useEffect(() => setError(""), [model.storyId]);
  const remove = async (id: string) => {
    setError("");
    try { await actions.deleteComment(id); } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
  };
  const reveal = (id: string, event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("button")) return;
    const mark = [...document.querySelectorAll<HTMLElement>("mark.storycommentmark")]
      .find((candidate) => candidate.dataset.commentId === id);
    mark?.scrollIntoView({ block: "center" });
  };
  return <aside className="storycomments" aria-label="Your comments on this story">
    {model.commentsError ? <p className="storyreadererror" role="alert">Comments could not be loaded. {model.commentsError}</p> : null}
    {error ? <p className="storyreadererror" role="alert">{error}</p> : null}
    {model.status === "ready" && !comments.length ? <p className="storysectionmissing">No comments yet. Select text in the story to add one.</p> : comments.map((comment, index) =>
      <article className="storycommentitem" data-story-comment={comment.id} key={comment.id || index} onClick={(event) => reveal(comment.id, event)}>
        <header><span className="storycommentstatus">{comment.status}</span>{anchored.has(comment.id) ? null : <> <span className="storycommentloose">unanchored</span></>}</header>
        <blockquote>{comment.quote}</blockquote>
        {comment.heading ? <small>{comment.heading}</small> : null}
        <p>{comment.comment}</p>
        {comment.status === "open" ? <button type="button" data-delete-story-comment={comment.id} onClick={() => void remove(comment.id)}>Delete</button> : null}
      </article>)}
  </aside>;
}

function CommentForm({ compose, actions, close }: { compose: ComposeState; actions: StoryReaderActions; close: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { area.current?.focus(); }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const comment = area.current?.value || "";
    if (!comment.trim()) return;
    setSaving(true); setError("");
    try {
      await actions.saveComment({ ...compose, comment });
      window.getSelection()?.removeAllRanges();
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setSaving(false);
      area.current?.focus();
    }
  };
  return <form className="storycommentform" onSubmit={(event) => void submit(event)}>
    <blockquote>{compose.quote.length > 240 ? `${compose.quote.slice(0, 240)}…` : compose.quote}</blockquote>
    <textarea ref={area} maxLength={4000} aria-label="Your comment" required />
    <div className="storycommentactions"><button type="submit" disabled={saving}>Save</button><button type="button" data-cancel="" onClick={close}>Cancel</button></div>
    <p className="storyreadererror" role="alert" hidden={!error}>{error}</p>
  </form>;
}

const narrowWindow = window.matchMedia?.("(max-width: 820px)");
const isNarrow = () => Boolean(narrowWindow?.matches);
function watchNarrow(changed: () => void) {
  narrowWindow?.addEventListener("change", changed);
  return () => narrowWindow?.removeEventListener("change", changed);
}

const chatWindow = window.matchMedia?.("(max-width: 899px)");
const chatNarrow = () => Boolean(chatWindow?.matches);
function watchChatNarrow(changed: () => void) {
  chatWindow?.addEventListener("change", changed);
  return () => chatWindow?.removeEventListener("change", changed);
}

export function StoryReader(props: { model: StoryReaderModel; actions: StoryReaderActions }) {
  return <Reader key={`${props.model.session}:${props.model.storyId}`} {...props} />;
}
function Reader({ model, actions }: { model: StoryReaderModel; actions: StoryReaderActions }) {
  const back = useRef<HTMLButtonElement>(null);
  const placeButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const savedContent = useRef<HTMLDivElement>(null);
  const [sections, setSections] = useState<HTMLElement[]>([]);
  const [current, setCurrent] = useState(0);
  const [menu, setMenu] = useState(false);
  const [mobileRead, setMobileRead] = useState(false);
  const chosen = useRef<{ index: number; top: number } | null>(null);
  const readingPlace = useRef<{ index: number; offset: number; top: number } | null>(null);
  const conversationPlace = useRef<typeof readingPlace.current>(null);
  const [discuss, setDiscuss] = useState(false);
  const [visited, setVisited] = useState(false);
  const [quote, setQuote] = useState<{text: string; revision: number} | null>(null);
  const [focusChat, setFocusChat] = useState(0);
  const [chatError, setChatError] = useState("");
  const discussButton = useRef<HTMLButtonElement>(null);
  const restoredFocus = useRef(false);
  const chat = useStoryChat(model.storyId, model.chatKey, model.canEdit && model.status === "ready");
  const { decisions, decide } = useChangeDecisions(model.chatKey, model.acceptedKeys);
  const content = (model.editor || discuss || model.accepted) && model.preview ? model.preview : model;
  const pane = model.place === "pane" && !model.editor;
  // Without room for columns the index is a menu and the comments follow the story.
  const narrow = useSyncExternalStore(watchNarrow, isNarrow), compact = pane || Boolean(model.editor) || narrow;
  const under900 = useSyncExternalStore(watchChatNarrow, chatNarrow);
  const singleChat = pane || under900;
  const replacesStory = discuss && singleChat;
  const storyVisible = !replacesStory;
  const changeSignature = JSON.stringify(chat.state?.messages.filter(message => message.author !== "owner").at(-1)?.changes || []);
  const answerId = chat.state?.messages.filter(message => message.author !== "owner").at(-1)?.id;
  const openChanges = useMemo(() => {
    const changes = discuss && storyVisible ? latestOpenChanges(chat.state, decisions, model.storyText) : noChanges;
    return changes.length ? changes : noChanges;
  },
    [discuss, storyVisible, changeSignature, answerId, decisions, model.storyText]);
  const remember = (target = readingPlace) => {
    const scroller = body.current;
    if (!scroller?.getClientRects().length) return;
    const top = scroller.getBoundingClientRect().top;
    const all = text.current?.querySelectorAll<HTMLElement>(".storyfull > *") || [];
    let index = -1;
    Array.from(all).forEach((block, i) => {
      if (block.getClientRects().length && block.getBoundingClientRect().top <= top + 1) index = i;
    });
    target.current = { index, offset: index < 0 ? 0 : all[index].getBoundingClientRect().top - top, top: scroller.scrollTop };
  };
  const prepare = () => { setChatError(""); void actions.prepareChat().catch(error => setChatError(error instanceof Error ? error.message : String(error))); };
  useEffect(() => { if (model.accepted && !model.chatReady) prepare(); }, [model.accepted, model.chatReady]);
  const openDiscussion = (chosenQuote?: string) => {
    if (singleChat && !discuss) remember(conversationPlace);
    setDiscuss(true); setVisited(true); setFocusChat(value => value + 1);
    if (chosenQuote) { setQuote(previous => ({ text: chosenQuote, revision: (previous?.revision || 0) + 1 })); window.getSelection()?.removeAllRanges(); }
    setOffer(null); prepare();
  };
  // A story that fills the page covers the drawings, which then need not move.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-story-page", !pane);
    return () => document.documentElement.removeAttribute("data-story-page");
  }, [pane]);
  const closeDiscussion = () => {
    if (!discuss) return;
    restoredFocus.current = true; setDiscuss(false);
  };
  useLayoutEffect(() => {
    const scroller = body.current;
    const all = Array.from(text.current?.querySelectorAll<HTMLElement>(".storyfull > .mdh") || []);
    const visible = all.filter(heading => !(heading.matches(".mdh1") && heading === heading.parentElement?.firstElementChild));
    visible.forEach(heading => {
      heading.setAttribute("role", "heading");
      heading.setAttribute("aria-level", heading.className.match(/mdh([1-6])/)?.[1] || "2");
    });
    setSections(all.length >= 3 ? visible : []);
    if (!scroller || model.status !== "ready" || replacesStory) return;
    const restore = conversationPlace.current ? conversationPlace : readingPlace;
    if (restore.current && (restore === conversationPlace || !model.editor)) {
      const saved = restore.current;
      const block = text.current?.querySelectorAll<HTMLElement>(".storyfull > *")[saved.index];
      const rect = block?.getBoundingClientRect();
      scroller.scrollTop = rect
        ? scroller.scrollTop + rect.top - scroller.getBoundingClientRect().top - Math.max(saved.offset, 1 - rect.height)
        : saved.top;
      restore.current = null;
    }
    if (restoredFocus.current && !discuss) { restoredFocus.current = false; (discussButton.current || body.current)?.focus({ preventScroll: true }); }
    if (model.editor && model.previewSection !== null) {
      const heading = all[model.previewSection];
      const start = heading?.getClientRects().length ? heading : text.current?.querySelector(".storyreadertitle");
      const next = all[model.previewSection + 1];
      if (start) {
        const rect = start.getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
        // Reading within a long section is already following it; only move when
        // the section itself has left the visible area.
        if (rect.top >= bounds.bottom || (next && next.getBoundingClientRect().top <= bounds.top)) {
          scroller.scrollTop += rect.top - bounds.top;
        }
      }
    }
  }, [content.bodyHtml, model.place, model.editor?.key, model.status, model.previewSection, mobileRead, replacesStory, discuss]);
  useLayoutEffect(() => {
    const scroller = body.current;
    if (!scroller || !sections.length || replacesStory) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const view = scroller.getBoundingClientRect();
      let active = 0;
      sections.forEach((heading, index) => { if (heading.getBoundingClientRect().top <= view.top + 12) active = index; });
      // The last sections may be too short to reach the top: at the end the last one in view is being read,
      // unless another one was just chosen in the index.
      if (chosen.current?.top === scroller.scrollTop) active = chosen.current.index;
      else if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) {
        sections.forEach((heading, index) => { if (heading.getBoundingClientRect().top < view.bottom) active = index; });
      }
      setCurrent(active);
    };
    const scroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    scroller.addEventListener("scroll", scroll, { passive: true });
    return () => { scroller.removeEventListener("scroll", scroll); cancelAnimationFrame(frame); };
  }, [sections, compact, mobileRead, menu, replacesStory]);

  const [anchored, setAnchored] = useState(new Set<string>());
  const [offer, setOffer] = useState<ComposeState | null>(null);
  const [compose, setCompose] = useState<ComposeState | null>(null);
  const editing = Boolean(model.editor);
  // The words as they were last read: comments count their copies in the file, not in the draft beside the editor.
  const readTexts = useRef<string[] | null>(null);
  const closeComment = () => { setCompose(null); body.current?.focus({ preventScroll: true }); };
  useEffect(() => { if (!editing) back.current?.focus({ preventScroll: true }); }, [model.session, editing]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (pane && event.target !== document.body && !(event.target as HTMLElement)?.closest?.("#dossier")) return;
      // The editor closes its own menus with Escape first.
      if (editing && !discuss && (event.target as HTMLElement)?.closest?.(".questioneditor")) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (compose) { closeComment(); setOffer(null); }
      else if (discuss) closeDiscussion();
      // The editor's own way back first takes in the words its view has not handed over yet.
      else if (editing) document.querySelector<HTMLElement>(".storyreader [data-edit-back]")?.click();
      else actions.close();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [actions, compose, editing, pane, discuss]);
  // Comments may quote the title and the front matter too, and their copy numbers count
  // from there, so the marks go over everything the reader shows.
  useLayoutEffect(() => {
    const root = text.current;
    if (!root) return;
    clearStoryMarks(root); unwrapMarks(root);
    const found = new Set<string>();
    const showingDraft = content === model.preview;
    if (!showingDraft || savedContent.current || !readTexts.current) readTexts.current = model.status === "ready" ? textNodes(savedContent.current || root).map((node) => node.data) : null;
    if (model.status === "ready") {
      for (const comment of model.comments.filter((value) => value && typeof value === "object")) {
        const nodes = textNodes(root);
        const texts = nodes.map((node) => node.data);
        const occurrence = showingDraft && readTexts.current
          ? actions.carryOccurrence(readTexts.current, texts, comment.quote, comment.occurrence || 0) : comment.occurrence || 0;
        const segments = occurrence === null ? null : actions.findQuoteSegments(texts, comment.quote, occurrence);
        if (!segments) continue;
        found.add(comment.id);
        for (const segment of [...segments].reverse()) {
          const range = document.createRange();
          range.setStart(nodes[segment.node], segment.start); range.setEnd(nodes[segment.node], segment.end);
          const mark = document.createElement("mark");
          mark.className = "storycommentmark"; mark.dataset.commentId = comment.id; mark.title = comment.comment;
          range.surroundContents(mark);
        }
      }
    }
    setAnchored(found);
    const full = root.querySelector<HTMLElement>(".storyfull");
    if (full && openChanges.length) markStory(full, splitFrontMatter(model.storyText)[1], openChanges, actions.keptWords);
    return () => { clearStoryMarks(root); unwrapMarks(root); };
  }, [actions, model.storyId, content.bodyHtml, model.comments, model.status, editing, openChanges, content === model.preview]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    readingPlace.current = null;
    conversationPlace.current = null;
    chosen.current = null;
    setMenu(false);
    setMobileRead(false);
    setOffer(null); setCompose(null);
  }, [model.storyId]);
  const selected = () => window.setTimeout(() => {
    if (compose || model.status !== "ready" || (!model.canComment && !chat.state) || !text.current) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!text.current.contains(range.commonAncestorContainer)) return;
    const quote = actions.selectionQuote(asWritten(selection.toString(), range.toString()));
    if (!quote) return;
    const nodes = textNodes(text.current);
    const startNode = nodes.indexOf(range.startContainer as Text);
    const texts = nodes.map((node) => node.data);
    const shown = startNode < 0 ? 0 : actions.quoteOccurrenceAt(texts, quote, startNode, range.startOffset);
    const occurrence = content === model.preview && readTexts.current ? actions.carryOccurrence(texts, readTexts.current, quote, shown) : shown;
    setOffer({ quote, heading: headingAbove(text.current, range), occurrence: occurrence ?? 0, rewritten: occurrence === null });
  }, 0);
  const linked = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>("[data-md-story]");
    if (!link?.dataset.mdStory) return;
    event.preventDefault();
    if (!editing) actions.openStory(link.dataset.mdStory);
  };
  const index = sections.length > 0 && <nav aria-label="Sections" className="storysections">
    {compact ? <button type="button" aria-label="Sections" aria-expanded={menu} onClick={() => setMenu(!menu)}><b>Sections</b><span>{sections[current]?.textContent}</span></button> : <b>Sections</b>}
    {(!compact || menu) && <ol>{sections.map((heading, i) => <li key={i} className={heading.className}>
      <button type="button" aria-current={current === i ? "true" : undefined} onClick={() => {
        setMenu(false);
        heading.tabIndex = -1;
        heading.scrollIntoView({ block: "start" });
        heading.focus({ preventScroll: true });
        chosen.current = { index: i, top: body.current!.scrollTop };
        setCurrent(i);
      }}>{heading.textContent}</button>
    </li>)}</ol>}
  </nav>;
  const comments = <CommentList model={model} anchored={anchored} actions={actions} />;
  const chatAvailable = Boolean(chat.state || chat.hasPending);
  const sharedColumn = chatAvailable && !singleChat && (!editing || visited);
  const revealChange = (key: string) => {
    const mark = Array.from(text.current?.querySelectorAll<HTMLElement>("[data-story-change]") || []).find(node => node.dataset.storyChange === key);
    mark?.scrollIntoView({ block: "center" });
  };
  const discussControl = chatAvailable && <button ref={discussButton} type="button" data-story-discuss="" onMouseDown={event => event.preventDefault()} onClick={() => openDiscussion(offer?.quote)}>Discuss</button>;
  // Where the column has its own switch, a second button would say the same.
  const barDiscuss = sharedColumn || replacesStory ? null : discussControl;
  return <div className={`storyreader${replacesStory ? " storychatreplaces" : ""} ${pane ? "storyreaderpane" : "storyreaderpage"}${compact ? " storyreadercompact" : ""}${editing ? " storyreaderwriting" : ""}${mobileRead ? " storyreaderread" : ""}`}
    role={pane ? "region" : "dialog"} aria-modal={pane ? undefined : true} aria-label={editing ? "Edit story" : "Story"}>
    <style>{chatStyles}</style>
    {!editing && <header className="storyreaderbar"><button ref={back} type="button" className="storyreaderback" data-story-reader-back="" onClick={replacesStory ? closeDiscussion : actions.close}>{replacesStory ? "Back to story" : model.backLabel}</button>
      <button type="button" className="storyreaderprev" data-story-reader-prev="" hidden={!model.hasPrevious} onClick={actions.previous}>Previous story</button>
      {model.hasPane && <button ref={placeButton} type="button" onClick={() => { remember(discuss ? conversationPlace : readingPlace); actions.togglePlace(); placeButton.current?.focus({ preventScroll: true }); }}>{pane ? "Widen" : "Narrow"}</button>}
      <code className="storyreaderpath">{model.path}</code>
      {model.canEdit ? <button type="button" className="storyreaderedit" data-story-reader-edit="" disabled={model.draftBusy} onClick={() => { remember(); actions.edit(); }}>Edit</button> : null}{barDiscuss}</header>}
    {editing && chatAvailable && !sharedColumn && <header className="storyreaderbar storychat-editbar">{replacesStory ? <button type="button" onClick={closeDiscussion}>Back to story</button> : barDiscuss}</header>}
    {model.draftConflict && <div className="storyreadernotice storychatrow" role="alert">Another tab has changed this draft too.
      <button type="button" onClick={() => actions.chooseStoryDraft(false)}>Use the other tab's draft</button>
      <button type="button" onClick={() => actions.chooseStoryDraft(true)}>Keep mine</button>
    </div>}
    {model.notice ? <p className="storyreadernotice" role="status">{model.notice}</p> : null}
    {!editing && model.accepted > 0 && <div className="storyreadernotice storychatrow" role="status">{model.accepted} {model.accepted === 1 ? "change accepted" : "changes accepted"}, not saved yet
      <button type="button" disabled={model.draftBusy || model.draftConflict || !model.chatReady} onClick={actions.saveChatDraft}>Save</button><button type="button" disabled={model.draftBusy} onClick={actions.edit}>Edit</button><button type="button" disabled={model.draftBusy} onClick={actions.discardChatDraft}>Discard</button></div>}
    {chatError && <p className="storyreadernotice storyreadererror" role="alert">{chatError}</p>}
    {model.editor && <div className="storyreaderswitch" role="group" aria-label="Story columns">
      <button type="button" aria-pressed={!mobileRead} onClick={() => setMobileRead(false)}>Write</button>
      <button type="button" aria-pressed={mobileRead} onClick={() => setMobileRead(true)}>Read</button>
    </div>}
    {content === model.preview && !readTexts.current && <div hidden ref={savedContent}><h2>{model.title}</h2>{model.fields.length > 0 && <dl>{model.fields.map((field, i) => <Fragment key={i}><dt>{field.key}</dt><StoryMarkdown as="dd" html={field.valueHtml} /></Fragment>)}</dl>}<StoryMarkdown html={model.bodyHtml} /></div>}
    <div className="storyreaderlayout">
      {model.editor && <Editor key={model.editor.key} model={model.editor} actions={actions.editor} saveBlocked={model.draftConflict} />}
      <div className="storyreaderreading">
        {index}
        <div ref={body} tabIndex={-1} className="storyreaderbody" onClick={linked} onMouseUp={selected} onKeyUp={event => { if (event.shiftKey) selected(); }} onMouseDown={() => { if (!compose) setOffer(null); }}>
          <div ref={text}>
            {model.status === "loading" ? <p className="storysectionmissing">Loading {model.slug}…</p> : null}
            {model.status === "error" ? <p className="storyreadererror" role="alert"><b>{model.slug}</b> could not be opened. {model.error}</p> : null}
            {model.status === "ready" ? <Fragment key={model.storyId}><h2 className="storyreadertitle">{content.title}</h2>{content.fields.length ? <dl className="storyfm">{content.fields.map((field, i) => <Fragment key={`${field.key}:${i}`}><dt>{field.key}</dt><StoryMarkdown as="dd" html={field.valueHtml} /></Fragment>)}</dl> : null}<StoryMarkdown className="storymd storyfull" html={content.bodyHtml} /></Fragment> : null}
          </div>
          {compact && !sharedColumn ? comments : null}
        </div>
        {!compact && !sharedColumn ? comments : null}
      </div>
      {(sharedColumn || visited) && <div className="storychatcolumn" hidden={!sharedColumn && !discuss}>
        {sharedColumn && <div className="storychatrow storychatswitch" role="group" aria-label="Story discussion"><button type="button" aria-pressed={!discuss} onClick={closeDiscussion}>Comments</button><button ref={discussButton} type="button" data-story-discuss="" aria-pressed={discuss} onMouseDown={event => event.preventDefault()} onClick={() => openDiscussion(offer?.quote)}>Discuss</button></div>}
        {sharedColumn && !discuss && comments}
        {visited && <div className="storychathost" hidden={!discuss}><StoryChatPanel chat={chat} storyId={model.storyId} quote={quote}
          storyText={model.storyText} getStoryText={actions.currentStoryText} renderMarkdown={actions.renderMarkdown}
          canAccept={model.chatReady && !model.draftBusy && (!model.editor || model.editor.ready && !model.editor.busy)} decisions={decisions} decide={decide} acceptChanges={actions.acceptStoryChanges} reveal={revealChange} focusToken={focusChat} visible={discuss} layoutKey={model.place + ':' + singleChat + ':' + editing} /></div>}
      </div>}
    </div>
    {offer && !compose && !replacesStory && (chatAvailable ? <div className="storycommentadd storyselectionactions">{offer.rewritten && model.canComment ? <span role="status">Save first to comment on words you just wrote.</span> : model.canComment ? <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setCompose(offer); setOffer(null); }}>Comment</button> : null}
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => openDiscussion(offer.quote)}>Discuss</button></div>
      : offer.rewritten ? <p className="storycommentadd" role="status">Save first to comment on words you just wrote.</p>
      : <button type="button" className="storycommentadd" onMouseDown={(event) => event.preventDefault()} onClick={() => { setCompose(offer); setOffer(null); }}>Comment</button>)}
    {compose ? <CommentForm compose={compose} actions={actions} close={closeComment} /> : null}
  </div>;
}
