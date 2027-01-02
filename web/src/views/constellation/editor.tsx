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
  settles?(settle: () => void, replace: (value: string) => void): void;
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

function changedSpan(before: string, after: string) {
  let from = 0, end = before.length, nextEnd = after.length;
  while (from < end && from < nextEnd && before[from] === after[from]) from++;
  while (end > from && nextEnd > from && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd--; }
  const map = (offset: number) => {
    if (offset <= from) return offset;
    if (offset >= end) return offset + nextEnd - end;
    // Accept all may leave an untouched stretch between two replacements.
    for (const size of [24, 12, 6]) {
      const left = before.slice(Math.max(0, offset - size), offset);
      const right = before.slice(offset, offset + size);
      for (const [context, shift] of [[left + right, left.length], [left, left.length], [right, 0]] as const) {
        if (context.length < size) continue;
        const at = after.indexOf(context);
        if (at >= 0 && after.indexOf(context, at + 1) < 0) return at + shift;
      }
    }
    return Math.min(offset, nextEnd);
  };
  return { from, end, nextEnd, map };
}

function cursorIn(root: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.anchorNode || !selection.focusNode || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null;
  const offset = (node: Node, at: number) => { const range = document.createRange(); range.selectNodeContents(root); range.setEnd(node, at); return range.toString().length; };
  return [offset(selection.anchorNode, selection.anchorOffset), offset(selection.focusNode, selection.focusOffset)] as const;
}
function restoreCursor(root: HTMLElement, selection: readonly [number, number]) {
  const locate = (offset: number): [Node, number] => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (offset <= node.length) return [node, offset];
      offset -= node.length;
    }
    return [root, root.childNodes.length];
  };
  const [anchor, at] = locate(selection[0]), [focus, end] = locate(selection[1]);
  window.getSelection()?.setBaseAndExtent(anchor, at, focus, end);
}

const metadata = (value: string) => (value.match(/^> (?:Status|Release|Deps|Tags):.*$/gm) || []).join("\n");

export function Editor({ model, actions, saveBlocked = false }: { model: EditorModel; actions: EditorActions; saveBlocked?: boolean }) {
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
  const caret = useRef<readonly [number, number] | null>(null);
  useEffect(() => {
    const remember = () => {
      const root = host.current?.querySelector<HTMLElement>(".ProseMirror");
      const current = root && cursorIn(root);
      if (current) caret.current = current;
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);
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
  const replace = (value: string) => {
    const area = text.current;
    if (!area || area.value === value) return;
    const before = area.value, range = changedSpan(before, value);
    if (source) {
      const start = range.map(area.selectionStart), end = range.map(area.selectionEnd);
      area.focus({ preventScroll: true }); area.setSelectionRange(range.from, range.end);
      // The native insertion retains the source editor's undo history.
      const insertion = value.slice(range.from, range.nextEnd);
      if (!document.execCommand(insertion ? "insertText" : "delete", false, insertion) || area.value !== value) area.value = value;
      area.setSelectionRange(start, end); changed(); return;
    }
    const root = host.current?.querySelector<HTMLElement>(".ProseMirror"), mounted = editor.current;
    if (root && mounted) {
      const selection = cursorIn(root) || caret.current;
      const oldVisible = root.textContent || "";
      const oldMarkdown = mounted.getMarkdown();
      const [head, markdown] = splitFrontMatter(value);
      // Milkdown handles a plain Markdown paste as a ProseMirror transaction.
      // Select the document through its keymap so the change can be undone.
      mounted.focus();
      const mac = /Mac|iPhone|iPad/.test(navigator.platform);
      const selectAll = new KeyboardEvent("keydown", { key: "a", code: "KeyA", metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true });
      root.dispatchEvent(selectAll);
      try {
        if (selectAll.defaultPrevented) {
          const clipboard = new DataTransfer(); clipboard.setData("text/plain", markdown);
          root.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true }));
          const normalized = mounted.getMarkdown();
          const keep = keepUntouched(markdown, normalized);
          if (keep && metadata(value) === metadata(head + normalized)) {
            const previous = toText.current;
            toText.current = current => current === oldMarkdown ? previous(current) : head + keep(current);
            if (selection) {
              const moved = changedSpan(oldVisible, root.textContent || "");
              restoreCursor(root, [moved.map(selection[0]), moved.map(selection[1])]);
            }
            changed(value);
            return;
          }
        }
      } catch { /* Source mode preserves the change if the formatted paste fails. */ }
      // A Markdown form the formatter cannot represent remains exact in source.
      // Set the new source before destroying the old surface, including the last key.
      destroy(); setSource(true); setNote("This change is kept in Markdown source to preserve its exact text.");
      area.value = value; changed(value);
      const oldRaw = splitFrontMatter(before)[0].length;
      const caretAt = selection ? range.map(oldRaw + selection[1]) : range.from;
      requestAnimationFrame(() => { area.focus({ preventScroll: true }); area.setSelectionRange(caretAt, caretAt); });
      return;
    }
    changed(value); setGeneration(current => current + 1);
  };
  const latestSettle = useRef(settle), latestReplace = useRef(replace);
  latestSettle.current = settle; latestReplace.current = replace;
  useEffect(() => { actions.settles?.(() => latestSettle.current(), value => latestReplace.current(value)); }, [actions]);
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
    if (!text.current || model.busy || saveBlocked) return;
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
      <button type="button" {...saveAttribute} disabled={!model.ready || model.busy || saveBlocked || saved || !hasText} onClick={submit}>{model.kind === "question" ? "Submit answer" : "Save"}</button></footer>
  </section>;
}
