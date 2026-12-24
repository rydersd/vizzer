import { Completion } from "./completion";
import { Dashboard } from "./dashboard";
import { Features } from "./features";
import { Ledgers } from "./ledgers";
import type { Snapshot } from "./model";
import { Roadmap } from "./roadmap";
import { Structure } from "./structure";
import { VelocityView } from "./velocity";
import { Workstreams } from "./workstreams";

interface ConstellationViewProps {
  name: string;
  snapshot: Snapshot;
}

export function ConstellationView({ name, snapshot }: ConstellationViewProps) {
  if (name === "dashboard") return <Dashboard snapshot={snapshot} />;
  if (name === "velocity") return <VelocityView data={snapshot.data} />;
  if (name === "roadmap") return <Roadmap snapshot={snapshot} />;
  if (name === "structure") return <Structure snapshot={snapshot} />;
  if (name === "features") return <Features snapshot={snapshot} />;
  if (name === "completion") return <Completion snapshot={snapshot} />;
  if (name === "workstreams") return <Workstreams snapshot={snapshot} />;
  return <Ledgers snapshot={snapshot} />;
}
