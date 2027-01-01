import { useEffect, useRef, useState } from "react";

import { keepUntouched, splitFrontMatter } from "./keep-markdown";

export interface EditorModel {
  key: string;
  kind: "question" | "story";
  ariaLabel: string;
  title: string;
  label: string;
  textareaId: string;
  initialValue: string;
  ready: boolean;
  busy: boolean;
  saved: boolean;
  status: string;
  alert: boolean;
  focusToken: number;
  /** An unsaved draft is loaded instead of the file, and can be dropped. */
  hasDraft?: boolean;
}

export interface EditorActions {
  input(value: string, section?: number): void;
  resize(textarea: HTMLTextAreaElement): void;
  /** Hands over the call that collects the words typed last, for whoever closes the editor from outside. */
  settles?(settle: () => void): void;
  back(value: string): void;
  submit(value: string): Promise<void>;
  discard?(): void;
}

interface MarkdownEditorHandle {
  normalized: string;
  destroy(): void | Promise<void>;
  focus(): void;
  getMarkdown(): string;
  setReadonly(value: boolean): void;
}

declare global {
  interface Window {
    VizzerMarkdownEditor?: {
      mount(host: HTMLElement, value: string, onChange: (value: string) => void): Promise<MarkdownEditorHandle>;
    };
  }
}

const metadata = (value: string) => (value.match(/^> (?:Status|Release|Deps|Tags):.*$/gm) || []).join("\n");

export function Editor({ model, actions }: { model: EditorModel; actions: EditorActions }) {
  const text = useRef<HTMLTextAreaElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<MarkdownEditorHandle | null>(null);
  // Turns what the formatted editor holds into the text to save.
  const toText = useRef((value: string) => value);
  const [source, setSource] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [note, setNote] = useState("");
  const [count, setCount] = useState(model.initialValue.length);
  const [hasText, setHasText] = useState(Boolean(model.initialValue.trim()));
  const [saved, setSaved] = useState(model.saved);
  const [generation, setGeneration] = useState(0);
  const destroy = () => {
    const old = editor.current; editor.current = null;
    if (old) void old.destroy();
    toText.current = (value) => value;
    host.current?.replaceChildren();
  };
  const changed = (value?: string) => {
    if (!text.current) return;
    if (value !== undefined) text.current.value = value;
    setCount(text.current.value.length); setHasText(Boolean(text.current.value.trim())); setSaved(false);
    let section: number | undefined;
    if (model.kind === "story") {
      if (source) {
        const [, prefix] = splitFrontMatter(text.current.value.slice(0, text.current.selectionStart));
        let fence = "", headings = 0;
        for (const line of prefix.split("\n")) {
          const marker = line.match(/^\s*(`{3,}|~{3,})/);
          if (marker) {
            if (!fence) fence = marker[1][0];
            else if (fence === marker[1][0]) fence = "";
          } else if (!fence && /^#{1,6}\s+/.test(line)) headings++;
        }
        section = headings - 1;
      } else {
        const caret = window.getSelection()?.anchorNode;
        if (caret && host.current?.contains(caret)) {
          section = -1;
          for (const heading of host.current.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
            if (heading.contains(caret) || heading.compareDocumentPosition(caret) & Node.DOCUMENT_POSITION_FOLLOWING) section++;
          }
        }
      }
    }
    actions.input(text.current.value, section);
    actions.resize(text.current);
  };
  useEffect(() => {
    if (!model.ready || source || !text.current || !host.current) return;
    let disposed = false, frame = 0;
    setInitializing(true); setNote("Loading editor…");
    const mount = async () => {
      try {
        if (!window.VizzerMarkdownEditor) throw new Error("Formatted editor unavailable; your Markdown remains editable in source mode.");
        if (/^\s*<(?:details|summary|table|div)\b/im.test(text.current!.value)) throw new Error("Raw HTML blocks use source mode to preserve them exactly.");
        destroy();
        const before = text.current!.value;
        const [head, body] = model.kind === "story" ? splitFrontMatter(before) : ["", before];
        const mounted = await window.VizzerMarkdownEditor.mount(host.current!, body, (value) => changed(toText.current(value)));
        if (disposed) { void mounted.destroy(); return; }
        editor.current = mounted;
        if (metadata(before) !== metadata(mounted.normalized)) throw new Error("Story metadata requires source mode to preserve its exact headers.");
        if (model.kind === "story") {
          const keep = keepUntouched(body, mounted.normalized);
          if (!keep) throw new Error("This story opens as Markdown source, so the lines you leave alone stay exactly as they are.");
          toText.current = (value) => head + keep(value);
        }
        setNote(""); mounted.setReadonly(model.busy); mounted.focus();
      } catch (failure) {
        destroy(); setSource(true); setNote(failure instanceof Error ? failure.message : String(failure));
        frame = requestAnimationFrame(() => { const area = text.current; if (area) { actions.resize(area); area.focus(); } });
      } finally { if (!disposed) setInitializing(false); }
    };
    void mount();
    return () => { disposed = true; if (frame) cancelAnimationFrame(frame); destroy(); };
  }, [generation, model.ready, source]);
  useEffect(() => { editor.current?.setReadonly(model.busy); }, [model.busy]);
  useEffect(() => { setSaved(model.saved); }, [model.saved]);
  useEffect(() => {
    if (!model.focusToken) return;
    if (editor.current && !source) editor.current.focus(); else text.current?.focus();
  }, [model.focusToken, source]);
  useEffect(() => {
    if (!model.ready || !text.current) return;
    const observer = new ResizeObserver(() => { if (text.current?.isConnected) actions.resize(text.current); });
    const panel = text.current.closest(".questioneditor");
    actions.resize(text.current);
    if (!panel) return;
    observer.observe(panel);
    return () => observer.disconnect();
  }, [actions, model.ready]);
  // The formatted editor reports a moment after the last key; ask it before leaving or saving.
  const settle = () => {
    if (!editor.current || source || !text.current) return;
    const value = toText.current(editor.current.getMarkdown());
    if (value !== text.current.value) changed(value);
  };
  const latestSettle = useRef(settle);
  latestSettle.current = settle;
  useEffect(() => { actions.settles?.(() => latestSettle.current()); }, [actions]);
  const back = () => {
    if (!text.current || model.busy) return;
    settle(); actions.back(text.current.value);
  };
  const toggle = () => {
    if (source) { setSource(false); setGeneration((value) => value + 1); return; }
    settle();
    destroy(); setSource(true);
    requestAnimationFrame(() => { if (text.current) actions.resize(text.current); text.current?.focus(); });
  };
  const submit = () => {
    if (!text.current || model.busy) return;
    settle();
    if (!text.current.value.trim()) return;
    void actions.submit(text.current.value);
  };
  const backAttribute = model.kind === "question" ? { "data-editor-back": "" } : { "data-edit-back": "" };
  const saveAttribute = model.kind === "question" ? { "data-editor-submit": "" } : { "data-edit-save": "" };
  return <section className="questioneditor" aria-label={model.ariaLabel} onKeyDown={(event) => {
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); back(); }
  }}>
    <header><button type="button" {...backAttribute} disabled={model.busy} onClick={back}>← Back</button><h2>{model.title}</h2></header>
    <div className="questioneditorbody"><label htmlFor={model.textareaId}>{model.label}</label>
      {model.ready ? <><div className="markdownmode"><button type="button" data-markdown-mode="" disabled={initializing} onClick={toggle}>{source ? "Formatted editor" : "Markdown source"}</button><span role="status" data-markdown-note="">{note}</span></div>
      <div ref={host} className="markdownsurface" hidden={source} /></> : null}
      <textarea ref={text} id={model.textareaId} maxLength={model.kind === "question" ? 2000 : undefined} spellCheck={model.kind === "question" ? true : undefined} defaultValue={model.initialValue} disabled={!model.ready} readOnly={model.busy} hidden={!source && model.ready} onInput={(event) => changed(event.currentTarget.value)} />
      {!model.ready ? <details><summary>Markdown preview</summary><div className={model.kind === "story" ? "storymd" : "storymarkdown"} data-edit-preview={model.kind === "story" ? "" : undefined} data-editor-preview={model.kind === "question" ? "" : undefined} /></details> : null}
    </div>
    <footer><p className="editorhint" role={model.alert ? "alert" : model.kind === "story" ? "status" : undefined} data-editor-status={model.kind === "question" ? "" : undefined} data-edit-status={model.kind === "story" ? "" : undefined}>{model.status}</p>
      {model.kind === "question" ? <span data-editor-count="">{count}/2000</span> : null}
      {model.hasDraft ? <button type="button" className="quiet" data-edit-discard="" disabled={model.busy} onClick={actions.discard}>Discard draft</button> : null}
      <button type="button" {...saveAttribute} disabled={!model.ready || model.busy || saved || !hasText} onClick={submit}>{model.kind === "question" ? "Submit answer" : "Save"}</button></footer>
  </section>;
}
