export interface Assessment {
  band?: string;
  uncertainty?: string;
}

export interface Node {
  id: string;
  t: string;
  st?: string;
  r?: string;
  g?: string;
  pr?: number;
  ts?: number;
  role?: string;
  group?: string;
  c?: string;
  /** The epic's title, and its id where the project names a cluster level. */
  e?: string;
  ek?: string;
  rec?: boolean;
  foundation?: boolean;
  oq?: unknown[];
  assess?: Assessment;
  size?: { state: "known" | "cannot-tell"; size: number | null } | null;
  facets?: { capability?: string[] };
}

export interface Group {
  id: string;
  title: string;
  kind: string;
  parent?: string;
  parentId?: string;
  p?: boolean;
  h?: string;
  summary?: string;
  foundational?: boolean;
}

export interface VelocityWindow {
  days?: number;
  shipped?: number;
  shippedPerDay?: number;
  prs?: number;
  prsPerDay?: number;
  leadMedianDays?: number | null;
  leadSamples?: number;
  builds?: number;
  buildsPerDay?: number;
}

export interface VelocityRecent {
  days?: number;
  shippedPerDay?: number;
  prsPerDay?: number;
  leadMedianDays?: number | null;
  leadSamples?: number;
  buildsPerDay?: number;
}

export interface VelocityDay {
  day: string;
  host?: string;
  shipped?: number;
  prs?: number;
  prsVisible?: number;
  prsInfra?: number;
  builds?: number;
  started?: number;
  bugOpened?: number;
  bugClosed?: number;
  tokensM?: number | null;
}

export interface VelocityHost {
  host: string;
  days?: number;
  shipped?: number;
  shippedPerDay?: number;
  prs?: number;
  prsPerDay?: number;
  leadMedianDays?: number | null;
  leadSamples?: number;
  tokensM?: number | null;
}

export interface Velocity {
  window?: VelocityWindow;
  recent?: VelocityRecent;
  wip?: string[];
  days?: VelocityDay[];
  hosts?: VelocityHost[];
  warnings?: string[];
  anchor?: string;
  currentHost?: string;
  mergeRef?: string;
}

export interface Radar {
  enabled?: boolean;
  counts?: Record<string, number>;
  scannedAt?: string;
}

export interface Workstream {
  id: string;
  title: string;
  objective?: string;
  status?: string;
  total?: number;
  completed?: number;
  lead?: string;
  reviewer?: string;
  checkpoint?: string;
  storyIds: string[];
  dependsOn?: string[];
  allowedPaths?: string[];
  sharedPaths?: string[];
}

export interface WorkstreamSession {
  workstreamId: string;
  state?: string;
  leaseExpiresAt?: string;
  actor?: string;
  model?: string;
  role?: string;
  branch?: string;
}

export interface WorkstreamDiscussion {
  workstreamId: string;
  kind?: string;
  author?: string;
  scope?: string;
  body?: string;
  ownerQuestionId?: string;
}

export interface WorkstreamCollision {
  kind?: string;
  workstreams?: string[];
  values?: string[];
}

export interface Workstreams {
  revision?: number;
  runtimeRevision?: number;
  workstreams?: Workstream[];
  sessions?: WorkstreamSession[];
  discussions?: WorkstreamDiscussion[];
  collisions?: WorkstreamCollision[];
}

export interface SourceArea {
  title: string;
  role: string;
}

export interface WorkRecord {
  n: number;
  agent?: string;
  state?: string;
  total?: number;
  done?: number;
  checkpoint?: string;
  updatedAt?: string;
}

export interface JourneyCheck {
  name: string;
  story?: string;
  node?: number | null;
  state: "missing" | "unverified" | "pending" | "covered";
  evidence?: string;
  verify?: string;
}

export interface JourneyStep {
  id: string;
  action: string;
  task: string;
  how?: string;
  outcome: string;
  checks: JourneyCheck[];
}

export interface JourneyPlan {
  id: string;
  title: string;
  goal: string;
  steps: JourneyStep[];
}

export interface ConstellationData {
  nodes: Node[];
  groups?: Group[];
  edges?: [number, number][];
  /** Set once one story has a size: from then on a missing size is shown. */
  hasSizes?: boolean;
  velocity?: Velocity;
  radar?: Radar;
  projectDocuments?: string[];
  projectId?: string;
  /** Former ids of stories, each with the present one. */
  storyAliases?: Record<string, string>;
  assessment?: { portfolio?: Record<string, string[]> };
  workstreams?: Workstreams;
  sourceAreas?: SourceArea[];
  work?: WorkRecord[];
  journeys?: { plans?: JourneyPlan[]; error?: string };
}

export interface ViewEntry {
  node: Node;
  index: number;
}

export interface Snapshot {
  entries: ViewEntry[];
  data: ConstellationData;
  rels: string[];
  relLabels: Record<string, string>;
  glab: Record<string, string>;
  roleLabels: Record<string, string>;
  searchActive: boolean;
  /** The filters leave no work item, whatever is searched for. The page says so in the middle of the view. */
  allFiltered: boolean;
  served: boolean;
  /** The selected story's place in the node list, or -1. */
  selected: number;
  /** Names this project at this address, for what the browser remembers. */
  storageScope: string;
  /** What the map calls a cluster. */
  groveName(cluster: string): string;
  isFoundational(group: Group, nodes: Node[]): boolean;
}

export interface ViewActions {
  /** Closing the story returns the keyboard to the opener, or else to the map. */
  openNode(index: number, opener?: HTMLElement): void;
  /** Closes the story panel. */
  closeNode(): void;
  filterLifecycle(group: string, pressed: HTMLButtonElement): void;
  filterQuestions(): void;
  openGroup(id: string, opener: HTMLElement): void;
}
