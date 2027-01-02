import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Empty, Head } from "./parts";
import {
  type ReviewContext,
  type ReviewEvent,
  type ReviewPlan,
  type ReviewRow,
  errorMessage,
  finishReviewSend,
  loadReviewContext,
  reviewAwaitsOwner,
  reviewDraft,
  reviewKey,
  reviewState,
  reviewVerdict,
  saveReviewDraft,
  saveReviewReceipt,
  setReviewLaunch,
  setReviewReceipt,
  startReviewSend,
  subscribeReviewStore,
} from "./review-store";

function reviewStatus(event: ReviewEvent | undefined) {
  return event ? `${event.verdict} · ${event.actor.kind} · ${event.recordedAt}` : "not run";
}

function reviewBuild(event: ReviewEvent) {
  const build = [event.build === undefined ? "" : `build ${event.build}`, event.commit ? `commit ${event.commit}` : ""].filter(Boolean).join(", ");
  return `${build || "build not recorded"}${event.target ? ` on ${event.target}` : ", with no recorded target"}`;
}

function ReviewEvidence({ event }: { event: ReviewEvent }) {
  if (!event.evidence?.length) return <p className="reviewempty">No evidence attached.</p>;
  return <div className="reviewevidence">{event.evidence.map((item, index) => {
    if (!item.available) return <div className="reviewmissing" key={index}>{item.error || "Evidence is unavailable."}</div>;
    if (item.kind === "screenshot") return <figure key={index}><a className="reviewevidencelink" href={item.url}
      target="_blank" rel="noopener" title="Open evidence at actual size"><img src={item.url} alt={item.caption || "Captured done state"} /></a>
      <figcaption>{item.caption || item.requirementId}{item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
        {item.capture ? ` · ${item.capture.adapter} · redaction ${item.capture.redaction}` : ""} · open for actual size
        {item.available === null ? " · check on open" : ""}</figcaption></figure>;
    return <a href={item.url} target="_blank" rel="noopener" key={index}>{item.caption || item.requirementId} · {item.kind}</a>;
  })}</div>;
}

function ReviewRun({ event, label }: { event: ReviewEvent | undefined; label: string }) {
  if (!event) return <section className="reviewrun empty"><h4>{label}</h4><p>Not recorded.</p></section>;
  return <section className={`reviewrun ${event.verdict}`}><h4>{label} <span>{reviewStatus(event)}</span></h4>
    <p className="reviewbuild">This run is for {reviewBuild(event)}.</p>
    <ol>{event.stepResults.map((result, index) => <li key={index}><b>{result.outcome}</b>
      {result.observation ? ` · ${result.observation}` : null}</li>)}</ol>
    <ReviewEvidence event={event} />{event.note ? <p className="reviewnote">{event.note}</p> : null}
  </section>;
}

function launchKey(plan: ReviewPlan, row: ReviewRow, stepId: string) {
  return `${plan.id}/${row.id}/${stepId}`;
}

function ReviewLaunch({ context, plan, row, stepId }: {
  context: ReviewContext;
  plan: ReviewPlan;
  row: ReviewRow;
  stepId: string;
}) {
  const state = useSyncExternalStore(subscribeReviewStore, reviewState, reviewState);
  const key = launchKey(plan, row, stepId);
  const message = state.launches.get(key) || "";
  const opening = message === "Opening a copy…";
  const open = async () => {
    if (opening) return;
    setReviewLaunch(key, "Opening a copy…");
    try {
      const response = await fetch("/api/reviews/launch", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": context.csrfToken },
        body: JSON.stringify({ planId: plan.id, rowId: row.id, stepId, planFingerprint: plan.fingerprint }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "the app did not open");
      setReviewLaunch(key, `${body.state === "open" ? "Opened" : "Sent to the app"}${body.copy
        ? `${body.state === "open" ? " a copy" : ""}: ${body.copy}` : ""}${body.build
        ? ` · build ${body.build.id} from ${body.build.branch}${body.build.reason ? ` (${body.build.reason})` : ""}` : ""}${body.stagedRecord
        ? ` · the release guide was not updated (${body.stagedRecord})` : ""}`);
    } catch (error) {
      setReviewLaunch(key, `Not opened: ${errorMessage(error)}`);
    }
  };
  return <span className="reviewlaunch"><button type="button" data-launch-plan={plan.id} data-launch-row={row.id}
    data-launch-step={stepId} disabled={opening} onClick={open}>Open for review</button><output aria-live="polite"
    className={message && !opening && !message.startsWith("Not opened:") ? "saved" : undefined}>{message}</output></span>;
}

function ReviewOwnerForm({ context, plan, row }: { context: ReviewContext; plan: ReviewPlan; row: ReviewRow }) {
  const state = useSyncExternalStore(subscribeReviewStore, reviewState, reviewState);
  const key = reviewKey(plan.id, row.id, row.latest.agent?.target);
  const { draft, withdrawn } = reviewDraft(plan, row);
  const sending = state.sending.has(key);
  const saved = state.receipts.get(key);
  let receipt = saved?.basis === draft.basis ? saved.text : "";
  if (withdrawn) receipt = "The plan or the agent run changed. Check the steps and choose the outcomes again.";
  if (sending) receipt = "Recording…";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const outcomes = row.steps.map((step) => draft.outcomes[step.id] || "");
    if (outcomes.some((value) => !value)) {
      setReviewReceipt(key, draft.basis, "Choose an outcome for every step.");
      return;
    }
    if (!startReviewSend(key)) return;
    const now = new Date();
    const reviewEvent = {
      eventId: `owner-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      recordedAt: now.toISOString(),
      actor: { kind: "owner", id: "project-owner" },
      planId: plan.id,
      rowId: row.id,
      planFingerprint: plan.fingerprint,
      basedOnAgentEventId: row.latest.agent!.eventId,
      stepResults: row.steps.map((step, index) => ({ stepId: step.id, outcome: outcomes[index] })),
      evidence: [],
      verdict: reviewVerdict(outcomes),
    } as Record<string, unknown>;
    if (draft.note.trim()) reviewEvent.note = draft.note.trim();
    try {
      const response = await fetch("/api/reviews/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": context.csrfToken },
        body: JSON.stringify({ expectedRevision: plan.revision, event: reviewEvent }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "owner validation failed");
      saveReviewReceipt(key, draft.basis, `Recorded as revision ${body.revision}`);
      await loadReviewContext();
    } catch (error) {
      finishReviewSend(key, draft.basis, `Not saved: ${errorMessage(error)}`);
    }
  };
  return <form className="reviewowner" data-review-plan={plan.id} data-review-row={row.id} onSubmit={submit}>
    <h4>Your independent validation</h4>
    <p>Repeat the authored steps. This records a separate owner event; it does not edit or replace the agent run.</p>
    <p className="reviewbuild">You are judging {reviewBuild(row.latest.agent!)}.</p>
    <div className="reviewsteps">{row.steps.map((step, index) => <label className="reviewstep" key={step.id}><span><b>{index + 1}. {step.instruction}</b>
      <small>Expected · {step.expected}</small></span><select disabled={sending} data-review-step={step.id} aria-label={`Outcome for step ${index + 1}`}
      value={draft.outcomes[step.id] || ""} onChange={(event) => saveReviewDraft(key, {
        ...draft, outcomes: { ...draft.outcomes, [step.id]: event.currentTarget.value },
      })}><option value="">Choose outcome</option>{["pass", "fail", "blocked", "skipped"].map((value) => <option value={value} key={value}>{value}</option>)}</select></label>)}</div>
    <label className="reviewnotefield"><span>Review note (optional)</span><textarea disabled={sending} maxLength={2000} rows={2}
      placeholder="What differed, failed, or convinced you?" value={draft.note} onChange={(event) => saveReviewDraft(key, { ...draft, note: event.currentTarget.value })} /></label>
    <div className="reviewactions"><button type="submit" disabled={sending}>Record owner validation</button><output aria-live="polite"
      className={receipt.startsWith("Recorded as revision") ? "saved" : undefined}>{receipt}</output></div>
  </form>;
}

function ReviewRow({ context, plan, row: original, requestedTarget }: { context: ReviewContext; plan: ReviewPlan; row: ReviewRow; requestedTarget?: string }) {
  const [chosen, setChosen] = useState<string | undefined>(requestedTarget);
  const target = chosen ?? original.latest.agent?.target ?? original.latest.owner?.target ?? "";
  const runs = original.latestByTarget;
  const row = runs ? { ...original, latest: runs[target] ?? {}, latestByTarget: undefined } : original;
  const agent = row.latest.agent;
  const owner = row.latest.owner;
  const ownerCurrent = owner && !reviewAwaitsOwner(row);
  const before = agent?.actor.id !== "test-run" ? `agent ${agent?.verdict}` : row.machineCheck ? "no machine check" : "its tests passed";
  const summary = ownerCurrent ? `owner ${owner.verdict}` : agent ? `awaiting owner · ${before}` : "awaiting agent";
  const verdict = ownerCurrent ? owner.verdict : agent?.verdict || "pending";
  return <details className="reviewrow" data-review-plan={plan.id} data-review-row={row.id} open><summary><span><b>{row.title}</b>
    <small>{row.source.itemId} · {row.runCount} recorded run{row.runCount === 1 ? "" : "s"}</small></span><span className={`reviewverdict ${verdict}`}>{summary}</span></summary>
    {runs && Object.keys(runs).length > 1 && <label>Target <select value={target} onChange={event => setChosen(event.currentTarget.value)}>{Object.keys(runs).sort().map(name => <option key={name} value={name}>{name || "Build not recorded"}</option>)}</select></label>}
    {row.description ? <p>{row.description}</p> : null}{row.setup ? <p><b>Setup ·</b> {row.setup}</p> : null}
    {row.machineCheck && <p>No machine check. {row.machineCheck}</p>}
    <section className="reviewdod"><h4>Definition of Done</h4><ul>{row.definitionOfDone.map((value, index) => <li key={index}>{value}</li>)}</ul></section>
    <section className="reviewinstructions"><h4>Repeatable steps</h4><ol>{row.steps.map((step) => <li key={step.id}><b>{step.instruction}</b>
      <small>Expected · {step.expected}</small><em>{step.mode}</em>{context && row.launchSteps?.includes(step.id)
        ? <ReviewLaunch context={context} plan={plan} row={row} stepId={step.id} /> : null}</li>)}</ol></section>
    <div className="reviewruns"><ReviewRun event={agent} label="Agent run" /><ReviewRun event={owner} label="Latest owner run" /></div>
    {agent ? <ReviewOwnerForm context={context} plan={plan} row={row} /> : <p className="reviewawaiting">Owner validation opens after an agent records this row.</p>}
  </details>;
}

function reviewAddress() {
  if (typeof location === "undefined") return null;
  const params = new URLSearchParams(location.hash.split("?").slice(1).join("?"));
  const plan = params.get("plan") || "";
  const row = params.get("row") || "";
  return plan && row ? { plan, row, target: params.has("target") ? params.get("target")! : undefined, key: `${plan}/${row}/${params.get("target") ?? ""}` } : null;
}

export function Reviews({ served }: { served: boolean }) {
  const state = useSyncExternalStore(subscribeReviewStore, reviewState, reviewState);
  const address = reviewAddress();
  // The row an address names is shown once per visit, not on every redraw.
  const opened = useRef("");
  useEffect(() => {
    if (!address) opened.current = "";
    if (!state.context || !address || opened.current === address.key) return;
    const requested = [...document.querySelectorAll<HTMLDetailsElement>("#viewpanel details.reviewrow")].find((row) =>
      row.dataset.reviewPlan === address.plan && row.dataset.reviewRow === address.row);
    if (!requested) return;
    opened.current = address.key;
    requested.open = true;
    requested.scrollIntoView({ block: "start" });
  }, [address?.key, state.context]);

  const intro = <Head title="Reviews" copy="Agents show their work; owners repeat the same Definition-of-Done-derived steps and record an independent verdict. Agent pass is evidence, not approval." />;
  if (!served) return <>{intro}<Empty>Review validation is read-only from file. Run vizzer serve to load plans and record owner results.</Empty></>;
  if (state.error) return <>{intro}<div className="reviewerror">{state.error}</div></>;
  if (!state.context) return <>{intro}<Empty>Loading review authority…</Empty></>;
  const warnings = state.context.warnings?.length ? <div className="reviewerror"><b>Some review plans are unavailable.</b>
    {state.context.warnings.map((warning, index) => <div key={index}>{warning.file} · {warning.error}</div>)}</div> : null;
  if (!state.context.plans?.length) return <>{intro}{warnings}<Empty>No valid review plans are configured yet.</Empty></>;
  return <>{intro}{warnings}{state.context.plans.map((plan) => <section className="reviewplan" key={plan.id}><header><div>
    <h2>{plan.title}</h2>{plan.description ? <p>{plan.description}</p> : null}</div><small>r{plan.revision} · {plan.id}</small></header>
    {plan.rows.map((row) => {
      const target = address?.plan === plan.id && address.row === row.id ? address.target : undefined;
      return <ReviewRow context={state.context!} plan={plan} row={row} key={`${row.id}/${target ?? "default"}`} requestedTarget={target} />;
    })}</section>)}</>;
}
