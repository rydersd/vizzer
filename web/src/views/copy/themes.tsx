import { useSyncExternalStore } from "react";

import { ThemeMenus } from "../constellation/top-preferences";

type Themes = { model: unknown; actions: Record<string, (value: string) => void> };

let current: Themes | null = null;
const listeners = new Set<() => void>();

/** The map's theme code hands its menu to whichever page has loaded it. */
export function receiveThemes() {
  Object.assign(window, {
    VizzerReact: {
      renderRegion(name: string, model: unknown, actions: Themes["actions"]) {
        if (name !== "themes") return;
        current = { model, actions };
        for (const changed of listeners) changed();
      },
    },
  });
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  return () => listeners.delete(changed);
}

export function PageThemes() {
  const themes = useSyncExternalStore(subscribe, () => current, () => null);
  return themes ? (
    <div className="copy-themes copy-field">
      <ThemeMenus model={themes.model} actions={themes.actions} />
    </div>
  ) : null;
}
