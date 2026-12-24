import type { Snapshot, ViewEntry } from "./model";
import { Empty, Head, ViewCard } from "./parts";

export function Features({ snapshot }: { snapshot: Snapshot }) {
  const grouped = new Map<string, ViewEntry[]>();
  for (const entry of snapshot.entries) {
    const capabilities = entry.node.facets?.capability?.length
      ? entry.node.facets.capability
      : [entry.node.c || "uncategorized"];
    for (const capability of capabilities) {
      const rows = grouped.get(capability) || [];
      rows.push(entry);
      grouped.set(capability, rows);
    }
  }
  const sections = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));

  return <>
    <Head title="Features" copy="A searchable capability index over the same visible item slice. Cross-capability items appear in every capability they serve." />
    {sections.length ? sections.map(([capability, rows]) => <section className="viewsection" key={capability}>
      <h2>{capability.replace(/-/g, " ")} <span>{rows.length}</span></h2>
      <div className="viewgrid">
        {[...rows].sort((left, right) => left.node.t.localeCompare(right.node.t)).map(({ node, index }) => <ViewCard
          key={index}
          index={index}
          node={node}
          labels={snapshot.roleLabels}
        />)}
      </div>
    </section>) : <Empty>No features match the current filters.</Empty>}
  </>;
}
