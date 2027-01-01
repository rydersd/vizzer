import { createContext, useContext, type KeyboardEvent, type ReactNode } from "react";

import type { PanelActions, PanelModel } from "./panel-model";
import { AreaBody, AreaIdentity } from "./panel-area";
import { GroupBody, GroupIdentity } from "./panel-group";
import { HistoryBody, HistoryIdentity } from "./panel-history";
import { StoryBody, StoryFooter, StoryIdentity } from "./panel-story";
import { ChecksBody } from "./checks";

const PanelActionsContext = createContext<PanelActions | null>(null);

export function PanelActionsProvider({ actions, children }: { actions: PanelActions; children: ReactNode }) {
  return <PanelActionsContext.Provider value={actions}>{children}</PanelActionsContext.Provider>;
}

export function usePanelActions() {
  const actions = useContext(PanelActionsContext);
  if (!actions) throw new Error("Panel actions are unavailable");
  return actions;
}

export function PanelIdentity({ model }: { model: PanelModel }) {
  if (model.kind === "story") return <StoryIdentity model={model} />;
  if (model.kind === "group") return <GroupIdentity model={model} />;
  if (model.kind === "history") return <HistoryIdentity model={model} />;
  if (model.kind === "checks") return <h2>Checks</h2>;
  return <AreaIdentity model={model} />;
}

export function PanelBody({ model }: { model: PanelModel }) {
  if (model.kind === "story") return <StoryBody model={model} />;
  if (model.kind === "group") return <GroupBody model={model} />;
  if (model.kind === "history") return <HistoryBody model={model} />;
  if (model.kind === "checks") return <ChecksBody commit={model.commit} />;
  return <AreaBody model={model} />;
}

export function PanelFooter({ model }: { model: PanelModel }) {
  return model.kind === "story" ? <StoryFooter model={model} /> : null;
}

export function activateOnEnter(event: KeyboardEvent, action: () => void) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  action();
}
