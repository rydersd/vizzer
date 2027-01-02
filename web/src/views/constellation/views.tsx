import { Completion } from "./completion";
import { Dashboard } from "./dashboard";
import { Features } from "./features";
import { Forest } from "./forest/forest";
import { Garden } from "./garden/garden";
import { Ledgers } from "./ledgers";
import { Journeys } from "./journeys";
import type { Snapshot } from "./model";
import { Peaks } from "./peaks/peaks";
import { Roadmap } from "./roadmap";
import { Reviews } from "./reviews";
import { Structure } from "./structure";
import { VelocityView } from "./velocity";
import { Workstreams } from "./workstreams";

interface ConstellationViewProps {
  name: string;
  snapshot: Snapshot;
}

export function ConstellationView({ name, snapshot }: ConstellationViewProps) {
  if (name === "forest") return <Forest snapshot={snapshot} />;
  if (name === "garden") return <Garden snapshot={snapshot} />;
  if (name === "peaks") return <Peaks snapshot={snapshot} />;
  if (name === "dashboard") return <Dashboard snapshot={snapshot} />;
  if (name === "velocity") return <VelocityView data={snapshot.data} />;
  if (name === "journeys") return <Journeys snapshot={snapshot} />;
  if (name === "roadmap") return <Roadmap snapshot={snapshot} />;
  if (name === "structure") return <Structure snapshot={snapshot} />;
  if (name === "features") return <Features snapshot={snapshot} />;
  if (name === "completion") return <Completion snapshot={snapshot} />;
  if (name === "workstreams") return <Workstreams snapshot={snapshot} />;
  if (name === "reviews") return <Reviews served={snapshot.served} />;
  return <Ledgers snapshot={snapshot} />;
}
