import { useState, type ReactNode } from "react";

import type { Group, Snapshot, ViewEntry } from "./model";
import { Empty, FoundationChip, Head, Icon, useViewActions, ViewCard } from "./parts";

function ContractLink({ group, served }: { group: Group; served: boolean }) {
  const { openGroup } = useViewActions();
  const [state, setState] = useState<"idle" | "opening" | "opened" | "failed">("idle");

  if (group.h && !served) return <a href={group.h}>read contract <Icon name="arrow-up-right" /></a>;
  const open = async () => {
    setState("opening");
    setState(await openGroup(group.id) ? "opened" : "failed");
  };
  const label = state === "opened" ? "contract opened" : state === "failed" ? "could not open" : "read contract";
  return <button type="button" data-open-group={group.id} disabled={state === "opening" || state === "opened"} onClick={open}>{label}</button>;
}

export function Structure({ snapshot }: { snapshot: Snapshot }) {
  const groups = snapshot.data.groups || [];
  const byId = new Map(groups.map((group) => [group.id, group]));
  const children = new Map<string, Group[]>();
  for (const group of groups) {
    const parent = group.parent || "";
    const rows = children.get(parent) || [];
    rows.push(group);
    children.set(parent, rows);
  }
  for (const rows of children.values()) rows.sort((left, right) => left.title.localeCompare(right.title));

  const direct = new Map<string, ViewEntry[]>();
  const included = new Set<string>();
  for (const entry of snapshot.entries) {
    const group = byId.has(entry.node.group || "") ? entry.node.group || "" : "";
    const rows = direct.get(group) || [];
    rows.push(entry);
    direct.set(group, rows);
    let current = group;
    const seen = new Set<string>();
    while (current && byId.has(current) && !seen.has(current)) {
      included.add(current);
      seen.add(current);
      current = byId.get(current)?.parent || "";
    }
  }
  for (const group of groups.filter((item) => item.kind === "foundation")) {
    let current = group.id;
    const seen = new Set<string>();
    while (current && byId.has(current) && !seen.has(current)) {
      included.add(current);
      seen.add(current);
      current = byId.get(current)?.parent || "";
    }
  }

  const descendants = new Map<string, ViewEntry[]>();
  const under = (id: string): ViewEntry[] => {
    const known = descendants.get(id);
    if (known) return known;
    const rows = [...(direct.get(id) || [])];
    for (const child of children.get(id) || []) if (included.has(child.id)) rows.push(...under(child.id));
    descendants.set(id, rows);
    return rows;
  };
  const branch = (group: Group, depth: number): ReactNode => {
    const rows = under(group.id);
    const delivery = rows.filter(({ node }) => (node.role || "delivery") === "delivery");
    const own = [...(direct.get(group.id) || [])].sort((left, right) => left.node.t.localeCompare(right.node.t));
    const nested = (children.get(group.id) || []).filter((child) => included.has(child.id));
    const shipped = delivery.filter(({ node }) => node.g === "shipped").length;
    // A new key when a search starts or ends: a group closed by hand opens again,
    // or the story that was searched for could stay out of sight.
    return <details
      className={`structuregroup depth-${depth}`}
      open={depth < 2 || snapshot.searchActive}
      key={`${group.id}${snapshot.searchActive ? "?" : ""}`}
    >
      <summary><span>
        <b>{group.title}{snapshot.isFoundational(group, delivery.map(({ node }) => node)) ? <FoundationChip /> : null}</b>
        <small>{group.kind} · {rows.length} item{rows.length === 1 ? "" : "s"}{delivery.length ? ` · ${shipped}/${delivery.length} delivery shipped` : ""}</small>
      </span></summary>
      <div className="structurebody">
        {group.p ? <div className="structurecontract">
          {group.summary ? <p>{group.summary}</p> : null}
          <ContractLink group={group} served={snapshot.served} />
        </div> : null}
        {nested.map((child) => branch(child, depth + 1))}
        {own.length ? <div className="structureitems">
          {own.map(({ node, index }) => <ViewCard key={index} index={index} node={node} labels={snapshot.roleLabels} />)}
        </div> : null}
      </div>
    </details>;
  };
  const roots = [...included]
    .map((id) => byId.get(id))
    .filter((group): group is Group => Boolean(group && (!group.parent || !included.has(group.parent))))
    .sort((left, right) => left.title.localeCompare(right.title));
  const ungrouped = [...(direct.get("") || [])].sort((left, right) => left.node.t.localeCompare(right.node.t));

  return <>
    <Head title="Project hierarchy" copy="The source-owned hierarchy under the current area, role, lifecycle, release, and search filters. Facets describe cross-project membership; this tree shows where work is structurally owned." />
    {roots.map((group) => branch(group, 0))}
    {ungrouped.length ? <section className="viewsection">
      <h2>Ungrouped <span>{ungrouped.length}</span></h2>
      <div className="viewgrid">
        {ungrouped.map(({ node, index }) => <ViewCard key={index} index={index} node={node} labels={snapshot.roleLabels} />)}
      </div>
    </section> : null}
    {!roots.length && !ungrouped.length ? <Empty>No structured items match the current filters.</Empty> : null}
  </>;
}
