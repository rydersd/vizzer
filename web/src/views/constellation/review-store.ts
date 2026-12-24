export type ReviewOutcome = "pass" | "fail" | "blocked" | "skipped";

export interface ReviewEvent {
  eventId: string;
  revision: number;
  verdict: string;
  actor: { kind: string; id: string };
  recordedAt: string;
  note?: string;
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
  definitionOfDone: string[];
  steps: Array<{ id: string; instruction: string; expected: string; mode: string }>;
  launchSteps?: string[];
  latest: { agent?: ReviewEvent; owner?: ReviewEvent };
}

export interface ReviewPlan {
  id: string;
  title: string;
  description?: string;
  revision: number;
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
  outcomes: Record<string, string>;
  note: string;
}

interface ReviewState {
  context: ReviewContext | null;
  error: string;
  drafts: Map<string, ReviewDraft>;
  receipts: Map<string, string>;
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

export function reviewKey(planId: string, rowId: string) {
  return `${planId}/${rowId}`;
}

export function reviewState() {
  return state;
}

export function subscribeReviewStore(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateReviewDraft(key: string, change: Partial<ReviewDraft>) {
  const prior = state.drafts.get(key) || { outcomes: {}, note: "" };
  const drafts = new Map(state.drafts);
  drafts.set(key, { ...prior, ...change });
  publish({ ...state, drafts });
}

export function setReviewReceipt(key: string, receipt: string | undefined) {
  const receipts = new Map(state.receipts);
  if (receipt === undefined) receipts.delete(key);
  else receipts.set(key, receipt);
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

export function finishReviewSend(key: string, receipt: string) {
  const receipts = new Map(state.receipts);
  receipts.set(key, receipt);
  const sending = new Set(state.sending);
  sending.delete(key);
  publish({ ...state, receipts, sending });
}

export function saveReviewReceipt(key: string, receipt: string) {
  const drafts = new Map(state.drafts);
  drafts.delete(key);
  const receipts = new Map(state.receipts);
  receipts.set(key, receipt);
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

declare const RENDER_ID: string;

export async function loadReviewContext() {
  try {
    const response = await fetch("/api/reviews", { cache: "no-store" });
    const body = await response.json() as ReviewContext & { error?: string };
    if (response.status === 404) {
      publish({ ...state, context: null, error: "Reviews are disabled for this project." });
    } else if (!response.ok) {
      throw new Error(body.error || "reviews unavailable");
    } else if (body.renderId !== RENDER_ID) {
      throw new Error(`Vizzer server is out of date (${body.renderId || "unknown"} vs ${RENDER_ID}). Restart vizzer serve.`);
    } else {
      publish({ ...state, context: body, error: "" });
    }
  } catch (error) {
    publish({ ...state, context: null, error: errorMessage(error) });
  }
}

export function reviewVerdict(outcomes: string[]) {
  if (outcomes.includes("fail")) return "fail";
  if (outcomes.includes("blocked")) return "blocked";
  if (outcomes.includes("skipped")) return "skipped";
  return "pass";
}
