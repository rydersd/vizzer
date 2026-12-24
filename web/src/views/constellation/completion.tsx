import type { MouseEvent } from "react";

import type { Snapshot, ViewEntry } from "./model";
import { Empty, Head, useViewActions } from "./parts";

export function Completion({ snapshot }: { snapshot: Snapshot }) {
  const { filterLifecycle, filterQuestions } = useViewActions();
  const grouped = new Map<string, ViewEntry[]>();
  for (const entry of snapshot.entries) {
    const role = entry.node.role || "delivery";
    const rows = grouped.get(role) || [];
    rows.push(entry);
    grouped.set(role, rows);
  }
  const filter = (event: MouseEvent<HTMLButtonElement>) => {
    filterLifecycle(event.currentTarget.dataset.viewGroup || "", event.currentTarget);
  };

  return <>
    <Head title="Completion" copy="Lifecycle and regression debt are computed within each item role, so supporting records cannot inflate or dilute delivery completion." />
    {grouped.size ? [...grouped].map(([role, rows]) => <section className="viewsection" key={role}>
      <h2>{snapshot.roleLabels[role] || role} <span>{rows.length}</span></h2>
      <div className="metricgrid">
        {Object.entries(snapshot.glab).map(([group, label]) => {
          const amount = rows.filter(({ node }) => node.g === group).length;
          return <button type="button" className="metric" data-view-group={group} onClick={filter} key={group}>
            <strong>{amount}</strong>
            <span>{label} · {rows.length ? Math.round(100 * amount / rows.length) : 0}%</span>
          </button>;
        })}
        {role === "delivery" ? <button type="button" className="metric" data-question-metric="" onClick={filterQuestions}>
          <strong>{rows.reduce((sum, { node }) => sum + (node.oq || []).length, 0)}</strong>
          <span>answers required</span>
        </button> : null}
      </div>
    </section>) : <Empty>No completion records match the current filters.</Empty>}
  </>;
}
