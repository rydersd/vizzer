export interface AgentOpsProps {
  markdown: string;
}

/** The legacy view intentionally exposes a read-only telemetry transcript. */
export function AgentOpsView({ markdown }: AgentOpsProps) {
  return <pre className="agent-ops-transcript">{markdown}</pre>;
}
