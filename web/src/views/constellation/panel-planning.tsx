import type { PlainRecord } from "./panel-model";
import { usePanelActions } from "./panel";

function AcceptedSummary({ planning }: { planning: PlainRecord }) {
  return (
    <>
      {planning.acceptedCourse ? <span className="ownercourse">{planning.ownerLabel} {planning.acceptedCourse}</span> : null}
      {planning.impact ? <div className="planimpact">{planning.impact}</div> : null}
    </>
  );
}

export function Planning({ planning }: { planning?: PlainRecord | null }) {
  const actions = usePanelActions();
  if (!planning) return null;
  if (planning.mode === "static") {
    return (
      <div className="plancard">
        <h3>Planning · accepted r{planning.revision || 0}</h3>
        <AcceptedSummary planning={planning} />
        <div className="planresult">{planning.labels.length ? <>{planning.labels.join(" · ")}{"\n"}</> : null}Read-only file. Run <b>vizzer serve</b> to analyze or accept a course change.</div>
      </div>
    );
  }
  if (planning.mode === "error") return <div className="plancard"><h3>Planning</h3><div className="planresult">{planning.error}</div></div>;
  if (planning.mode === "loading") return <div className="plancard"><h3>Planning</h3><div className="planresult">Loading accepted course…</div></div>;
  return (
    <div className="plancard">
      <h3>Planning · accepted r{planning.revision}</h3>
      <AcceptedSummary planning={planning} />
      <div className="planbuttons">
        <button type="button" data-plan="promote" className={planning.promoted ? "on" : ""} onClick={() => actions.togglePlan("promote", planning.storyId)}>promote</button>
        <button type="button" data-plan="defer" className={planning.deferred ? "on" : ""} onClick={() => actions.togglePlan("defer", planning.storyId)}>{planning.deferred ? "release from backlog" : "defer"}</button>
        <button type="button" data-plan="first" className={planning.first ? "on" : ""} onClick={() => actions.takePlanFirst(planning.storyId)}>take first</button>
      </div>
      <label htmlFor="planreason">Rationale</label>
      <textarea id="planreason" placeholder="Why change course? What evidence changed?" value={planning.rationale} onChange={(event) => actions.updatePlanRationale(event.currentTarget.value)} />
      <button type="button" className="planaction" data-plan="analyze" disabled={planning.pending === "analyze"} onClick={() => void actions.analyzePlan()}>analyze tradeoffs</button>
      <button type="button" className="planaction primary" data-plan="apply" disabled={!planning.canApply || planning.pending === "apply"} onClick={() => void actions.applyPlan()}>accept course</button>
      <div className="planresult" aria-live="polite">{planning.result}</div>
    </div>
  );
}
