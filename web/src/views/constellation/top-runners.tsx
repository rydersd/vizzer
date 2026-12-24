import { memo } from "react";

type Actions = Record<string, (...args: any[]) => void>;

const Runner = memo(function Runner({ item, actions }: { item: any; actions: Actions }) {
  return <button type="button" className={`runner ${item.state}`} data-runner-name={item.name}
    aria-describedby="runnercard" aria-label={item.accessibleLabel}
    onPointerEnter={event => actions.enter(event.currentTarget)}
    onPointerLeave={actions.leave} onFocus={event => actions.enter(event.currentTarget)}
    onBlur={actions.blur}>
    <span className="runnerdot" aria-hidden="true" />
    {item.indicator ? <span className="runnerlane">{item.indicator}</span> : null}
  </button>;
});

export function Runners({ model, actions }: { model: any; actions: Actions }) {
  if (!model) return null;
  if (model.kind === "static") return <span className="runnersnote">runners · live view only</span>;
  if (model.kind === "loading") return <span className="runnersnote" role="status">runners…</span>;
  if (model.kind === "unavailable") return <span className="runnersunavailable" title={model.error}>runners unavailable</span>;
  return <>{model.items.map((item: any) => <Runner key={item.name} item={item} actions={actions} />)}</>;
}

export function RunnerCard({ model }: { model: any; actions: Actions }) {
  if (!model) return null;
  return <>
    <b>{model.name}</b>
    <span className={`runnerstate ${model.state}`}>{model.stateText}</span>
    {model.poolNote ? <small>{model.poolNote}</small> : null}
    <small>Labels: {model.labels}</small>
    {model.job ? <>
      <span>{model.job.workflow}{model.job.workflow && model.job.name ? " · " : ""}{model.job.name}</span>
      <small>{model.job.reference}{model.job.elapsed ? <> · running {model.job.elapsed}</> : null}</small>
    </> : null}
    {model.jobError ? <small>{model.jobError}</small> : null}
    {model.offline ? <small>{model.offline}</small> : null}
    {model.stale ? <small>{model.stale}</small> : null}
  </>;
}
