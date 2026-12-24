import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import type { Snapshot, ViewActions } from "./model";
import { ConstellationActions } from "./parts";
import { loadReviewContext } from "./review-store";
import { ConstellationView } from "./views";

declare global {
  interface Window {
    VizzerReact?: {
      renderView(name: string, container: HTMLElement, snapshot: Snapshot, actions: ViewActions): void;
      clear(container: HTMLElement): void;
    };
    loadReviewContext?: typeof loadReviewContext;
  }
}

interface RootEntry {
  root: Root;
  latest: ViewActions;
  bridge: ViewActions;
}

const roots = new WeakMap<HTMLElement, RootEntry>();

function createEntry(container: HTMLElement, actions: ViewActions): RootEntry {
  const entry = {} as RootEntry;
  entry.root = createRoot(container);
  entry.latest = actions;
  entry.bridge = {
    openNode: (index) => entry.latest.openNode(index),
    filterLifecycle: (group, pressed) => entry.latest.filterLifecycle(group, pressed),
    filterQuestions: () => entry.latest.filterQuestions(),
    openGroup: (id) => entry.latest.openGroup(id),
  };
  return entry;
}

window.VizzerReact = {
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
};

window.loadReviewContext = loadReviewContext;
