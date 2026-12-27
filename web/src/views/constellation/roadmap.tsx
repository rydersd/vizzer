import { useSyncExternalStore, type ChangeEvent } from "react";

import type { Snapshot, ViewEntry } from "./model";
import { Empty, Head, ViewCard, viewMeta } from "./parts";
import {
  compareModified,
  dependencyOrder,
  roadmapQuery,
  rootGroupId,
  setRoadmapQuery,
  subscribeRoadmapQuery,
} from "./roadmap-query";

function releaseKey(entry: ViewEntry, releases: string[]) {
  const release = entry.node.r || "";
  return releases.includes(release) ? release : "R?";
}

export function Roadmap({ snapshot }: { snapshot: Snapshot }) {
  const groups = (snapshot.data.groups || [])
    .filter((group) => group.kind === "capability" && !group.parent)
    .sort((left, right) => left.title.localeCompare(right.title));
  const query = useSyncExternalStore(subscribeRoadmapQuery, roadmapQuery, roadmapQuery);
  // An address can name a release or capability this project does not have.
  const release = snapshot.rels.includes(query.release) ? query.release : "";
  const capability = groups.some((group) => group.id === query.capability) ? query.capability : "";
  const safe = { ...query, release, capability };

  const change = (event: ChangeEvent<HTMLSelectElement>) => {
    const key = event.currentTarget.dataset.roadmapFilter as keyof typeof safe;
    setRoadmapQuery({ ...safe, [key]: event.currentTarget.value });
  };
  const clear = () => setRoadmapQuery({ release: "", capability: "", order: "default" });
  const allGroups = snapshot.data.groups || [];
  const scoped = snapshot.entries.filter(({ node }) => !safe.capability || rootGroupId(node.group, allGroups) === safe.capability);
  const ranks = new Map(
    dependencyOrder(scoped.map(({ index }) => index), snapshot.data.nodes, snapshot.data.edges)
      .map((index, rank) => [index, rank]),
  );
  const sorter = (left: ViewEntry, right: ViewEntry) => {
    if (safe.order === "dependency") return (ranks.get(left.index) ?? 999999) - (ranks.get(right.index) ?? 999999);
    if (safe.order === "modified") return compareModified(left, right);
    return (left.node.pr ?? 999999) - (right.node.pr ?? 999999) || left.node.t.localeCompare(right.node.t);
  };
  const active = groups.find((group) => group.id === safe.capability)?.title || "All capabilities";
  const releases = safe.release ? [safe.release] : snapshot.rels;

  return <>
    <Head title="Roadmap" copy="Scope release lanes and capabilities, then choose dependency or evidence-backed recency order. Every item opens the shared dossier." />
    <form className="roadmapcontrols" aria-label="Roadmap filters">
      <label>Column <select data-roadmap-filter="release" value={safe.release} onChange={change}>
        <option value="">All columns</option>
        {snapshot.rels.map((item) => <option value={item} key={item}>{snapshot.relLabels[item]}</option>)}
      </select></label>
      <label>Capability <select data-roadmap-filter="capability" value={safe.capability} onChange={change}>
        <option value="">All capabilities</option>
        {groups.map((group) => <option value={group.id} key={group.id}>{group.title}</option>)}
      </select></label>
      <label>Order <select data-roadmap-filter="order" value={safe.order} onChange={change}>
        <option value="default">Default</option>
        <option value="dependency">Dependency</option>
        <option value="modified">Last modified</option>
      </select></label>
      <button type="button" data-roadmap-clear="" onClick={clear}>Clear</button>
    </form>
    {scoped.length ? null : <Empty>{`No Roadmap items match ${safe.release || "all columns"} and ${active}.`}</Empty>}
    <div className="viewcolumns">
      {releases.map((item) => {
        const rows = scoped.filter((entry) => releaseKey(entry, snapshot.rels) === item).sort(sorter);
        return <section className="viewcolumn" data-roadmap-column={item} key={item}>
          <h2>{snapshot.relLabels[item]} · {rows.length}</h2>
          {rows.length ? rows.map(({ node, index }) => <ViewCard
            key={index}
            index={index}
            node={node}
            detail={safe.order === "modified"
              ? `modified ${node.ts ? new Date(node.ts * 1000).toISOString().slice(0, 10) : "unknown"} · ${viewMeta(node, snapshot.roleLabels)}`
              : undefined}
            labels={snapshot.roleLabels}
          />) : <Empty>No matching items</Empty>}
        </section>;
      })}
    </div>
  </>;
}
