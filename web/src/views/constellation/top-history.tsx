import { Fragment, memo, useMemo, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Actions = Record<string, (...args: any[]) => void>;

function inline(text: string, links: Record<string, string> = {}): ReactNode[] {
  const pattern = /(`[^`\n]+`|\[[^\]\n]+\]\([^()\s]+\)|\*\*[^*\n]+\*\*|(?:^|[\s(])\*[^*\n]+\*(?=$|[\s).,;:!?])|(?:^|[\s(])_[^_\n]+_(?=$|[\s).,;:!?]))/g;
  const result: ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index || 0;
    if (index > at) result.push(text.slice(at, index));
    const token = match[0], key = `${index}:${token}`;
    if (token.startsWith("`")) result.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith("[")) {
      const parts = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!;
      const [label, url] = [parts[1], parts[2]];
      if (/^https?:\/\//.test(url)) result.push(<a key={key} href={url} target="_blank" rel="noopener">{label}</a>);
      else if (links[url]) result.push(<a key={key} href="#" className="mdstorylink" data-md-story={links[url]} title={url}>{label}</a>);
      else result.push(<span key={key} className="mdinternal" title={url}>{label}</span>);
    } else {
      const lead = /^\s|^\(/.test(token) ? token[0] : "";
      const marked = lead ? token.slice(1) : token;
      if (lead) result.push(lead);
      if (marked.startsWith("**")) result.push(<strong key={key}>{marked.slice(2, -2)}</strong>);
      else result.push(<em key={key}>{marked.slice(1, -1)}</em>);
    }
    at = index + token.length;
  }
  if (at < text.length) result.push(text.slice(at));
  return result;
}

interface ListItem { indent: number; ordered: boolean; text: string }
function MarkdownList({ items, links }: { items: ListItem[]; links: Record<string, string> }) {
  if (!items.length) return null;
  const base = items[0].indent, rows: { item: ListItem; children: ListItem[] }[] = [];
  for (let index = 0; index < items.length;) {
    const item = items[index++], children: ListItem[] = [];
    while (index < items.length && items[index].indent > base) children.push(items[index++]);
    rows.push({ item, children });
  }
  const body = rows.map(({ item, children }, index) => <li key={`${index}:${item.text}`}>{inline(item.text, links)}<MarkdownList items={children} links={links} /></li>);
  return items[0].ordered ? <ol className="mdlist">{body}</ol> : <ul className="mdlist">{body}</ul>;
}

function Gherkin({ code }: { code: string }) {
  const groups: string[][] = [[]];
  for (const line of code.replace(/\s+$/, "").split("\n")) {
    if (/^\s*Scenario(?: Outline)?:/i.test(line) && groups[groups.length - 1].some(value => value.trim())) groups.push([]);
    groups[groups.length - 1].push(line);
  }
  return <>{groups.filter(group => group.some(line => line.trim())).map((group, groupIndex) => <div className="mdscenario" key={groupIndex}>
    {group.map((line, index) => {
      const text = line.trim();
      if (!text) return <div className="ghblank" key={index} />;
      const head = text.match(/^(Scenario(?: Outline)?|Feature|Background|Examples):\s*(.*)$/i);
      if (head) return <div className="ghscenario" key={index}><span className="ghkw">{head[1]}:</span> <b>{head[2]}</b></div>;
      const step = text.match(/^(Given|When|Then|And|But)\b\s*(.*)$/i);
      if (step) return <div className="ghstep" key={index}><span className="ghkw">{step[1]}</span> <span>{step[2]}</span></div>;
      return <div className="ghline" key={index}>{text}</div>;
    })}
  </div>)}</>;
}

const HistoryMarkdown = memo(function HistoryMarkdown({ model, className }: { model: any; className: string }) {
  const blocks = useMemo(() => parseMarkdown(String(model?.text || ""), model?.links || {}), [model]);
  return <div className={className}>{blocks}</div>;
});

function parseMarkdown(source: string, links: Record<string, string>): ReactNode[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n"), out: ReactNode[] = [];
  const tableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
  const tableSeparator = (line: string) => /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes("-") && line.includes("|");
  const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
  const listItem = /^(\s*)(?:[-*+]|\d+[.)])\s+\S/;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    const fence = line.match(/^\s*```([\w-]*)\s*$/);
    if (fence) {
      const code: string[] = []; index++;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index++;
      out.push(fence[1].toLowerCase() === "gherkin" ? <Gherkin key={out.length} code={code.join("\n")} />
        : <pre key={out.length} className="mdcode" data-lang={fence[1] || undefined}>{code.join("\n")}</pre>);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) { const level = Math.min(6, heading[1].length); out.push(<div key={out.length} className={`mdh mdh${level}`}>{inline(heading[2], links)}</div>); index++; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push(<hr key={out.length} className="mdhr" />); index++; continue; }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ""));
      out.push(<blockquote key={out.length} className="mdquote">{parseMarkdown(quote.join("\n"), links)}</blockquote>); continue;
    }
    if (tableRow(line) && index + 1 < lines.length && tableSeparator(lines[index + 1])) {
      const head = cells(line), rows: string[][] = []; index += 2;
      while (index < lines.length && tableRow(lines[index])) rows.push(cells(lines[index++]));
      out.push(<div key={out.length} className="mdtablewrap"><table className="mdtable"><thead><tr>{head.map((cell, cellIndex) => <th key={cellIndex}>{inline(cell, links)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{inline(cell, links)}</td>)}</tr>)}</tbody></table></div>); continue;
    }
    if (listItem.test(line)) {
      const items: ListItem[] = [];
      while (index < lines.length) {
        const match = lines[index].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (match) { items.push({ indent: match[1].length, ordered: /\d/.test(match[2][0]), text: match[3] }); index++; }
        else if (lines[index].trim() && /^\s{2,}/.test(lines[index]) && items.length) { items[items.length - 1].text += ` ${lines[index++].trim()}`; }
        else break;
      }
      out.push(<MarkdownList key={out.length} items={items} links={links} />); continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && !/^\s*(#{1,6}\s|>|```)/.test(lines[index]) && !listItem.test(lines[index]) && !tableRow(lines[index])) paragraph.push(lines[index++].trim());
    if (!paragraph.length) paragraph.push(lines[index++]);
    out.push(<p key={out.length} className="mdp">{inline(paragraph.join(" "), links)}</p>);
  }
  return out;
}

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

function SessionInfo({ session, actions }: { session: any; actions: Actions }) {
  return <>
    <p className="historymeta">{session.provider} · {session.model}<br />{session.id}</p>
    <p><b>Recorded worktree</b><br />{session.cwd}</p><p><b>Recorded branch</b><br />{session.branch}</p>
    <p>{session.updates} public updates · {session.actions} tool invocations<br />{session.span} observed span, including gaps.</p>
    <p className="historymeta">Last record {session.last}. This is not measured working time.</p>
    <div id="historydrawercontrols"><button data-hlog={session.id} onClick={() => actions.log(session.id)}>Open work log</button><button data-hsession={session.id} onClick={() => actions.session(session.id, null)}>Recent progress</button></div>
  </>;
}

function HistoryBody({ model, actions }: { model: any; actions: Actions }) {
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
    <h3>{model.date} · {model.eventKind}</h3><HistoryMarkdown model={model.insights} className="storymd historyinsights" />
    <details className="historyoriginal"><summary>Original recorded message</summary><HistoryMarkdown model={model.original} className="storymd" /></details>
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
    <HistoryMarkdown model={model.markdown} className="storymd historylog" />
    {model.newer ? <button id="historylognewer" onClick={actions.newer}>Newer records</button> : null}{model.older ? <button id="historylogolder" onClick={actions.logOlder}>Older records</button> : null}
  </>;
}

export function HistoryPanel({ model, actions }: { model: any; actions: Actions }) {
  if (!model) return null;
  const identity = document.getElementById("dossieridentity"), body = document.getElementById("dbody"), footer = document.getElementById("dossierfooter");
  return <>{identity ? createPortal(<><h2>{model.title}</h2><p className="historymeta">Session history · previous {model.window}</p></>, identity) : null}
    {body ? createPortal(<HistoryBody model={model.body} actions={actions} />, body) : null}
    {footer ? createPortal(<Fragment />, footer) : null}</>;
}
