export interface RadarEvidence { path: string; sha256: string; }
export interface RadarHistory { at: string; state: string; }

export interface RadarProposal {
  id: string;
  title: string;
  state: string;
  path: string;
  summary: string;
  observations: Array<{ project: string; state: string }>;
  origins: string;
  beforeHash: string;
  afterHash: string;
  patchPath: string;
  patchPreview: string;
  patchTruncated: boolean;
  evidence: RadarEvidence[];
  review: string | null;
  history: RadarHistory[];
  searchText: string;
  brief?: { path: string; at: string; revisionCount: number; body: string; downloadPath: string } | null;
}

/** Match the legacy card.textContent search and its exact state selection. */
export function filterProposals(proposals: RadarProposal[], search: string, state: string) {
  const query = search.toLowerCase();
  return proposals.filter((proposal) => proposal.searchText.toLowerCase().includes(query)
    && (state === "" || proposal.state === state));
}
