import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import type { PlainRecord } from "./panel-model";
import { usePanelActions } from "./panel";

function Row({ row, inspect, pin }: { row: PlainRecord; inspect: (row: PlainRecord) => void; pin: number[] | null }) {
  const actions = usePanelActions();
  const preview = () => actions.setNodePathPreview(row.route);
  const restore = () => actions.setNodePathPreview(pin);
  return (
    <button type="button" className="path-item" data-route={row.route.join(",")} data-target={row.index} title={row.title}
      onMouseEnter={preview} onFocus={preview} onMouseLeave={restore} onBlur={restore} onClick={() => inspect(row)}>
      <span className="path-name">{row.title}</span>
      <span className="path-fact">{row.facts.map((fact: PlainRecord, index: number) => (
        <Fragment key={`${fact.text}-${index}`}>{index ? " · " : ""}{fact.emphasis ? <em>{fact.text}</em> : fact.text}</Fragment>
      ))}</span>
    </button>
  );
}

function Rows({ rows, inspect, pin }: { rows: PlainRecord[]; inspect: (row: PlainRecord) => void; pin: number[] | null }) {
  return <>{rows.map((row) => <Row key={`${row.index}:${row.route.join(",")}`} row={row} inspect={inspect} pin={pin} />)}</>;
}

function Blocks({ blocks, inspect, display, pin }: {
  blocks: PlainRecord[];
  inspect: (row: PlainRecord) => void;
  display: (key: string) => void;
  pin: number[] | null;
}) {
  const actions = usePanelActions();
  return <>{blocks.map((block, index) => {
    const key = `${block.type}-${index}`;
    if (block.type === "label") return <div className="path-label" key={key}>{block.text}</div>;
    if (block.type === "root") return block.display
      ? <button type="button" className="path-root" data-display={block.display} key={key} onClick={() => display(block.display)}>{block.text}</button>
      : <div className="path-root" key={key}>{block.text}</div>;
    if (block.type === "display-label") return <button type="button" className="path-label" data-display={block.display} key={key} onClick={() => display(block.display)}>{block.text}</button>;
    if (block.type === "note") return <button type="button" data-display={block.display} className={block.className} key={key} onClick={() => display(block.display)}>{block.text}</button>;
    if (block.type === "branch") return <div className={`path-branch ${block.direction}`} key={key}><Row row={block.rows[0]} inspect={inspect} pin={pin} />{block.rows.length > 1 ? <details><summary>Show {block.rows.length - 1} more</summary><div className="path-overflow"><Rows rows={block.rows.slice(1)} inspect={inspect} pin={pin} /></div></details> : null}</div>;
    if (block.type === "more") return <details key={key}><summary>{block.summary}</summary><div className="path-overflow"><Rows rows={block.rows} inspect={inspect} pin={pin} /></div></details>;
    if (block.type === "list") return <Fragment key={key}><div className="path-label">{block.title} · {block.rows.length}</div><div className="path-overflow"><Rows rows={block.rows} inspect={inspect} pin={pin} /></div></Fragment>;
    if (block.type === "questions") return <Fragment key={key}>{block.questions.map((question: PlainRecord) => <button className="path-item" type="button" data-question-link={question.id} key={question.id} onClick={() => actions.scrollQuestion(question.id)}>{question.prompt}<span className="path-fact">Go to decision →</span></button>)}</Fragment>;
    if (block.type === "activity") return <Fragment key={key}>{block.counts ? <div className="path-label">{block.counts}</div> : null}<ol className="path-timeline">{block.entries.map((entry: PlainRecord, entryIndex: number) => <li key={`${entry.at}-${entryIndex}`}><time>{entry.date}</time> {entry.title}<span className="path-fact">{entry.detail}</span></li>)}</ol></Fragment>;
    if (block.type === "facts") return <dl className="path-fields" key={key}>{block.facts.map((fact: PlainRecord) => <Fragment key={fact.name}><dt>{fact.name}</dt><dd>{fact.value}</dd></Fragment>)}</dl>;
    return null;
  })}</>;
}

function Inspection({ insight, selected, onBack }: { insight: PlainRecord; selected: PlainRecord; onBack: () => void }) {
  const actions = usePanelActions();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), [selected.index]);
  return (
    <>
      <div className="path-actions"><button type="button" data-back="" ref={back} onClick={onBack}>← Back</button><button type="button" data-open="" onClick={() => actions.openNode(selected.index)}>Open story →</button></div>
      {selected.route.length > 1
        ? <ol className="path-timeline" aria-label="Dependency path">{selected.path.map((title: string, index: number) => <li className={selected.route[index] === insight.root ? "current" : undefined} key={`${title}-${index}`}>{title}</li>)}</ol>
        : <strong>{selected.title}</strong>}
      {selected.summary ? <div className="path-note">{selected.summary}</div> : null}
      <dl className="path-fields">{selected.storyFacts.map((fact: PlainRecord) => <Fragment key={fact.name}><dt>{fact.name}</dt><dd>{fact.value}</dd></Fragment>)}</dl>
    </>
  );
}

export const Insight = memo(function Insight({ insight }: { insight: PlainRecord }) {
  const actions = usePanelActions();
  const [chosen, setPage] = useState<string | null>(insight.first);
  // An answer or a finished story can take the open page away.
  const page = chosen === null || insight.pages[chosen] ? chosen : insight.first;
  const card = useRef<HTMLElement>(null);
  const focusNext = useRef("");
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const target = card.current?.querySelector<HTMLElement>(focusNext.current);
    focusNext.current = "";
    const details = target?.closest("details");
    if (details) details.open = true;
    target?.focus();
  });
  useEffect(() => () => actions.setNodePathPreview(null), [actions]);
  const [selected, setSelected] = useState<PlainRecord | null>(null);
  const [pin, setPin] = useState<number[] | null>(null);
  const inspect = (row: PlainRecord) => {
    const story = insight.stories[String(row.index)];
    setPin(row.route);
    actions.setNodePathPreview(row.route);
    setSelected({ ...story, route: row.route });
  };
  useEffect(() => {
    const receive = (event: Event) => inspect((event as CustomEvent).detail);
    window.addEventListener("vizzer-panel-inspect", receive);
    return () => window.removeEventListener("vizzer-panel-inspect", receive);
  });
  const display = (key: string) => {
    setSelected(null); setPin(null); actions.setNodePathPreview(null); setPage(key);
  };
  const back = () => {
    if (selected) focusNext.current = `[data-target="${selected.index}"]`;
    setSelected(null); setPin(null); actions.setNodePathPreview(null);
  };
  const follow = (key: string) => {
    focusNext.current = '[data-insight][aria-pressed="true"]';
    display(key);
  };
  const tab = (key: string) => {
    if (page === key && selected === null) { setPage(null); actions.setNodePathPreview(null); }
    else display(key);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && selected) {
      event.preventDefault(); event.stopPropagation(); back();
    }
  };
  return (
    <section ref={card} className="node-path" aria-label="Story explorer" onKeyDown={onKeyDown}>
      <div className="path-tabs" role="group" aria-label="Explore this story">
        {insight.tabs.map((item: PlainRecord) => <button type="button" data-insight={item.key} aria-pressed={page === item.key && !selected} key={item.key} onClick={() => tab(item.key)}>{item.title}</button>)}
      </div>
      <div className="path-body" aria-live="polite">
        {selected ? <Inspection insight={insight} selected={selected} onBack={back} /> : page ? <Blocks blocks={insight.pages[page] || []} inspect={inspect} display={follow} pin={pin} /> : null}
      </div>
    </section>
  );
});
