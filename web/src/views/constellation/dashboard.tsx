import { VelocityStrip } from "./velocity";
import { Empty, Head, ViewCard } from "./parts";
import type { Snapshot } from "./model";

export function Dashboard({ snapshot }: { snapshot: Snapshot }) {
  const { data, entries, roleLabels } = snapshot;
  const nodeIndexes = new Map(data.nodes.map((node, index) => [node.id, index]));
  const documents = (data.projectDocuments || [])
    .map((id) => nodeIndexes.get(id))
    .filter((index): index is number => index !== undefined);
  const available = new Set(entries.map(({ node }) => node.id));
  const portfolio = data.assessment?.portfolio || {};
  const lanes: Array<[string, string]> = [
    ["small", "High structural-leverage small candidates"],
    ["anchors", "Larger anchors"],
    ["defects", "Defects by known blast radius"],
    ["questions", "Owner decisions"],
    ["occupied", "Freshly owned work"],
    ["blocked", "Unresolved blockers"],
  ];
  const sections = lanes
    .map(([key, title]) => ({
      title,
      rows: (Array.isArray(portfolio[key]) ? portfolio[key] : [])
        .filter((id) => available.has(id))
        .map((id) => nodeIndexes.get(id))
        .filter((index): index is number => index !== undefined),
    }))
    .filter(({ rows }) => rows.length);
  const fallback = entries.filter(({ node }) => (node.role || "delivery") === "delivery" && node.rec);
  const radar = data.radar;

  return <>
    <Head title="Dashboard" copy="Project documents, recommended next actions, and tracked work." />
    <VelocityStrip data={data} />
    {radar?.enabled ? <section className="viewsection">
      <h2>Cross-project change radar</h2>
      <p>{Object.entries(radar.counts || {}).map(([state, value]) => `${value} ${state}`).join(" · ") || "Register a project to begin"} · {radar.scannedAt || "Not scanned"}</p>
      <a className="viewcard" href="radar.html">Open change proposals and adoption map →</a>
    </section> : null}
    {documents.length ? <section className="viewsection">
      <h2>Project library</h2>
      <p>Product specification, change history, wiki and documentation. These shortcuts stay available while you filter work.</p>
      <div className="viewgrid">
        {documents.map((index) => <ViewCard key={index} index={index} node={data.nodes[index]} detail="Open project document" labels={roleLabels} />)}
      </div>
    </section> : null}
    {sections.length ? sections.map(({ title, rows }) => <section className="viewsection" key={title}>
      <h2>{title} <span>{rows.length}</span></h2>
      <div className="viewgrid">
        {rows.map((index) => <ViewCard key={index} index={index} node={data.nodes[index]} labels={roleLabels} />)}
      </div>
    </section>) : fallback.length ? <section className="viewsection">
      <h2>Recommended</h2>
      <div className="viewgrid">
        {fallback.map(({ node, index }) => <ViewCard key={index} index={index} node={node} labels={roleLabels} />)}
      </div>
    </section> : <Empty>No dashboard candidates match the current filters.</Empty>}
    {documents.length ? <section className="viewsection">
      <h2>Work register</h2>
      <p>Tracked work under the current filters. Completion counts these Stories, not the whole product.</p>
      <div className="viewgrid">
        {(() => {
          const delivery = entries.filter(({ node }) => (node.role || "delivery") === "delivery");
          return delivery.length
            ? delivery.map(({ node, index }) => <ViewCard key={index} index={index} node={node} labels={roleLabels} />)
            : <Empty>No delivery Stories match the current filters.</Empty>;
        })()}
      </div>
    </section> : null}
  </>;
}
