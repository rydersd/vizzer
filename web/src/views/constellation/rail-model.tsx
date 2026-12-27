export interface RankModel {
  kind: "ranked" | "shipped" | "deferred" | "unranked";
  label: string;
  title: string;
  ariaLabel?: string;
}

export interface MeterModel {
  key: string;
  label: string;
  kind: string;
  foundational: boolean;
  foundationRemaining: number;
  count: string;
  shippedWidth: string;
  bugsWidth: string;
  ariaLabel: string;
  signals: string;
  rank?: RankModel;
}

export interface StoryRowModel {
  id: string;
  index: number;
  title: string;
  wrapped: boolean;
  checkbox: boolean;
  checked: boolean;
  disabled: boolean;
  filtered: boolean;
  context: boolean;
  menu: boolean;
  rank?: RankModel;
}

export interface GroupModel {
  id: string;
  capability: string;
  railId?: string;
  depth: number;
  details: boolean;
  open: boolean;
  context: boolean;
  meter: MeterModel;
  all?: MeterModel;
  selected: boolean;
  children: Array<GroupModel | StoryRowModel>;
}

export interface CapabilityModel {
  id: string;
  groupId?: string;
  railId: string;
  open: boolean;
  context: boolean;
  meter: MeterModel;
  feedback: string;
  all: MeterModel;
  selected: boolean;
  children: Array<GroupModel | StoryRowModel>;
}

export interface AreaMeterModel {
  id: string;
  selected: boolean;
  meter: MeterModel;
}

export interface RailModel {
  controls?: {
    mode: "priority" | "default";
    showSort: boolean;
    showSelectAll: boolean;
    rankRule: string;
  };
  areas?: {
    active: string;
    definitions: Array<{ id: string; title: string }>;
    meters: AreaMeterModel[];
  };
  hierarchy?: {
    heading: string;
    capabilities: CapabilityModel[];
  };
  planningAreas: Array<{ id: string; title: string }>;
}

export interface RailActions {
  sort(value: string): void;
  selectAll(): void;
  chooseAreaMode(id: string): void;
  chooseArea(id: string): void;
  chooseHierarchy(capability: string, groupId?: string): void;
  openCapability(capability: string, groupId?: string): boolean;
  openGroup(capability: string, groupId: string): boolean;
  disclosure(id: string, open: boolean): void;
  openStory(index: number): void;
  checkStory(id: string, checked: boolean, shift: boolean): void;
  openMenu(id: string, x: number, y: number): void;
  openPlanningArea(id: string): void;
}

export interface RailMenuModel {
  label: string;
  text: string;
  left: string;
  top: string;
}

export interface RailMenuActions {
  push(): void;
}

export interface BulkPlanModel {
  ariaLabel: string;
  busy: boolean;
  bottom: string;
  title: string;
  actions: Array<{ id: string; label: string; selected: boolean; disabled: boolean }>;
  rationale: string;
  applyLabel: string;
  applyDisabled: boolean;
  readOnly: boolean;
  error: string;
  retry: boolean;
  busyText: string;
  summary?: { eligible: number; unchanged: number; rejected: number };
  rejected: Array<{ title: string; reason: string }>;
}

export interface BulkPlanActions {
  clear(): void;
  choose(id: string): void;
  input(value: string): void;
  apply(): void;
  retry(): void;
}

export interface FocusExitModel {
  text: string;
  shown: boolean;
}

export interface FocusExitActions {
  exit(): void;
}
