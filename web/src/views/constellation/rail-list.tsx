import { memo, type KeyboardEvent, type MouseEvent } from "react";

import { Meter, Rank } from "./rail-meter";
import type { CapabilityModel, GroupModel, RailActions, RailModel, StoryRowModel } from "./rail-model";

function MeterButton({ model, selected, className = "", ariaCurrent, onClick }: {
  model: import("./rail-model").MeterModel;
  selected: boolean;
  className?: string;
  ariaCurrent?: "true" | "location";
  onClick(): void;
}) {
  const classes = ["cap", className, selected ? "on" : ""].filter(Boolean).join(" ");
  return <button type="button" className={classes} aria-pressed={selected} aria-label={model.ariaLabel}
    aria-current={ariaCurrent} onClick={onClick}>
    <Meter model={model} />
  </button>;
}

function sameStory(before: { model: StoryRowModel; actions: RailActions }, after: { model: StoryRowModel; actions: RailActions }) {
  const a = before.model, b = after.model;
  return before.actions === after.actions
    && a.id === b.id && a.index === b.index && a.title === b.title
    && a.wrapped === b.wrapped && a.checkbox === b.checkbox
    && a.checked === b.checked && a.disabled === b.disabled
    && a.filtered === b.filtered && a.context === b.context && a.menu === b.menu
    && a.rank?.kind === b.rank?.kind && a.rank?.label === b.rank?.label
    && a.rank?.title === b.rank?.title && a.rank?.ariaLabel === b.rank?.ariaLabel;
}

const StoryRow = memo(function StoryRow({ model, actions }: { model: StoryRowModel; actions: RailActions }) {
  const story = <button type="button" className={`railstory${model.context ? " context" : ""}`}
    data-story-id={model.id} title={model.title} aria-label={`Open story: ${model.title}`}
    aria-current={model.context ? "true" : undefined} onClick={() => actions.openStory(model.index)}>{model.title}</button>;
  if (!model.wrapped) return story;
  const menu = (event: MouseEvent | KeyboardEvent) => {
    if (!model.menu) return;
    if ("key" in event && !(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
    event.preventDefault();
    if ("key" in event) {
      const box = event.currentTarget.getBoundingClientRect();
      actions.openMenu(model.id, box.left + 24, box.bottom);
    } else actions.openMenu(model.id, event.clientX, event.clientY);
  };
  return <div className={`railrow${model.filtered ? " filtered" : ""}`} data-story-id={model.id}
    onContextMenu={menu} onKeyDown={menu}>
    {model.checkbox ? <input type="checkbox" className="railcheck" aria-label={`Select story: ${model.title}`}
      checked={model.checked} disabled={model.disabled}
      onClick={(event) => actions.checkStory(model.id, event.currentTarget.checked, event.shiftKey)}
      onChange={() => {}} /> : null}
    {model.rank ? <Rank model={model.rank} /> : null}
    {story}
  </div>;
}, sameStory);

function Group({ model, actions }: { model: GroupModel; actions: RailActions }) {
  if (!model.details) {
    const classes = `railgroup-leaf${model.context ? " context" : ""}`;
    return <MeterButton model={model.meter} selected={model.selected} className={classes}
      ariaCurrent={model.context ? "location" : undefined}
      onClick={() => actions.chooseHierarchy(model.capability, model.id)} />;
  }
  return <details className="railgroup" data-rail-id={model.railId} open={model.open}
    onToggle={(event) => actions.disclosure(model.railId!, event.currentTarget.open)}>
    <summary className={model.context ? "context" : undefined} aria-current={model.context ? "location" : undefined}
      aria-label={model.meter.ariaLabel} onClick={(event) => {
        if (!actions.openGroup(model.capability, model.id)) event.preventDefault();
      }}><Meter model={model.meter} /></summary>
    <div className="railgroupbody" data-depth={String(model.depth)}>
      <MeterButton model={model.all!} selected={model.selected}
        onClick={() => actions.chooseHierarchy(model.capability, model.id)} />
      {model.children.map((child) => "children" in child
        ? <Group key={`group:${child.id}`} model={child} actions={actions} />
        : <StoryRow key={`story:${child.id}`} model={child} actions={actions} />)}
    </div>
  </details>;
}

function Capability({ model, actions }: { model: CapabilityModel; actions: RailActions }) {
  return <details className={`railcapability${model.context ? " context" : ""}`} data-rail-id={model.railId}
    open={model.open} onToggle={(event) => actions.disclosure(model.railId, event.currentTarget.open)}>
    <summary aria-label={model.meter.ariaLabel} onClick={(event) => {
      if (!actions.openCapability(model.id, model.groupId)) event.preventDefault();
    }}><Meter model={model.meter} />{model.feedback ? <span className="railfeedback">{model.feedback}</span> : null}</summary>
    <div className="railcapabilitybody">
      <MeterButton model={model.all} selected={model.selected} onClick={() => actions.chooseHierarchy(model.id)} />
      {model.children.map((child) => "children" in child
        ? <Group key={`group:${child.id}`} model={child} actions={actions} />
        : <StoryRow key={`story:${child.id}`} model={child} actions={actions} />)}
    </div>
  </details>;
}

export function Rail({ model, actions }: { model: RailModel; actions: RailActions }) {
  return <>
    {model.controls ? <div className="railprio">
      {model.controls.showSort ? <label>Sort <select className="railsort" aria-label="Sort the story list"
        title={model.controls.rankRule} value={model.controls.mode} onChange={(event) => actions.sort(event.currentTarget.value)}>
        <option value="priority">Priority</option><option value="default">Default order</option>
      </select></label> : null}
      {model.controls.showSelectAll ? <button type="button" className="railselectall" onClick={() => actions.selectAll()}>Select all visible</button> : null}
    </div> : null}
    {model.areas ? <>
      <h2 className="railhead">Areas</h2>
      <div className="seg railseg" role="group" aria-label="Area type">
        {model.areas.definitions.map((area) => <button key={area.id} className={model.areas!.active === area.id ? "on" : ""}
          aria-pressed={model.areas!.active === area.id} onClick={() => actions.chooseAreaMode(area.id)}>{area.title}</button>)}
      </div>
      {model.areas.meters.map((area) => <MeterButton key={area.id} model={area.meter} selected={area.selected}
        onClick={() => actions.chooseArea(area.id)} />)}
    </> : null}
    {model.hierarchy ? <>
      <h2 className="railhead">{model.hierarchy.heading}</h2>
      {model.hierarchy.capabilities.map((capability) => <Capability key={capability.id} model={capability} actions={actions} />)}
    </> : null}
    {model.planningAreas.length ? <section id="planningareas"><h2 className="railhead">Planning areas</h2>
      {model.planningAreas.map((area) => <button key={area.id} type="button" className="cap" onClick={() => actions.openPlanningArea(area.id)}>{area.title}</button>)}
    </section> : null}
  </>;
}
