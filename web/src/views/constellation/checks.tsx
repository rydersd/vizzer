import { useEffect, useState, useSyncExternalStore } from "react";

interface Check {
  name: string;
  state: string;
  time: string;
  where: string;
  url: string | null;
}
interface Run {
  commit: string;
  branch: string;
  prs: { number: number; title: string; url: string | null; draft: boolean }[];
  stories: { id: string; title: string }[];
  where: string;
  age: string;
  state: string;
  summary: string;
  message: string;
  checks: Check[];
}
export interface ChecksPayload {
  chip: string;
  message: string;
  runs: Run[];
  stories: Record<string, { commit: string; summary: string }>;
}

let snapshot: ChecksPayload | null = null;
let openChecks: (commit?: string) => void = () => {};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const read = () => snapshot;

export function publishChecks(payload: ChecksPayload | null, open: typeof openChecks) {
  snapshot = payload;
  openChecks = open;
  listeners.forEach(listener => listener());
}

export function ChecksChip({ model, actions }: { model: ChecksPayload | null; actions: { open(): void } }) {
  if (!model?.chip) return null;
  return <button type="button" className="checks-control" aria-label={`Checks · ${model.chip}`} onClick={actions.open}>
    <strong>Checks</strong>{model.chip.split(" · ").map(part => <span key={part} className={part.endsWith("failing") ? "check-failure" : undefined}>{part}</span>)}
  </button>;
}

export function StoryChecks({ id }: { id: string }) {
  const model = useSyncExternalStore(subscribe, read);
  const run = model?.stories[id];
  if (!run) return null;
  return <button type="button" className="checks-control story-checks" onClick={() => openChecks(run.commit)}>
    <b>Checks</b> · {run.summary}
  </button>;
}

function githubLink(url: string | null) {
  if (!url?.startsWith("https://github.com/")) return undefined;
  try {
    return new URL(url).origin === "https://github.com" ? url : undefined;
  } catch { return undefined; }
}

function RunRow({ run, focus }: { run: Run; focus: boolean }) {
  return <article className="check-run" data-check-commit={run.commit} tabIndex={focus ? -1 : undefined}>
    <h3>{run.prs.length ? run.prs.map(pr => <span key={pr.number}>
      <a href={githubLink(pr.url)} target="_blank" rel="noopener noreferrer">PR #{pr.number} · {pr.title}</a>{pr.draft ? " (draft)" : ""}
    </span>) : run.branch}</h3>
    {run.prs.length ? <p>{run.branch}</p> : null}
    <p><strong className={run.state === "failed" ? "check-failure" : undefined}>{run.state}</strong> · {run.summary}</p>
    <p><code title={run.commit}>{run.commit.slice(0, 7)}</code> · {run.age}</p>
    {run.stories.length ? <p>{run.stories.map(story => story.title).join(" · ")}</p> : null}
    {run.message ? <p>{run.message}</p> : null}
    <ul>{run.checks.map(check => <li key={check.name}>
      {check.state === "failed" && githubLink(check.url)
        ? <a href={githubLink(check.url)} target="_blank" rel="noopener noreferrer">{check.name}</a>
        : <span>{check.name}</span>}
      <strong className={check.state === "failed" ? "check-failure" : undefined}>{check.state}</strong>
      <span>{[check.time, run.where === check.where ? "" : check.where].filter(Boolean).join(" · ")}</span>
    </li>)}</ul>
  </article>;
}

const PAGE_SIZE = 5;
export function ChecksBody({ commit }: { commit?: string }) {
  const model = useSyncExternalStore(subscribe, read);
  const rows = model?.runs || [];
  const selected = rows.findIndex(run => run.commit === commit);
  // Until another page is chosen, the asked run's page is shown, wherever fresh results move it.
  const [chosen, setPage] = useState<number | null>(null);
  const page = chosen ?? Math.max(0, Math.floor(selected / PAGE_SIZE));
  const end = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
  const current = Math.min(page, end);
  useEffect(() => {
    if (!commit || chosen !== null) return;
    const row = document.querySelector<HTMLElement>(`[data-check-commit="${CSS.escape(commit)}"]`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [commit, current]);
  return <section aria-label="Check runs" className="check-runs">
    {model?.message ? <p role="status">{model.message}</p> : null}
    {!rows.length ? <p role={model ? undefined : "status"}>{model ? "No check runs reported." : "The checks could not be read."}</p> : null}
    {rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(run => <RunRow key={run.commit} run={run} focus={run.commit === commit} />)}
    {end > 0 ? <nav aria-label="Check run pages">
      <button className="checks-control" type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
      <span>{current + 1} of {end + 1}</span>
      <button className="checks-control" type="button" disabled={current === end} onClick={() => setPage(current + 1)}>Next</button>
    </nav> : null}
  </section>;
}
