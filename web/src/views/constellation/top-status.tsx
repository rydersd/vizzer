import { memo } from "react";

export function TextRegion({ model }: { model: any }) {
  return <>{model?.text ?? ""}</>;
}

const Machine = memo(function Machine({ item }: { item: any }) {
  return <span className="cluster-machine">
    <b>{item.name}</b> · CPU {item.cpu} · MEM {item.memory}{item.gpu ? <> · GPU {item.gpu}</> : null}
    {item.state ? <> · <span className="cluster-state">{item.state}</span></> : null}
  </span>;
});

export function ClusterLoad({ model }: { model: any }) {
  if (!model) return null;
  if (model.message) return <span>{model.message}</span>;
  return <>
    {model.visible.map((item: any) => <Machine key={item.measureKey} item={item} />)}
    {model.measureCount ? <details><summary className="cluster-more">+{model.measureCount}</summary></details> : null}
    {model.hidden.length ? <details>
      <summary className="cluster-more">+{model.hidden.length}</summary>
      <div>{model.hidden.map((item: any) => <Machine key={item.measureKey} item={item} />)}</div>
    </details> : null}
  </>;
}

const QuestionRow = memo(function QuestionRow({ item, actions }: { item: any; actions: any }) {
  if (item.kind === "repaired") return <li><code>{item.id}</code> · {item.problems} <button type="button" data-attention-open={item.id} onClick={() => actions.open(item.id)}>Open</button></li>;
  return <li><code>{item.id}</code>{item.storyId ? <> · <code>{item.storyId}</code></> : null}<br /><strong>{item.reason}</strong>{item.prompt ? <><br />{item.prompt}</> : null}{item.options ? <><br />options: {item.options}</> : null}</li>;
});

export function QuestionAttention({ model, actions }: { model: any; actions: any }) {
  if (!model) return null;
  return <>
    <summary>{model.summary}</summary>
    <ul>{model.items.map((item: any) => <QuestionRow key={item.key} item={item} actions={actions} />)}</ul>
  </>;
}

export function DossierSliver({ model, actions }: { model: any; actions: any }) {
  if (!model) return null;
  return <><b title={model.title}>{model.title}</b>{model.navigation ? <span><button type="button" data-sliver-step={-1} tabIndex={-1} disabled={!model.navigation.previous} onClick={() => actions.step(-1)}>‹</button>{model.navigation.position + 1} of {model.navigation.total}<button type="button" data-sliver-step={1} tabIndex={-1} disabled={!model.navigation.next} onClick={() => actions.step(1)}>›</button></span> : null}</>;
}

export function NodeMenu({ model, actions }: { model: any; actions: any }) {
  if (!model) return null;
  return <><strong aria-hidden="true">{model.title}</strong>{model.items.map((item: any, index: number) => <button key={item.key} type="button" role="menuitem" disabled={item.disabled} onClick={() => actions.choose(index)}>{item.label}</button>)}</>;
}
