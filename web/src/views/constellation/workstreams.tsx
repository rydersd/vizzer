import type { Snapshot } from "./model";
import { Empty, Head, ViewCard } from "./parts";

function isLive(leaseExpiresAt: string | undefined, state: string | undefined) {
  return state === "active" && Date.now() < Date.parse(leaseExpiresAt || "");
}

export function Workstreams({ snapshot }: { snapshot: Snapshot }) {
  const payload = snapshot.data.workstreams || {};
  const streams = Array.isArray(payload.workstreams) ? payload.workstreams : [];
  const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
  const discussions = Array.isArray(payload.discussions) ? payload.discussions : [];
  const collisions = Array.isArray(payload.collisions) ? payload.collisions : [];
  const visible = new Set(snapshot.entries.map(({ node }) => node.id));
  const byId = new Map(snapshot.data.nodes.map((node, index) => [node.id, index]));
  const rows = streams.filter((stream) => !stream.storyIds.length || stream.storyIds.some((id) => visible.has(id)));
  const source = (snapshot.data.sourceAreas || []).map((area) => `${area.title} · ${area.role}`).join(" | ");

  return <>
    <Head title="Workstreams" copy="Concurrent ownership, leased sessions, path scopes, peer discussion, escalation, and integration warnings. Chat memory is not coordination state." />
    <p className="viewsubmeta">Revision {payload.revision ?? 0} · runtime {payload.runtimeRevision ?? 0}{source ? ` · sources: ${source}` : ""}</p>
    {collisions.length ? <section className="workstreamalerts">
      <h2>Coordination warnings <span>{collisions.length}</span></h2>
      {collisions.map((collision, index) => <div className="workstreamalert" key={index}>
        <b>{collision.kind!.replace(/-/g, " ")}</b>
        <span>{collision.workstreams!.join(" ↔ ")}</span>
        <small>{collision.values!.join(", ")}</small>
      </div>)}
    </section> : null}
    {rows.length ? <div className="workstreamgrid">
      {rows.map((stream) => {
        const streamSessions = sessions.filter((session) => session.workstreamId === stream.id);
        const streamDiscussions = discussions.filter((entry) => entry.workstreamId === stream.id);
        const stories = stream.storyIds
          .map((story) => byId.get(story))
          .filter((index): index is number => index !== undefined && visible.has(snapshot.data.nodes[index].id));
        const live = streamSessions.filter((session) => isLive(session.leaseExpiresAt, session.state));
        const total = stream.total;
        const completed = stream.completed;
        return <article className="workstreamcard" data-workstream={stream.id} key={stream.id}>
          <header><div>
            <span className="workstatus">{stream.status}</span>
            <h2>{stream.title}</h2>
            <p>{stream.objective}</p>
          </div><strong>{total ? `${completed}/${total}` : "unestimated"}</strong></header>
          <div className="workprogress"><i style={{ width: `${total ? Math.round(100 * completed! / total) : 0}%` }} /></div>
          <dl>
            <div><dt>Lead</dt><dd>{stream.lead}</dd></div>
            <div><dt>Reviewer</dt><dd>{stream.reviewer}</dd></div>
            <div><dt>Checkpoint</dt><dd>{stream.checkpoint}</dd></div>
            <div><dt>Live sessions</dt><dd>{live.length}</dd></div>
          </dl>
          <div className="workstories">
            {stories.map((index) => <ViewCard key={index} index={index} node={snapshot.data.nodes[index]} labels={snapshot.roleLabels} />)}
          </div>
          <details><summary>Sessions · {streamSessions.length}</summary><ul>
            {streamSessions.length ? streamSessions.map((session, index) => {
              const fresh = isLive(session.leaseExpiresAt, session.state);
              return <li className={`worksession ${fresh ? "fresh" : "stale"}`} key={index}>
                <b>{session.actor}</b>
                <span>{session.model} · {session.role} · {fresh ? "live" : "stale/stopped"}</span>
                <small>{session.branch} · lease {session.leaseExpiresAt}</small>
              </li>;
            }) : <li className="worksession stale"><span>No registered session</span></li>}
          </ul></details>
          <details><summary>Peer discussion · {streamDiscussions.length}</summary><ul>
            {streamDiscussions.length ? streamDiscussions.slice(-8).map((entry, index) => <li
              className={`workdiscussion ${entry.kind || ""}`}
              key={index}
            >
              <b>{entry.author} · {entry.kind} · {entry.scope}</b>
              <span>{entry.body}</span>
              {entry.ownerQuestionId ? <small>owner question: {entry.ownerQuestionId}</small> : null}
            </li>) : <li className="workdiscussion"><span>No peer discussion recorded</span></li>}
          </ul></details>
          <details><summary>Scopes and sequencing</summary>
            <p><b>Depends on:</b> {stream.dependsOn!.join(", ") || "none"}</p>
            <p><b>Allowed paths:</b> {stream.allowedPaths!.join(", ") || "none"}</p>
            <p><b>Shared paths:</b> {stream.sharedPaths!.join(", ") || "none"}</p>
          </details>
        </article>;
      })}
    </div> : <Empty>No configured workstream intersects the current filters.</Empty>}
  </>;
}
