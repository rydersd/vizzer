import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import type { Snapshot, ViewActions } from "./model";
import { Editor, type EditorActions, type EditorModel } from "./editor";
import type { PanelActions, PanelModel } from "./panel-model";
import { PanelActionsProvider, PanelBody, PanelFooter, PanelIdentity } from "./panel";
import { ConstellationActions } from "./parts";
import { MapStage } from "./map-stage";
import { loadReviewContext, refreshReviewContext } from "./review-store";
import { ConstellationView } from "./views";
import { regions } from "./shell";
import { StoryReader, type StoryReaderActions, type StoryReaderModel } from "./story-reader";
import { publishChecks } from "./checks";

declare global {
  interface Window {
    VizzerReact?: {
      renderView(name: string, container: HTMLElement, snapshot: Snapshot, actions: ViewActions): void;
      clear(container: HTMLElement): void;
      publishChecks: typeof publishChecks;
      renderPanel(model: PanelModel, actions: PanelActions): void;
      clearPanel(): void;
      renderStoryReader(model: StoryReaderModel, actions: StoryReaderActions): void;
      clearStoryReader(): void;
      renderEditor(container: HTMLElement, model: EditorModel, actions: EditorActions): void;
      clearEditor(container: HTMLElement): void;
      renderRegion(name: string, model: unknown, actions: unknown): void;
    };
    loadReviewContext?: typeof loadReviewContext;
    refreshReviewContext?: typeof refreshReviewContext;
  }
}

interface RootEntry {
  root: Root;
  latest: ViewActions;
  bridge: ViewActions;
}

const roots = new WeakMap<HTMLElement, RootEntry>();
const panelRoots = new Map<string, { container: HTMLElement; root: Root }>();
const editorRoots = new WeakMap<HTMLElement, Root>();
const regionRoots = new Map<string, { container: HTMLElement; root: Root }>();
let storyReaderRoot: Root | null = null;

let readerCovered: Array<[HTMLElement, boolean]> = [];
function uncoverReader() {
  readerCovered.forEach(([element, inert]) => { element.inert = inert; });
  readerCovered = [];
}
function readerRoot(model: StoryReaderModel) {
  let container = document.getElementById("vizzer-react-story-reader");
  if (!container) {
    container = document.createElement("div");
    container.id = "vizzer-react-story-reader";
    document.body.append(container);
  }
  const dossier = document.getElementById("dossier");
  const parent = model.place === "pane" && !model.editor && dossier ? dossier : document.body;
  if (container.parentElement !== parent) parent.append(container);
  if (model.hasPane && dossier && !readerCovered.length) {
    readerCovered = Array.from(dossier.children).filter((child): child is HTMLElement =>
      child instanceof HTMLElement && child !== container).map(child => [child, child.inert]);
    readerCovered.forEach(([child]) => { child.inert = true; });
  }
  if (!storyReaderRoot) storyReaderRoot = createRoot(container);
  return storyReaderRoot;
}

function createEntry(container: HTMLElement, actions: ViewActions): RootEntry {
  const entry = {} as RootEntry;
  entry.root = createRoot(container);
  entry.latest = actions;
  entry.bridge = {
    openNode: (index, opener) => entry.latest.openNode(index, opener),
    closeNode: () => entry.latest.closeNode(),
    filterLifecycle: (group, pressed) => entry.latest.filterLifecycle(group, pressed),
    filterQuestions: () => entry.latest.filterQuestions(),
    openGroup: (id, opener) => entry.latest.openGroup(id, opener),
  };
  return entry;
}

window.VizzerReact = {
  publishChecks,
  renderView(name, container, snapshot, actions) {
    let entry = roots.get(container);
    if (entry === undefined) {
      entry = createEntry(container, actions);
      roots.set(container, entry);
    } else {
      entry.latest = actions;
    }
    flushSync(() => entry!.root.render(
      <ConstellationActions actions={entry!.bridge}>
        <ConstellationView name={name} snapshot={snapshot} />
      </ConstellationActions>,
    ));
  },
  clear(container) {
    const entry = roots.get(container);
    if (entry !== undefined) {
      flushSync(() => entry.root.unmount());
      roots.delete(container);
    }
  },
  renderPanel(model, actions) {
    const parts = [
      ["dossieridentity", <PanelIdentity key={model.key} model={model} />],
      ["dbody", <PanelBody key={model.key} model={model} />],
      ["dossierfooter", <PanelFooter key={model.key} model={model} />],
    ] as const;
    flushSync(() => {
      for (const [id, part] of parts) {
        const container = document.getElementById(id);
        if (!container) continue;
        let entry = panelRoots.get(id);
        if (!entry || entry.container !== container) {
          container.replaceChildren();
          entry = { container, root: createRoot(container) };
          panelRoots.set(id, entry);
        }
        entry.root.render(<PanelActionsProvider actions={actions}>{part}</PanelActionsProvider>);
      }
    });
  },
  clearPanel() {
    flushSync(() => {
      for (const entry of panelRoots.values()) entry.root.unmount();
      panelRoots.clear();
    });
  },
  renderStoryReader(model, actions) {
    flushSync(() => readerRoot(model).render(<StoryReader model={model} actions={actions} />));
  },
  clearStoryReader() {
    if (storyReaderRoot) flushSync(() => storyReaderRoot!.render(null));
    uncoverReader();
  },
  renderEditor(container, model, actions) {
    let root = editorRoots.get(container);
    if (!root) {
      root = createRoot(container);
      editorRoots.set(container, root);
    }
    flushSync(() => root!.render(<Editor key={model.key} model={model} actions={actions} />));
  },
  clearEditor(container) {
    const root = editorRoots.get(container);
    if (!root) return;
    flushSync(() => root!.unmount());
    editorRoots.delete(container);
  },
  // Drawn at once, so a caller can measure or focus what it just asked for.
  renderRegion(name, model, actions) {
    const region = regions[name];
    const container = region && document.getElementById(region.container);
    if (!container) return;
    let entry = regionRoots.get(name);
    if (!entry || entry.container !== container) {
      container.replaceChildren();
      entry = { container, root: createRoot(container) };
      regionRoots.set(name, entry);
    }
    const { Component } = region;
    flushSync(() => entry!.root.render(<Component model={model} actions={actions} />));
  },
};

window.loadReviewContext = loadReviewContext;
window.refreshReviewContext = refreshReviewContext;

// The engine's bundle runs next and draws on these layers, so they are there before it starts.
flushSync(() => createRoot(document.getElementById("vizzer-react-stage")!).render(<MapStage />));
