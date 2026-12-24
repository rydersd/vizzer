import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";

import { Editor, type EditorActions, type EditorModel } from "./editor";
import { Markdown } from "./panel-markdown";
import type { PlainRecord } from "./panel-model";

const StoryMarkdown = memo(Markdown);

export interface StoryReaderModel {
  session: number;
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
}

export interface StoryReaderActions {
  close(): void;
  previous(): void;
  openStory(storyId: string): void;
  findQuoteSegments(texts: string[], quote: string, occurrence: number): Array<{ node: number; start: number; end: number }> | null;
  quoteOccurrenceAt(texts: string[], quote: string, node: number, offset: number): number;
  selectionQuote(text: string): string;
  saveComment(input: PlainRecord): Promise<void>;
  deleteComment(id: string): Promise<void>;
  edit(): void;
  leaveEditor(): void;
  editor: EditorActions;
}

interface ComposeState {
  quote: string;
  heading: string;
  occurrence: number;
  left: number;
  top: number;
  buttonLeft: number;
  buttonTop: number;
}

function textNodes(root: HTMLElement) {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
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
  return <form className="storycommentform" style={{ left: compose.left, top: compose.top }} onSubmit={(event) => void submit(event)}>
    <blockquote>{compose.quote.length > 240 ? `${compose.quote.slice(0, 240)}…` : compose.quote}</blockquote>
    <textarea ref={area} maxLength={4000} aria-label="Your comment" required />
    <div className="storycommentactions"><button type="submit" disabled={saving}>Save</button><button type="button" data-cancel="" onClick={close}>Cancel</button></div>
    <p className="storyreadererror" role="alert" hidden={!error}>{error}</p>
  </form>;
}

export function StoryReader({ model, actions }: { model: StoryReaderModel; actions: StoryReaderActions }) {
  const back = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [anchored, setAnchored] = useState(new Set<string>());
  const [offer, setOffer] = useState<ComposeState | null>(null);
  const [compose, setCompose] = useState<ComposeState | null>(null);
  const editing = Boolean(model.editor);
  useEffect(() => { if (!editing) back.current?.focus({ preventScroll: true }); }, [model.session, editing]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The editor closes its own menus with Escape first.
      if (editing && (event.target as HTMLElement)?.closest?.(".questioneditor")) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (editing) actions.leaveEditor();
      else if (compose) { setCompose(null); setOffer(null); } else actions.close();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [actions, compose, editing]);
  // Comments may quote the title and the front matter too, and their copy numbers count
  // from there, so the marks go over everything the reader shows.
  useLayoutEffect(() => {
    const root = body.current;
    if (!root) return;
    unwrapMarks(root);
    const found = new Set<string>();
    if (model.status === "ready") {
      for (const comment of model.comments.filter((value) => value && typeof value === "object")) {
        const nodes = textNodes(root);
        const segments = actions.findQuoteSegments(nodes.map((node) => node.data), comment.quote, comment.occurrence || 0);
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
    return () => unwrapMarks(root);
  }, [actions, model.storyId, model.bodyHtml, model.comments, model.status, editing]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    setOffer(null); setCompose(null);
  }, [model.storyId]);
  const selected = () => window.setTimeout(() => {
    if (compose || model.status !== "ready" || !model.canComment || !body.current) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!body.current.contains(range.commonAncestorContainer)) return;
    const quote = actions.selectionQuote(selection.toString());
    if (!quote) return;
    const rect = range.getBoundingClientRect();
    const nodes = textNodes(body.current);
    const startNode = nodes.indexOf(range.startContainer as Text);
    const occurrence = startNode < 0 ? 0 : actions.quoteOccurrenceAt(nodes.map((node) => node.data), quote, startNode, range.startOffset);
    setOffer({ quote, heading: headingAbove(body.current, range), occurrence,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 340)),
      top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 230)),
      buttonLeft: Math.max(8, Math.min(rect.right, window.innerWidth - 100)),
      buttonTop: Math.max(8, rect.bottom + 6) });
  }, 0);
  const linked = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>("[data-md-story]");
    if (!link?.dataset.mdStory) return;
    event.preventDefault(); actions.openStory(link.dataset.mdStory);
  };
  if (model.editor) return <div className="storyreader" role="dialog" aria-modal="true" aria-label="Edit story">
    <Editor key={model.editor.key} model={model.editor} actions={actions.editor} />
  </div>;
  return <div className="storyreader" role="dialog" aria-modal="true" aria-label="Story">
    <header className="storyreaderbar"><button ref={back} type="button" className="storyreaderback" data-story-reader-back="" onClick={actions.close}>{model.backLabel}</button>
      <button type="button" className="storyreaderprev" data-story-reader-prev="" hidden={!model.hasPrevious} onClick={actions.previous}>← Previous story</button>
      <code className="storyreaderpath">{model.path}</code>
      {model.canEdit ? <button type="button" className="storyreaderedit" data-story-reader-edit="" onClick={actions.edit}>Edit</button> : null}</header>
    {model.notice ? <p className="storyreadernotice" role="status">{model.notice}</p> : null}
    <div className="storyreaderlayout"><div ref={body} className="storyreaderbody" onClick={linked} onMouseUp={selected} onMouseDown={() => { if (!compose) setOffer(null); }}>
      {model.status === "loading" ? <p className="storysectionmissing">Loading {model.slug}…</p> : null}
      {model.status === "error" ? <p className="storyreadererror" role="alert"><b>{model.slug}</b> could not be opened. {model.error}</p> : null}
      {model.status === "ready" ? <Fragment key={model.storyId}><h2 className="storyreadertitle">{model.title}</h2>{model.fields.length ? <dl className="storyfm">{model.fields.map((field, index) => <Fragment key={`${field.key}:${index}`}><dt>{field.key}</dt><StoryMarkdown as="dd" html={field.valueHtml} /></Fragment>)}</dl> : null}<StoryMarkdown className="storymd storyfull" html={model.bodyHtml} /></Fragment> : null}
    </div><CommentList model={model} anchored={anchored} actions={actions} /></div>
    {offer && !compose ? <button type="button" className="storycommentadd" style={{ left: offer.buttonLeft, top: offer.buttonTop }} onMouseDown={(event) => event.preventDefault()} onClick={() => { setCompose(offer); setOffer(null); }}>Comment</button> : null}
    {compose ? <CommentForm compose={compose} actions={actions} close={() => setCompose(null)} /> : null}
  </div>;
}
