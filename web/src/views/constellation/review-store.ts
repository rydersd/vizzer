export type ReviewOutcome = "pass" | "fail" | "blocked" | "skipped";

export interface ReviewEvent {
  eventId: string;
  revision: number;
  verdict: string;
  actor: { kind: string; id: string };
  recordedAt: string;
  note?: string;
  build?: number;
  commit?: string;
  target?: string;
  stepResults: Array<{ stepId: string; outcome: string; observation?: string }>;
  evidence?: ReviewEvidence[];
}

export interface ReviewEvidence {
  kind: string;
  available?: boolean | null;
  error?: string;
  url: string;
  caption?: string;
  width?: number;
  height?: number;
  requirementId?: string;
  capture?: { adapter: string; redaction: string };
}

export interface ReviewRow {
  id: string;
  title: string;
  source: { itemId: string };
  runCount: number;
  description?: string;
  setup?: string;
  machineCheck?: string;
  definitionOfDone: string[];
  steps: Array<{ id: string; instruction: string; expected: string; mode: string }>;
  launchSteps?: string[];
  latest: { agent?: ReviewEvent; owner?: ReviewEvent };
  latestByTarget?: Record<string, { agent?: ReviewEvent; owner?: ReviewEvent }>;
}

export function reviewAwaitsOwner(row: ReviewRow) {
  return (row.latestByTarget ? Object.values(row.latestByTarget) : [row.latest]).some(({ agent, owner }) =>
    Boolean(agent && !(owner && owner.revision > agent.revision)));
}

export interface ReviewPlan {
  id: string;
  title: string;
  description?: string;
  revision: number;
  mainJobs?: boolean;
  fingerprint: string;
  rows: ReviewRow[];
}

export interface ReviewContext {
  renderId: string;
  csrfToken: string;
  warnings?: Array<{ file: string; error: string }>;
  plans?: ReviewPlan[];
}

export interface ReviewDraft {
  /** The plan and agent run the outcomes were chosen against. */
  basis: string;
  outcomes: Record<string, string>;
  note: string;
}

interface ReviewState {
  context: ReviewContext | null;
  error: string;
  drafts: Map<string, ReviewDraft>;
  /** What happened to a row's review, and the plan and run it was about. */
  receipts: Map<string, { basis: string; text: string }>;
  sending: Set<string>;
  launches: Map<string, string>;
}

type Listener = () => void;

let state: ReviewState = {
  context: null,
  error: "",
  drafts: new Map(),
  receipts: new Map(),
  sending: new Set(),
  launches: new Map(),
};
const listeners = new Set<Listener>();

function publish(next: ReviewState) {
  state = next;
  for (const listener of listeners) listener();
}

export function reviewKey(planId: string, rowId: string, target?: string) {
  return `${planId}/${rowId}${target ? `/${target}` : ""}`;
}

export function reviewState() {
  return state;
}

export function subscribeReviewStore(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The draft for a row as it is now. Outcomes chosen against another plan or
 * agent run are withdrawn, because they would approve something not looked at;
 * the owner's words stay.
 */
export function reviewDraft(plan: ReviewPlan, row: ReviewRow): { draft: ReviewDraft; withdrawn: boolean } {
  const basis = `${plan.fingerprint}/${row.latest.agent?.eventId || ""}`;
  const saved = state.drafts.get(reviewKey(plan.id, row.id, row.latest.agent?.target));
  if (!saved) return { draft: { basis, outcomes: {}, note: "" }, withdrawn: false };
  if (saved.basis === basis) return { draft: saved, withdrawn: false };
  return {
    draft: { basis, outcomes: {}, note: saved.note },
    withdrawn: Object.values(saved.outcomes).some(Boolean),
  };
}

export function saveReviewDraft(key: string, draft: ReviewDraft) {
  const drafts = new Map(state.drafts);
  drafts.set(key, draft);
  publish({ ...state, drafts });
}

export function setReviewReceipt(key: string, basis: string, text: string) {
  const receipts = new Map(state.receipts);
  receipts.set(key, { basis, text });
  publish({ ...state, receipts });
}

export function startReviewSend(key: string) {
  if (state.sending.has(key)) return false;
  const receipts = new Map(state.receipts);
  receipts.delete(key);
  const sending = new Set(state.sending);
  sending.add(key);
  publish({ ...state, receipts, sending });
  return true;
}

export function finishReviewSend(key: string, basis: string, text: string) {
  const receipts = new Map(state.receipts);
  receipts.set(key, { basis, text });
  const sending = new Set(state.sending);
  sending.delete(key);
  publish({ ...state, receipts, sending });
}

export function saveReviewReceipt(key: string, basis: string, text: string) {
  const drafts = new Map(state.drafts);
  drafts.delete(key);
  const receipts = new Map(state.receipts);
  receipts.set(key, { basis, text });
  const sending = new Set(state.sending);
  sending.delete(key);
  publish({ ...state, drafts, receipts, sending });
}

export function setReviewLaunch(key: string, message: string | undefined) {
  const launches = new Map(state.launches);
  if (message === undefined) launches.delete(key);
  else launches.set(key, message);
  publish({ ...state, launches });
}

export function errorMessage(error: unknown) {
  const message = typeof error === "object" && error !== null && "message" in error
    ? (error as { message?: unknown }).message
    : undefined;
  return message ? String(message) : String(error);
}

/** The page writes this before the bundles. The names inside the engine bundle are private. */
declare const DATA: { renderId?: string };

let latestLoad = 0;

let reviewIds = "", asked = false, off = false, waiting = 0;
/** Quiet: a background refresh. It keeps what is shown when the service does not answer. */
export async function loadReviewContext({ quiet = false } = {}) {
  // A slow reply must not replace a newer one: its token may be out of date.
  // A background refresh never replaces a reply that somebody is waiting for.
  if (quiet && waiting) return;
  const load = quiet ? latestLoad : ++latestLoad;
  asked = true;
  if (!quiet) waiting += 1;
  const publishLatest = (change: Pick<ReviewState, "context" | "error">) => {
    if (load === latestLoad) {
      publish({ ...state, ...change });
      const ids = change.context?.plans?.flatMap(plan => plan.rows.filter(reviewAwaitsOwner).map(row => row.source.itemId)) || [];
      if (ids.join("\n") !== reviewIds) {
        reviewIds = ids.join("\n");
        window.dispatchEvent(new CustomEvent("vizzer-review-stories", { detail: ids }));
      }
    }
  };
  try {
    const response = await fetch("/api/reviews", { cache: "no-store" });
    const body = await response.json() as ReviewContext & { error?: string };
    off = response.status === 404;
    if (off) {
      publishLatest({ context: null, error: "Reviews are disabled for this project." });
    } else if (!response.ok) {
      throw new Error(body.error || "reviews unavailable");
    } else if (body.renderId !== (DATA.renderId || "")) {
      throw new Error(`Vizzer server is out of date (${body.renderId || "unknown"} vs ${DATA.renderId || "unknown"}). Restart vizzer serve.`);
    } else {
      publishLatest({ context: body, error: "" });
    }
  } catch (error) {
    if (!quiet) publishLatest({ context: null, error: errorMessage(error) });
  } finally {
    if (!quiet) waiting -= 1;
  }
}

/** Reviews recorded by an agent or in another window; a project without reviews is not asked again. */
export async function refreshReviewContext() {
  if (asked && !off && !document.hidden) await loadReviewContext({ quiet: true });
}

export function reviewVerdict(outcomes: string[]) {
  if (outcomes.includes("fail")) return "fail";
  if (outcomes.includes("blocked")) return "blocked";
  if (outcomes.includes("skipped")) return "skipped";
  return "pass";
}
