import { createContext, memo, useContext, type ReactNode } from "react";

import type { Node, ViewActions } from "./model";

const ActionsContext = createContext<ViewActions | null>(null);

export function ConstellationActions({
  actions,
  children,
}: {
  actions: ViewActions;
  children: ReactNode;
}) {
  return <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>;
}

export function useViewActions() {
  const actions = useContext(ActionsContext);
  if (!actions) throw new Error("Constellation view actions are unavailable");
  return actions;
}

export function Head({ title, copy }: { title: string; copy: string }) {
  return (
    <header className="viewhead">
      <div>
        <h1>{title}</h1>
        <p>{copy}</p>
      </div>
    </header>
  );
}

export function Empty({ children }: { children: string }) {
  return <div className="viewemptycopy">{children}</div>;
}

export function Icon({ name }: { name: string }) {
  return (
    <svg className="symbol" aria-hidden="true">
      <use href={`#sym-${name}`} />
    </svg>
  );
}

export function FoundationChip() {
  return (
    <span className="foundationchip" title="Foundational work" aria-label="Foundational">
      F
    </span>
  );
}

export function viewMeta(node: Node, labels: Record<string, string>) {
  const role = node.role || "delivery";
  return [
    labels[role] || node.role,
    node.st,
    node.r || "unversioned",
    node.size?.state === "known" ? `size ${node.size.size}`
      : node.size ? "size can't be estimated yet"
      : node.assess?.band ? `size ${node.assess.band}/${node.assess.uncertainty}`
      : "size unassessed",
  ].join(" · ");
}

interface ViewCardProps {
  index: number;
  node: Node;
  detail?: string;
  labels: Record<string, string>;
}

// The page edits stories in place, so the words are read on every redraw and
// only a card whose words changed is drawn again.
export function ViewCard({ index, node, detail, labels }: ViewCardProps) {
  return (
    <Card
      index={index}
      title={node.t}
      blocked={(node.oq || []).length > 0}
      detail={detail || viewMeta(node, labels)}
    />
  );
}

const Card = memo(function Card({ index, title, blocked, detail }: {
  index: number;
  title: string;
  blocked: boolean;
  detail: string;
}) {
  const { openNode } = useViewActions();
  return (
    <button
      type="button"
      className={`viewcard${blocked ? " blocked" : ""}`}
      data-view-node={index}
      onClick={() => openNode(index)}
    >
      <b>{title}</b>
      <small>
        {blocked ? <span className="viewflag">answer required · </span> : null}
        {detail}
      </small>
    </button>
  );
});
