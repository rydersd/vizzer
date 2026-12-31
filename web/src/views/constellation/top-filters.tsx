import { memo, type PointerEvent } from "react";

type Actions = Record<string, (...args: any[]) => void>;

export function Meter({ model }: { model: any }) {
  return <><div id="meterbar" role="progressbar" aria-label={`Delivery progress: ${model.completion}%`} aria-valuenow={model.completion} aria-valuemin={0} aria-valuemax={100} title={[`${model.completion}% complete`, model.shipped, model.defects].filter(Boolean).join(" · ")}><i id="meterfill" style={{ width: `${model.completionPrecise}%` }} /></div>
    <div id="meterlab"><span id="shippedcount">{model.shipped}</span>{model.defects ? <> · <span id="defectcount" className="defectcount">{model.defects}</span></> : null}</div></>;
}
export function Counters({ model, actions }: { model: any; actions: Actions }) {
  return <>{model.items.map((item: any) => <button key={item.key} type="button" id={item.key === "questions" ? "questionfilter" : `${item.key}filter`} className={`counter ${item.key === "questions" ? "questioncount" : ""}${item.on ? " on" : ""}`} aria-pressed={item.on} aria-controls="cv" disabled={item.disabled} title={item.title} aria-label={item.ariaLabel} onClick={() => actions.toggle(item.key)}>{item.label} <span>{item.count}</span></button>)}</>;
}

export function Search({ model, actions }: { model: any; actions: Actions }) {
  return <>
    <label className="sr-only" htmlFor="searchinput">Search work items</label>
    <input id="searchinput" type="search" aria-label="Search work items" aria-controls="cv" aria-describedby="searchcount" placeholder="search stories" autoComplete="off" spellCheck={false} value={model.value} onChange={event => actions.search(event.currentTarget.value)} />
    <button id="searchclear" type="button" aria-label="Clear search" disabled={model.clearDisabled} onClick={actions.clearSearch}><XMark /></button>
    <output id="searchcount" htmlFor="searchinput" aria-live="polite">{model.count}</output>
  </>;
}

export function ViewEmpty({ model }: { model: any }) {
  return <>{model.text}</>;
}

function Separator() {
  return <span style={{ width: 1, alignSelf: "stretch", background: "var(--line)", margin: "0 4px" }} />;
}

function XMark() {
  return <svg className="symbol" aria-hidden="true"><use href="#sym-xmark" /></svg>;
}

const LifecycleChip = memo(function LifecycleChip({ item, actions }: { item: any; actions: Actions }) {
  const pointer = (name: string) => (event: PointerEvent<HTMLButtonElement>) => actions[name]("lifecycle", item.key, event.currentTarget, event.button);
  const dotStyle = item.key === "specced" ? { border: `1.5px solid var(--${item.key})` } : item.dot ? { background: `var(--${item.key})` } : undefined;
  return <button className={`chip${item.on ? " on" : ""}`} data-group={item.key} aria-pressed={item.on} title={item.title}
    onPointerDown={pointer("holdStart")} onPointerUp={pointer("holdEnd")} onPointerCancel={pointer("holdCancel")} onPointerLeave={pointer("holdEnd")} onClick={event => actions.toggle("lifecycle", item.key, event.currentTarget, event)}>
    <i style={dotStyle} />{item.label}
  </button>;
});

function HoldButton({ kind, item, actions }: { kind: string; item: any; actions: Actions }) {
  return <button className={item.on ? "on" : ""} aria-pressed={item.on} title={item.title}
    onPointerDown={event => actions.holdStart(kind, item.key, event.currentTarget, event.button)}
    onPointerUp={event => actions.holdEnd(kind, item.key, event.currentTarget, event.button)}
    onPointerCancel={event => actions.holdCancel(kind, item.key, event.currentTarget, event.button)}
    onPointerLeave={event => actions.holdEnd(kind, item.key, event.currentTarget, event.button)}
    onClick={event => actions.toggle(kind, item.key, event.currentTarget, event)}>{item.label}</button>;
}

export function FilterChips({ model, actions }: { model: any; actions: Actions }) {
  return <>
    {model.lifecycle.map((item: any) => <LifecycleChip key={item.key} item={item} actions={actions} />)}
    <Separator />
    <div className="seg">{model.releases.map((item: any) => <HoldButton key={item.key} kind="release" item={item} actions={actions} />)}</div>
    <button className="clearx" title="reset version filter" aria-label="reset version filter" onClick={actions.resetRelease}><XMark /></button>
    <Separator />
    <div className="seg" role="group" aria-label="Item role">
      {model.roles.map((item: any) => <button key={item.key} className={item.on ? "on" : ""} aria-pressed={item.on} onClick={event => actions.role(item.key, event.currentTarget)}>{item.label}</button>)}
    </div>
    <Separator />
    {model.sizes.map((item: any) => <button key={item.key} className={`chip${item.on ? " on" : ""}`} aria-pressed={item.on} onClick={() => actions.size(item.key)}>{item.label}</button>)}
    {model.splitCount > 0 ? <button className={`chip${model.splitOnly ? " on" : ""}`} aria-pressed={model.splitOnly} onClick={actions.split}>may need splitting ({model.splitCount})</button> : null}
    <small className="size-key">{model.hasSizes ? "Short dashed arc: size not recorded" : "sizes not recorded"}</small>
    <Separator />
    <div className="seg" role="group" aria-label="Graph lenses">
      {model.lenses.map((item: any) => <button key={item.key} className={item.on ? "on" : ""} aria-pressed={item.on} aria-label={`${item.label} lens`} onClick={() => actions.lens(item.key)}>{item.label}</button>)}
    </div>
    <button className="filters-reset" type="button" disabled={!model.changed} onClick={actions.resetAll}>Put all filters back</button>
  </>;
}
