export type PlainRecord = Record<string, any>;

export interface MarkdownModel {
  html: string;
  className?: string;
  as?: "div" | "section" | "dd";
}

export interface PanelIdentityModel {
  title: string;
  summary?: string;
  location?: PlainRecord;
  navigator?: PlainRecord | null;
  pills?: PlainRecord[];
  navigationHint?: PlainRecord;
}

export interface StoryPanelModel {
  kind: "story";
  key: string;
  index: number;
  node: PlainRecord;
  identity: PanelIdentityModel;
  insight: PlainRecord;
  journeys: PlainRecord[];
  createTest?: PlainRecord | null;
  testReviews: PlainRecord[];
  facts: PlainRecord[];
  blocker?: PlainRecord | null;
  work: PlainRecord[];
  questions: PlainRecord[];
  decisions: PlainRecord[];
  historicalQuestions: PlainRecord[];
  planning?: PlainRecord | null;
  deepLink?: string;
  sections: PlainRecord[];
  links: PlainRecord[];
  dependencies: PlainRecord[];
  /** Stories a mark at the map's edge stands for, once it is opened. */
  linkList: PlainRecord[];
  reference: boolean;
  fullStory: boolean;
  footer?: PlainRecord | null;
}

export interface GroupPanelModel {
  kind: "group";
  key: string;
  identity: PanelIdentityModel;
  remaining: number;
  shipped: number;
  total: number;
  progress: PlainRecord;
  stuck: PlainRecord[];
  purpose: MarkdownModel;
  plans: MarkdownModel;
  source?: PlainRecord | null;
}

export interface AreaPanelModel {
  kind: "area";
  key: string;
  id: string;
  loading?: boolean;
  error?: string;
  identity: PanelIdentityModel;
  purpose?: MarkdownModel;
  plans?: MarkdownModel;
  storageNote?: string;
  messages?: PlainRecord[];
  pending?: number;
  draft?: string;
  busy?: boolean;
  status?: string;
}

/** The recorded work of one session, or the list of sessions. */
export interface HistoryPanelModel {
  kind: "history";
  key: string;
  title: string;
  window: string;
  body: any;
}

export interface ChecksPanelModel {
  kind: "checks";
  key: string;
  commit?: string;
}

export type PanelModel = StoryPanelModel | GroupPanelModel | AreaPanelModel | HistoryPanelModel | ChecksPanelModel;

export interface PanelActions {
  [name: string]: (...args: any[]) => any;
}
