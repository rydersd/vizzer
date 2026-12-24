import type { FormEvent } from "react";

import { usePanelActions } from "./panel";
import { Markdown } from "./panel-markdown";
import type { HistoryPanelModel, PanelActions } from "./panel-model";

export function HistoryIdentity({ model }: { model: HistoryPanelModel }) {
  return <>
    <h2>{model.title}</h2>
    <p className="historymeta">Session history · previous {model.window}</p>
  </>;
}

function SessionInfo({ session, actions }: { session: any; actions: PanelActions }) {
  return <>
    <p className="historymeta">{session.provider} · {session.model}<br />{session.id}</p>
    <p><b>Recorded worktree</b><br />{session.cwd}</p><p><b>Recorded branch</b><br />{session.branch}</p>
    <p>{session.updates} public updates · {session.actions} tool invocations<br />{session.span} observed span, including gaps.</p>
    <p className="historymeta">Last record {session.last}. This is not measured working time.</p>
    <div id="historydrawercontrols"><button data-hlog={session.id} onClick={() => actions.log(session.id)}>Open work log</button><button data-hsession={session.id} onClick={() => actions.session(session.id, null)}>Recent progress</button></div>
  </>;
}

export function HistoryBody({ model: { body: model } }: { model: HistoryPanelModel }) {
  const actions = usePanelActions();
  if (model.kind === "list") return <><p>Select a session to isolate its snail trail, or open its log below. A session without an explicit Story reference has a log but no invented map position.</p>{model.sessions.map((session: any) => <button key={session.id} className="historyevent" data-hsession={session.id} onClick={() => actions.session(session.id, null)}>{session.provider} · {session.title}<small>{session.id}</small></button>)}</>;
  if (model.kind === "session") return <>
    {model.filter ? <div className="historyfilterbar" role="region" aria-label="Work progress filters"><h3>{model.heading}</h3><label>Activity <select id="historykind" value={model.activity} onChange={event => actions.activity(event.currentTarget.value)}><option value="progress">Progress and explanations</option><option value="guidance">User / team guidance</option><option value="action">Tool invocations</option><option value="">All activity</option></select></label></div> : null}
    <SessionInfo session={model.session} actions={actions} />
    {model.loading ? <p>Loading recorded progress…</p> : null}{model.error ? <p>{model.error}</p> : null}
    {model.totalText ? <p className="historymeta">{model.totalText}</p> : null}
    {model.events?.map((event: any) => <button key={event.id} className="historyevent" data-hevent={event.id} onClick={() => actions.event(event.id)}><small>{event.date} · {event.kind}</small><span className="excerpt">{event.excerpt}</span></button>)}
    {model.older ? <button id="historyolder" onClick={actions.older}>Load older records</button> : null}
  </>;
  if (model.kind === "event") return <>
    <h3>{model.date} · {model.eventKind}</h3><Markdown html={model.insights} className="storymd historyinsights" />
    <details className="historyoriginal"><summary>Original recorded message</summary><Markdown html={model.original} className="storymd" /></details>
    <p className="historymeta">Extractive grouping may miss nuance; the original record is preserved. No private reasoning is inferred.<br />Event {model.id}<br />{model.sourceName} · record {model.line}</p>
    <SessionInfo session={model.session} actions={actions} />
  </>;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    actions.filters({
      kind: form.querySelector<HTMLSelectElement>("#historylogkind")?.value || "",
      tool: form.querySelector<HTMLSelectElement>("#historylogtool")?.value || "",
      q: form.querySelector<HTMLInputElement>("#historylogsearch")?.value || "",
    });
  };
  return <>
    <button data-hsession={model.session.id} onClick={() => actions.session(model.session.id, null)}>Back to session</button><h3>Work log</h3>
    <form key={model.filterKey} id="historylogfilters" className="historyfilterbar" aria-label="Work log filters" onSubmit={submit}>
      <label>Activity <select id="historylogkind" defaultValue={model.filters.kind} onChange={event => event.currentTarget.form?.requestSubmit()}><option value="">All activity</option><option value="progress">Progress</option><option value="guidance">User / team guidance</option><option value="action">Tool invocations</option></select></label>
      <label>Tool <select id="historylogtool" defaultValue={model.filters.tool} onChange={event => event.currentTarget.form?.requestSubmit()}><option value="">All tools</option><option value="@exec">Invoked exec (all variants)</option>{model.tools.map((tool: string) => <option key={tool} value={tool}>{tool}</option>)}</select></label>
      <label>Search public log <input id="historylogsearch" type="search" maxLength={200} defaultValue={model.filters.q} /></label><button type="submit">Apply filters</button><button id="historylogclear" type="button" onClick={actions.clearFilters}>Clear filters</button>
    </form>
    <p className="historymeta">{model.summary}<br />{model.path}<br />Tool names only; command arguments and output are not collected.</p>
    <Markdown html={model.markdown} className="storymd historylog" />
    {model.newer ? <button id="historylognewer" onClick={actions.newer}>Newer records</button> : null}{model.older ? <button id="historylogolder" onClick={actions.logOlder}>Older records</button> : null}
  </>;
}
