import { Input } from "@base-ui/react/input";
import { useEffect, useMemo, useState } from "react";

import { filterProposals, type RadarProposal } from "./radar-model";

export interface RadarProps {
  proposals: RadarProposal[];
  projectCount: number;
  errors: Record<string, string>;
  scannedAt: string;
}

const STATES = ["discovered", "reviewed", "integrated", "adopted", "superseded", "unavailable"];
const SNAPSHOT_MESSAGE = "Snapshot view. Scanning does not modify registered projects.";

export function RadarView({ proposals, projectCount, errors, scannedAt }: RadarProps) {
  const [search, setSearch] = useState("");
  const [state, setState] = useState("");
  const [watchStatus, setWatchStatus] = useState(SNAPSHOT_MESSAGE);
  const visible = useMemo(() => filterProposals(proposals, search, state), [proposals, search, state]);

  useEffect(() => {
    if (window.location.protocol !== "http:") return undefined;
    const refreshStatus = async () => {
      try {
        const response = await fetch("/api/radar/status", { cache: "no-store" });
        if (!response.ok) throw new Error("radar status unavailable");
        const status = await response.json() as { watchMessage: string; scannedAt?: string };
        setWatchStatus(status.watchMessage);
        if (status.scannedAt && status.scannedAt !== scannedAt) window.location.reload();
      } catch {
        setWatchStatus("Live status unavailable; this is the last rendered scan.");
      }
    };
    const timer = window.setInterval(() => { void refreshStatus(); }, 10_000);
    return () => window.clearInterval(timer);
  }, [scannedAt]);

  return <main className="radar-page">
    <a href="constellation.html#dashboard">← Project dashboard</a>
    <h1>Cross-project change radar</h1>
    <p>Discover → review → integrate → adopt. Compare exact changes across registered local engines.</p>
    <p><strong>{proposals.length} proposals</strong> · {projectCount} readable engines · Last scan: <time>{scannedAt || "not scanned"}</time></p>
    <p id="watchstatus">{watchStatus}</p>
    {Object.entries(errors).map(([name, message]) => <p className="error" key={name}>{name}: {message}</p>)}
    <p><small>Integrated means the patch is in the local upstream commit, not necessarily published remotely. Matching hunks are code evidence, not semantic equivalence. Different implementations require review.</small></p>
    <label>Find a change <Input id="search" type="search" placeholder="Path, title or project" value={search} onValueChange={setSearch} /></label>
    <label>State <select id="state" value={state} onChange={(event) => setState(event.target.value)}><option value="">All states</option>{STATES.map((option) => <option key={option}>{option}</option>)}</select></label>
    <p id="count">{visible.length} matching proposals</p>
    {proposals.length === 0 ? <p>No proposals yet. Register a project and run radar scan.</p> : visible.map((proposal) => <ProposalCard key={proposal.id} proposal={proposal} />)}
  </main>;
}

function ProposalCard({ proposal }: { proposal: RadarProposal }) {
  return <article data-state={proposal.state}>
    <h2>{proposal.title}</h2><p><strong>{proposal.state}</strong> · <code>{proposal.path}</code></p>
    <p>{proposal.summary}</p>
    {proposal.brief ? <details><summary>Intent, rationale and article material</summary><p>Captured from {proposal.brief.path} · {proposal.brief.at}</p><p><a href={proposal.brief.downloadPath} download>Download article brief</a> · {proposal.brief.revisionCount} captured revision(s)</p><pre className="radar-brief">{proposal.brief.body}</pre></details> : <p>Intent and rationale not yet captured. Attach an article brief before bringing this idea upstream.</p>}
    <table><caption>Observed installations</caption><tbody>{proposal.observations.map((observation) => <tr key={observation.project}><th>{observation.project}</th><td>{observation.state}</td></tr>)}</tbody></table>
    <p><a href={proposal.patchPath} download>Download review patch</a> · Engine-relative paths; inspect and dry-run before applying.</p>
    <details><summary>Diff and provenance</summary><p>Origins: {proposal.origins}</p><p>Change fingerprint: <code>{proposal.id}</code></p><p>Before: <code>{proposal.beforeHash}</code><br />After: <code>{proposal.afterHash}</code></p><pre>{proposal.patchPreview}</pre>{proposal.patchTruncated ? <p>Preview truncated; download contains the full patch.</p> : null}<h3>Linked evidence</h3><ul>{proposal.evidence.length === 0 ? <li>No linked evidence yet.</li> : proposal.evidence.map((item) => <li key={`${item.path}:${item.sha256}`}>{item.path} · SHA-256 <code>{item.sha256}</code></li>)}</ul><p>Linked artifacts are not proof that tests ran.</p><h3>Review</h3><p>{proposal.review ?? "No review recorded for this fingerprint."}</p><h3>History</h3><ul>{proposal.history.map((item) => <li key={`${item.at}:${item.state}`}>{item.at} · {item.state}</li>)}</ul></details>
  </article>;
}
