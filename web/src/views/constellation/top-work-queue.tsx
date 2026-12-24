import { memo } from "react";

const Person = memo(function Person({ person }: { person: any }) {
  return <li><b>{person.name}</b>{person.identity ? <small>{person.identity}</small> : null}</li>;
});

const WorkRow = memo(function WorkRow({ item, actions }: { item: any; actions: any }) {
  return <article className={`workqueue-row${item.queued ? " queued" : ""}`} data-workqueue-state={item.state}>
    <button type="button" data-workqueue-story={item.index} onClick={() => actions.open(item.index)}>{item.title}</button>
    {item.team ? <details className="workqueue-team">
      <summary><b>Team</b> · {item.team.length} members</summary>
      <ul>{item.team.map((person: any) => <Person key={person.key} person={person} />)}</ul>
    </details> : <span className="workqueue-agent"><b>{item.person.name}</b>{item.person.identity ? <small>{item.person.identity}</small> : null}</span>}
    <div className="workqueue-metrics">
      {item.elapsed ? <time dateTime={item.startedAt}>{item.elapsed}</time> : null}
      {item.tests ? <span>{item.tests}</span> : null}
      {item.progress ? <span>{item.progress}</span> : null}
    </div>
  </article>;
});

export function WorkQueue({ model, actions }: { model: any; actions: any }) {
  if (!model) return null;
  return <>
    <header><b>Active work</b><small>{model.items.length}</small></header>
    {model.items.map((item: any) => <WorkRow key={item.key} item={item} actions={actions} />)}
  </>;
}
