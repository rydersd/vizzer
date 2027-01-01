import { useSyncExternalStore } from "react";

import { SchemeChoice, ThemeMenus } from "../constellation/top-preferences";

type Region = { model: any; actions: Record<string, (value: string) => void> };
type Themes = { themes?: Region; scheme?: Region };

let current: Themes = {};
const listeners = new Set<() => void>();

/** The map's theme code hands its menu to whichever page has loaded it. */
export function receiveThemes() {
  Object.assign(window, {
    VizzerReact: {
      renderRegion(name: string, model: unknown, actions: Region["actions"]) {
        if (name !== "themes" && name !== "scheme") return;
        current = { ...current, [name]: { model, actions } };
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
  const { themes, scheme } = useSyncExternalStore(subscribe, () => current, () => current);
  return themes && scheme ? (
    <div className="copy-themes copy-field">
      <div className="copy-scheme" role="group" aria-label="Light or dark">
        <SchemeChoice model={scheme.model} actions={scheme.actions} />
      </div>
      <ThemeMenus model={themes.model} actions={themes.actions} />
    </div>
  ) : null;
}
