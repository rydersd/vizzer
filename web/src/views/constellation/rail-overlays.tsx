import { createPortal } from "react-dom";

import type {
  BulkPlanActions, BulkPlanModel, FocusExitActions, FocusExitModel, RailMenuActions, RailMenuModel,
} from "./rail-model";

export function RailMenu({ model, actions }: { model: RailMenuModel | null; actions: RailMenuActions }) {
  if (!model) return null;
  return createPortal(<div id="railmenu" className="railmenu" role="menu" aria-label={model.label}
    style={{ left: model.left, top: model.top }}>
    <button type="button" role="menuitem" onClick={() => actions.push()}>{model.text}</button>
  </div>, document.body);
}

function BulkResult({ model, actions }: { model: BulkPlanModel; actions: BulkPlanActions }) {
  return <div data-bulk-result="">
    {model.readOnly ? <div className="planresult">Read-only file. Run <b>vizzer serve</b> to change the planning order.</div> : null}
    {model.error ? <><div className="planresult" role="alert">{model.error}</div>
      {model.retry ? <button type="button" data-bulk-retry="" onClick={() => actions.retry()}>Retry rank refresh</button> : null}</> : null}
    {!model.error && model.busyText ? <div className="planresult" aria-live="polite">{model.busyText}</div> : null}
    {!model.error && !model.busyText && model.summary ? <>
      <div className="planresult" aria-live="polite">eligible {model.summary.eligible} · unchanged {model.summary.unchanged} · rejected {model.summary.rejected}</div>
      {model.rejected.length ? <ul className="planrejected">{model.rejected.map((entry, index) => <li key={`${entry.title}:${index}`}>{entry.title}: {entry.reason}</li>)}</ul> : null}
    </> : null}
  </div>;
}

export function BulkPlan({ model, actions }: { model: BulkPlanModel | null; actions: BulkPlanActions }) {
  if (!model) return null;
  return createPortal(<section id="bulkplan" className="bulkplan" role="dialog" aria-modal="false"
    aria-label={model.ariaLabel} aria-busy={model.busy} style={{ bottom: model.bottom || undefined }}>
    <header><strong data-bulk-count="">{model.title}</strong><button type="button" data-bulk-close="" aria-label="Clear bulk selection" onClick={() => actions.clear()}>Clear</button></header>
    <div className="planbuttons" role="group" aria-label="Bulk planning action">
      {model.actions.map((action) => <button key={action.id} type="button" data-bulk-action={action.id}
        className={action.selected ? "on" : ""} aria-pressed={action.selected} aria-disabled={action.disabled}
        onClick={() => actions.choose(action.id)}>{action.label}</button>)}
    </div>
    <label htmlFor="bulkreason">Rationale</label><textarea id="bulkreason" value={model.rationale}
      onChange={(event) => actions.input(event.currentTarget.value)} />
    <div className="bulkactions"><button type="button" className="primary" data-bulk-apply=""
      disabled={model.applyDisabled} onClick={() => actions.apply()}>{model.applyLabel}</button></div>
    <BulkResult model={model} actions={actions} />
  </section>, document.body);
}

export function FocusExit({ model, actions }: { model: FocusExitModel | null; actions: FocusExitActions }) {
  if (!model) return null;
  return createPortal(<button type="button" id="focusexit" className={`flycap${model.shown ? " show" : ""}`}
    aria-hidden={!model.shown} onClick={() => actions.exit()}>{model.text}</button>, document.body);
}
