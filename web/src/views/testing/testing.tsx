import { Fragment, useState } from "react";
import { Heading } from "../../components/ui/heading";

interface Result {
  name: string;
  file: string;
  target: string;
  result: string;
  at: string;
  commit: string;
  seconds: number | null;
}

interface Build { build?: number; commit?: string }
interface Verdict extends Build { verdict: string; at: string; target?: string }
interface NextList {
  target: string;
  newest: Build;
  lastTested: Build;
  rows: Array<{ title: string; href: string; minutes: number | null; machineCheck: string | null }>;
  waiting: number;
  minutes: number | null;
  held: Record<string, number>;
}

const targetLabel = (target: string) => target || "Build not recorded";
const buildLabel = (build: Build) => [build.build === undefined ? "" : `build ${build.build}`, build.commit ? `commit ${build.commit.slice(0, 7)}` : ""].filter(Boolean).join(", ") || "build not recorded";
const isNamed = (build: Build) => build.build !== undefined || Boolean(build.commit);
const checks = (count: number, one: string, many: string) => `${count} ${count === 1 ? `check ${one}` : `checks ${many}`}`;

interface Story {
  id: string;
  title: string;
  href: string;
  file?: string;
  machine: string;
  machineTargets: Record<string, { state: string; detail: string }>;
  machineWithoutResult: string;
  owner: string | null;
  ownerDetail: string;
  tests: Array<{ name: string; state: string }>;
  verdicts: Verdict[];
  ownerTargets?: Record<string, { state: string; detail: string }>;
  reasons: string[];
  uncertainReasons: string[];
}

interface Area {
  id: string;
  title: string;
  stories: string[];
  machines: Record<string, number>;
  machineTargets: Record<string, Record<string, number>>;
  you: Record<string, number>;
  ownerTargets?: Record<string, Record<string, number>>;
  held?: Record<string, Record<string, number>>;
  blindSpots: number;
  unknownBlindSpots: number;
}

export interface TestingProps {
  projectName: string;
  fromHub?: boolean;
  targets: string[];
  ownerTargets?: string[];
  nextReview?: { message: string; lists: NextList[] };
  resultGroups: Record<string, Result[]>;
  resultStatus: "empty" | "recorded" | "unknown";
  reviews: boolean;
  stories: Record<string, Story>;
  areas: Area[];
  blindGroups: Array<{ reason: string; stories: string[]; also: number; unknown: boolean }>;
  unchecked: string[] | null;
  unknownChecks: number;
  unnamedMerges: number | null;
  mergeHistoryKnown: boolean;
  start: string;
}

const testLabels: Record<string, string> = {
  named: "not run",
  missing: "the named test does not exist",
  unknown: "unknown",
};

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `under` is the reason that the list is about, so its rows do not repeat it. */
function ResultList({ results }: { results: Result[] }) {
  const [page, setPage] = useState(0);
  const size = 50;
  return <><ul>{results.slice(page * size, (page + 1) * size).map(result =>
    <li key={`${result.file}:${result.name}:${result.target}`}>
      {result.name} · {result.result} on {result.target}, {result.at.slice(0, 10)} {result.at.slice(11, 16)} UTC · commit {result.commit.slice(0, 7)}
      {" · "}{result.seconds === null ? "duration unknown" : `${Number(result.seconds.toFixed(3))} s`}
    </li>)}</ul>
    {results.length > size && <nav aria-label="Result pages">
      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous results</button>
      <span>{page * size + 1}–{Math.min((page + 1) * size, results.length)} of {results.length}</span>
      <button type="button" disabled={(page + 1) * size >= results.length} onClick={() => setPage(page + 1)}>Next results</button>
    </nav>}
  </>;
}

function StoryRow({ story, reviews, under, resultGroups }: { story: Story; reviews: boolean; under?: string; resultGroups: TestingProps["resultGroups"] }) {
  const [open, setOpen] = useState(false);
  const reasons = story.reasons.filter(reason => reason !== under);
  const targetVerdicts = Object.entries(story.ownerTargets ?? {});
  const you = targetVerdicts.length ? targetVerdicts.map(([target, value]) => `${targetLabel(target)}: ${value.state}`).join(", ") : story.owner;
  return <li className="testing-story">
    <button className="testing-story-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{open ? "▾" : "▸"} {story.title}</span>
      {reasons.length > 0 ? <span className="testing-muted">{under && "also: "}<span>{reasons.join("; ")}</span></span>
        : !under && <span className="testing-muted">{story.machine}{reviews && you ? ` · you: ${you}` : ""}</span>}
    </button>
    {open && <div className="testing-story-detail">
      <p>Machines: {story.machine}{reviews && story.owner && !Object.keys(story.ownerTargets ?? {}).length && <><br />You: {story.owner}{story.ownerDetail && `, ${story.ownerDetail}`}</>}</p>
      {Object.entries(story.machineTargets).map(([target, value]) =>
        <p key={target}>{target}: {value.state}{value.detail && ` · ${value.detail}`}</p>)}
      {reviews && Object.entries(story.ownerTargets ?? {}).map(([target, value]) =>
        <p key={target}>You on {targetLabel(target)}: {value.state}. {value.detail}</p>)}
      {story.tests.length > 0 && <ul>{story.tests.map(test => {
        const results = resultGroups[test.name] ?? [];
        const label = test.state === "named" && story.machineWithoutResult === "unknown" ? "unknown" : testLabels[test.state];
        return <li key={test.name}><code>{test.name}</code>
          {test.state !== "named" || results.length === 0 ? <> · {label}</> : null}
          {results.length > 0 && <ResultList results={results} />}
        </li>;
      })}</ul>}
      {reviews && story.verdicts.length > 0 && <ul>{story.verdicts.map((verdict, index) => <li key={index}>{sentence(verdict.verdict)} on {verdict.at.slice(0, 10)}, {buildLabel(verdict)}{verdict.target ? ` on ${verdict.target}` : ", target not recorded"}.</li>)}</ul>}
      {story.uncertainReasons.length > 0 && <p>Cannot tell whether: {story.uncertainReasons.join("; ")}</p>}
      {story.file === undefined ? <a href={story.href}>Open story in map</a> :
        <p>{story.file ? <code>{story.file}</code> : "Source file unavailable."}</p>}
    </div>}
  </li>;
}

function StoryList({ ids, stories, reviews, under, resultGroups }: { ids: string[]; stories: TestingProps["stories"]; reviews: boolean; under?: string; resultGroups: TestingProps["resultGroups"] }) {
  const [page, setPage] = useState(0);
  const size = 50;
  const last = Math.max(0, Math.ceil(ids.length / size) - 1);
  const current = Math.min(page, last);
  return <><ul className="testing-stories">{ids.slice(current * size, (current + 1) * size).map(id => <StoryRow key={id} story={stories[id]} reviews={reviews} under={under} resultGroups={resultGroups} />)}</ul>
    {last > 0 && <nav aria-label="Story pages"><button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
      <span>{current * size + 1}–{Math.min((current + 1) * size, ids.length)} of {ids.length}</span>
      <button type="button" disabled={current === last} onClick={() => setPage(current + 1)}>Next</button></nav>}</>;
}

function BlindGroup({ group, stories, reviews, resultGroups }: { group: TestingProps["blindGroups"][number]; stories: TestingProps["stories"]; reviews: boolean; resultGroups: TestingProps["resultGroups"] }) {
  const [more, setMore] = useState(false);
  return <section className="testing-blind-group">
    <h3>{sentence(group.reason)} <span className="testing-muted">{[group.stories.length, group.also && `${group.also} listed above`].filter(Boolean).join(", and ")}{group.unknown && "; cannot be told for every story"}</span></h3>
    <StoryList ids={more ? group.stories : group.stories.slice(0, 10)} stories={stories} reviews={reviews} under={group.reason} resultGroups={resultGroups} />
    {group.stories.length > 10 && <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>
      {more ? "Show first 10" : `Show ${group.stories.length - 10} more`}
    </button>}
  </section>;
}

function AreaRow({ area, stories, reviews, targets, ownerTargets, resultGroups }: { area: Area; stories: TestingProps["stories"]; reviews: boolean; targets: string[]; ownerTargets: string[]; resultGroups: TestingProps["resultGroups"] }) {
  const [filter, setFilter] = useState<{ column: "all" | "machine" | "owner" | "blind" | "unknown"; state?: string; target?: string } | null>(null);
  const toggle = (column: NonNullable<typeof filter>["column"], state?: string, target?: string) =>
    setFilter(filter?.column === column && filter.state === state && filter.target === target ? null : { column, state, target });
  const figures = (counts: Record<string, number>, column: "machine" | "owner", target?: string) => Object.entries(counts).map(([state, count]) =>
    <button type="button" key={state} aria-expanded={filter?.column === column && filter.state === state && filter.target === target}
      onClick={() => toggle(column, state, target)}>{count} {state}</button>);
  // Only expand the selected area, and only derive its list when expanded.
  const ids = filter ? area.stories.filter(id => {
    const story = stories[id];
    if (filter.column === "all") return true;
    if (filter.column === "blind") return story.reasons.length > 0;
    if (filter.column === "unknown") return story.reasons.length === 0 && story.uncertainReasons.length > 0;
    if (filter.column === "machine" && filter.target) {
      const state = story.machineTargets[filter.target]?.state ?? story.machineWithoutResult;
      return state === filter.state;
    }
    if (filter.column === "owner" && filter.target !== undefined) return story.ownerTargets?.[filter.target]?.state === filter.state;
    return story[filter.column] === filter.state;
  }) : [];
  return <Fragment>
    <tr>
      <th scope="row"><button type="button" aria-expanded={filter !== null} onClick={() => filter ? setFilter(null) : toggle("all")}>{filter ? "▾" : "▸"} {area.title}</button></th>
      <td>{targets.length ? targets.map(target => <div key={target} className="testing-target">
        {targets.length > 1 && <span className="testing-muted">{target}</span>}
        {figures(area.machineTargets[target] ?? {}, "machine", target)}
      </div>) : figures(area.machines, "machine")}</td>
      {reviews && <td>{ownerTargets.length ? ownerTargets.map(target => <div className="testing-target" key={target}>
        <span className="testing-muted">{targetLabel(target)}</span>
        {figures(area.ownerTargets?.[target] ?? {}, "owner", target)}
      </div>) : Object.keys(area.you).length ? figures(area.you, "owner") : "—"}
      {Object.entries(area.held ?? {}).map(([target, reasons]) => <div className="testing-target" key={target}>
        {Object.entries(reasons).map(([reason, count]) => <p key={reason}>{checks(count, "waits", "wait")}{target ? ` on ${target}` : ownerTargets.length ? " without a recorded target" : ""}. {reason}</p>)}
      </div>)}</td>}
      <td>{(area.blindSpots > 0 || !area.unknownBlindSpots) && <button type="button" aria-expanded={filter?.column === "blind"} onClick={() => toggle("blind")}>{area.blindSpots}</button>}
        {area.unknownBlindSpots > 0 && <button type="button" aria-expanded={filter?.column === "unknown"} onClick={() => toggle("unknown")}>{area.unknownBlindSpots} unknown</button>}</td>
    </tr>
    {filter && <tr><td colSpan={reviews ? 4 : 3}><StoryList key={`${filter.column}:${filter.state}:${filter.target}`} ids={ids} stories={stories} reviews={reviews} resultGroups={resultGroups} /></td></tr>}
  </Fragment>;
}

function NextForYou({ next, fromHub }: { next: NonNullable<TestingProps["nextReview"]>; fromHub?: boolean }) {
  return <section aria-label="Next for you">
    <Heading level={2}>Next for you</Heading>
    {next.message && <p>{next.message}</p>}
    {next.lists.map(list => <section key={list.target} aria-label={targetLabel(list.target)}>
      {(list.target || next.lists.length > 1) && <h3>{targetLabel(list.target)}</h3>}
      <p>{isNamed(list.newest) ? `The newest build is ${buildLabel(list.newest)}.` : "No build is recorded yet."} {isNamed(list.lastTested) ? `You last tested ${buildLabel(list.lastTested)}.` : "You have not tested a recorded build yet."}</p>
      {list.rows.length === 0 ? <p>There is nothing ready for you to test.</p> : <>
        <p>{checks(list.rows.length, "is", "are")} ready for you{list.minutes !== null ? `, about ${list.minutes} ${list.minutes === 1 ? "minute" : "minutes"}` : ""}. {list.waiting > 0 && `${list.waiting} more wait behind them.`} {!fromHub && <a href={list.rows[0].href}>Start testing</a>}</p>
        <ol>{list.rows.map(row => <li key={row.href}>{fromHub ? row.title : <a href={row.href}>{row.title}</a>}{list.minutes !== null && ` (${row.minutes} min)`}{row.machineCheck && <p>No machine check. {row.machineCheck}</p>}</li>)}</ol>
      </>}
      {Object.entries(list.held).map(([reason, count]) => <p key={reason}>{checks(count, "waits", "wait")}. {reason}</p>)}
    </section>)}
  </section>;
}

export function TestingView(props: TestingProps) {
  const { stories, reviews, resultGroups } = props;
  const [unchecked, setUnchecked] = useState(false);
  const all = Object.values(stories);
  const blind = all.filter(story => story.reasons.length > 0).length;
  const finished = (count: number, one: string, many: string) => `${count} finished ${count === 1 ? `story ${one}` : `stories ${many}`}`;
  const empty = props.blindGroups.filter(group => group.stories.length === 0 && group.also === 0);
  const unknown = empty.filter(group => group.unknown), clear = empty.filter(group => !group.unknown);
  return <main className="testing-page">
    <nav aria-label="Breadcrumb">{props.fromHub ? <><a href="/">All projects</a> / {props.projectName}</> : <a href="constellation.html">{props.projectName}</a>} / Testing</nav>
    <Heading level={1}>Testing</Heading>
    {!reviews ? <p>{finished(all.length, "is", "are")} listed, {blind} with a blind spot. This project keeps no record of what you tested.</p>
      : <p>{props.unchecked === null ? "The records of your tests cannot be read, so it is unknown which stories nobody has checked." :
        <><button type="button" aria-expanded={unchecked} onClick={() => setUnchecked(!unchecked)}>{unchecked ? "▾" : "▸"} {finished(props.unchecked.length, "has", "have")} no recorded check by you</button>{props.unknownChecks > 0 && <span> {props.unknownChecks} more cannot be told.</span>}</>}
        {!props.nextReview && !props.fromHub && <> {" "}<a href={props.start}>Start testing</a></>}</p>}
    {unchecked && props.unchecked && <StoryList ids={props.unchecked} stories={stories} reviews={reviews} resultGroups={resultGroups} />}
    {props.nextReview && <NextForYou next={props.nextReview} fromHub={props.fromHub} />}
    <Heading level={2}>Blind spots</Heading>
    {props.resultStatus === "empty" && <p className="testing-muted">No results are recorded yet, so unaddressed fails and tests without a run are not listed.</p>}
    {props.resultStatus === "unknown" && <p className="testing-muted">Test results cannot be read.</p>}
    {props.blindGroups.filter(group => group.stories.length + group.also > 0).map(group =>
      <BlindGroup key={group.reason} group={group} stories={stories} reviews={reviews} resultGroups={resultGroups} />)}
    {clear.length > 0 && <p className="testing-muted">None found: {clear.map(group => group.reason).join("; ")}.</p>}
    {unknown.length > 0 && <p className="testing-muted">Cannot be told yet: {unknown.map(group => group.reason).join("; ")}.</p>}
    <p className="testing-muted">{props.unnamedMerges === null ? "It is unknown how many changes name no story." : `${props.unnamedMerges} merged ${props.unnamedMerges === 1 ? "change names" : "changes name"} no story, so this page cannot place ${props.unnamedMerges === 1 ? "it" : "them"}.`}
      {reviews && !props.mergeHistoryKnown && " The record of changes does not reach back to every verdict, so this page cannot tell whether the older ones are still current."}</p>
    <Heading level={2}>Areas</Heading>
    <table className="testing-areas">
      <thead><tr><th scope="col">Area</th><th scope="col">Machines</th>{reviews && <th scope="col">You</th>}<th scope="col">Blind spots</th></tr></thead>
      <tbody>{props.areas.map(area => <AreaRow key={area.id} area={area} stories={stories} reviews={reviews} targets={props.targets} ownerTargets={props.ownerTargets ?? []} resultGroups={resultGroups} />)}</tbody>
    </table>
  </main>;
}
