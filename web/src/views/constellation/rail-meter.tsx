import type { MeterModel, RankModel } from "./rail-model";

export function Rank({ model, group = false }: { model: RankModel; group?: boolean }) {
  const prefix = group ? "railgrouprank " : "railrank ";
  return <span className={prefix + model.kind} title={model.title} aria-label={model.ariaLabel}>{model.label}</span>;
}

export function Meter({ model }: { model: MeterModel }) {
  return <>
    <span className="caphead">
      <span className="caplabel">
        {model.kind ? <small>{model.kind}</small> : null}
        <span>{model.label}{model.foundational
          ? <span className="foundationchip" title="Foundational work" aria-label="Foundational">F</span>
          : null}</span>
        {model.rank ? <Rank model={model.rank} group /> : null}
      </span>
      <span className="capcount">
        {model.foundational || model.foundationRemaining
          ? <span className="foundationcount" title={`${model.foundationRemaining} unfinished foundational ${model.foundationRemaining === 1 ? "story" : "stories"}`}>{model.foundationRemaining} F</span>
          : null}
        {model.count}
      </span>
      {model.signals ? <span className="capactivity">{model.signals}</span> : null}
    </span>
    <span className="capbar"><i style={{ width: model.shippedWidth }} /><b style={{ width: model.bugsWidth }} /></span>
  </>;
}
