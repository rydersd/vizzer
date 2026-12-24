import type { Snapshot } from "./model";
import { Empty, Head, useViewActions } from "./parts";

export function Ledgers({ snapshot }: { snapshot: Snapshot }) {
  const { openNode } = useViewActions();
  const available = new Set(snapshot.entries.map(({ index }) => index));
  const rows = (snapshot.data.work || [])
    .filter((work) => available.has(work.n))
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)));

  return <>
    <Head
      title="Ledgers"
      copy={rows.length
        ? "Sortable-by-source ownership, progress, blockers, and staleness; story rows open the shared dossier."
        : "Active ownership and checkpoint state under the current filters."}
    />
    {rows.length ? <table className="viewtable"><thead><tr>
      <th>Story</th><th>Owner</th><th>State</th><th>Progress</th><th>Checkpoint</th><th>Updated</th>
    </tr></thead><tbody>{rows.map((work, row) => {
      const node = snapshot.data.nodes[work.n];
      return <tr key={row}>
        <td><button type="button" data-view-node={work.n} onClick={() => openNode(work.n)}>{node.t}</button></td>
        <td>{work.agent}</td>
        <td>{work.state}</td>
        <td>{work.total ? `${work.done}/${work.total}` : "unestimated"}</td>
        <td>{work.checkpoint || "—"}</td>
        <td>{work.updatedAt}</td>
      </tr>;
    })}</tbody></table> : <Empty>No ledger records match the current filters.</Empty>}
  </>;
}
