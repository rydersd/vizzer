type Actions = Record<string, (...args: any[]) => void>;

export function HistoryDock({ model, actions }: { model: any; actions: Actions }) {
  return <>
    <header><strong>{model.title}</strong>
      <label>Provider <select id="historyprovider" value={model.provider} onChange={event => actions.provider(event.currentTarget.value)}>
        <option value="">Claude + Codex</option><option>Claude</option><option>Codex</option>
      </select></label>
      <label>Session <select id="historysession" value={model.session} onChange={event => actions.selectSession(event.currentTarget.value)}>
        <option value="">All sessions</option>{model.sessions.map((session: any) => <option key={session.id} value={session.id}>{session.label}</option>)}
      </select></label>
      <label className="historylength">Trail length <input id="historylength" type="range" min="1" max={model.maxHours}
        value={model.hours} step="1" aria-label="Trail length in hours" onInput={event => actions.hours(Number(event.currentTarget.value))} />
        <output id="historylengthvalue" htmlFor="historylength">{model.lengthLabel}</output></label>
      <button id="historyrefresh" type="button" onClick={actions.refresh}>Refresh</button><button id="historydetails" type="button" onClick={actions.details}>Work log</button>
    </header>
    <div id="historystatus" role="status">{model.status}</div>
    <div id="historylegend" aria-label="Colors by latest recorded session model" title="Latest recorded session model; per-event model switches are not inferred.">
      {model.legend.map((item: any) => <span key={item.model}><i style={{ background: item.color }} />{item.model}</span>)}
    </div>
  </>;
}

export function HistoryIsolation({ model, actions }: { model: any; actions: Actions }) {
  if (!model) return null;
  return <button id="historyall" type="button" disabled={model.disabled} onClick={actions.exit}>
    <span id="historyisolatedlabel">{model.label}</span><strong>Show all paths ×</strong>
  </button>;
}
