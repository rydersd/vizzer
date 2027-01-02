import { Fragment, useState } from "react";
import { Heading } from "../../components/ui/heading";

interface Story {
  id: string;
  title: string;
  href: string;
  machine: string;
  owner: string | null;
  ownerDetail: string;
  tests: Array<{ name: string; state: string }>;
  verdicts: Array<{ verdict: string; at: string }>;
  reasons: string[];
  uncertainReasons: string[];
}

interface Area {
  id: string;
  title: string;
  stories: string[];
  machines: Record<string, number>;
  you: Record<string, number>;
  blindSpots: number;
  unknownBlindSpots: number;
}

export interface TestingProps {
  projectName: string;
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
  named: "named, no results yet",
  missing: "the named test does not exist",
  unknown: "unknown",
};

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `under` is the reason that the list is about, so its rows do not repeat it. */
function StoryRow({ story, reviews, under }: { story: Story; reviews: boolean; under?: string }) {
  const [open, setOpen] = useState(false);
  const reasons = story.reasons.filter(reason => reason !== under);
  return <li className="testing-story">
    <button className="testing-story-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{open ? "▾" : "▸"} {story.title}</span>
      {reasons.length > 0 ? <span className="testing-muted">{under && "also: "}<span>{reasons.join("; ")}</span></span>
        : !under && <span className="testing-muted">{story.machine}{reviews && story.owner ? ` · you: ${story.owner}` : ""}</span>}
    </button>
    {open && <div className="testing-story-detail">
      <p>Machines: {story.machine}{reviews && story.owner && <><br />You: {story.owner}{story.ownerDetail && `, ${story.ownerDetail}`}</>}</p>
      {story.tests.length > 0 && <ul>{story.tests.map(test => <li key={test.name}><code>{test.name}</code> · {testLabels[test.state]}</li>)}</ul>}
      {reviews && story.verdicts.length > 0 && <ul>{story.verdicts.map((verdict, index) => <li key={index}>{verdict.verdict} on {verdict.at.slice(0, 10)}</li>)}</ul>}
      {story.uncertainReasons.length > 0 && <p>Cannot tell whether: {story.uncertainReasons.join("; ")}</p>}
      <a href={story.href}>Open story in map</a>
    </div>}
  </li>;
}

function StoryList({ ids, stories, reviews, under }: { ids: string[]; stories: TestingProps["stories"]; reviews: boolean; under?: string }) {
  const [page, setPage] = useState(0);
  const size = 50;
  const last = Math.max(0, Math.ceil(ids.length / size) - 1);
  const current = Math.min(page, last);
  return <><ul className="testing-stories">{ids.slice(current * size, (current + 1) * size).map(id => <StoryRow key={id} story={stories[id]} reviews={reviews} under={under} />)}</ul>
    {last > 0 && <nav aria-label="Story pages"><button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
      <span>{current * size + 1}–{Math.min((current + 1) * size, ids.length)} of {ids.length}</span>
      <button type="button" disabled={current === last} onClick={() => setPage(current + 1)}>Next</button></nav>}</>;
}

function BlindGroup({ group, stories, reviews }: { group: TestingProps["blindGroups"][number]; stories: TestingProps["stories"]; reviews: boolean }) {
  const [more, setMore] = useState(false);
  return <section className="testing-blind-group">
    <h3>{sentence(group.reason)} <span className="testing-muted">{[group.stories.length, group.also && `${group.also} listed above`].filter(Boolean).join(", and ")}{group.unknown && "; cannot be told for every story"}</span></h3>
    <StoryList ids={more ? group.stories : group.stories.slice(0, 10)} stories={stories} reviews={reviews} under={group.reason} />
    {group.stories.length > 10 && <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>
      {more ? "Show first 10" : `Show ${group.stories.length - 10} more`}
    </button>}
  </section>;
}

function AreaRow({ area, stories, reviews }: { area: Area; stories: TestingProps["stories"]; reviews: boolean }) {
  const [filter, setFilter] = useState<{ column: "all" | "machine" | "owner" | "blind" | "unknown"; state?: string } | null>(null);
  const toggle = (column: NonNullable<typeof filter>["column"], state?: string) =>
    setFilter(filter?.column === column && filter.state === state ? null : { column, state });
  const figures = (counts: Record<string, number>, column: "machine" | "owner") => Object.entries(counts).map(([state, count]) =>
    <button type="button" key={state} aria-expanded={filter?.column === column && filter.state === state} onClick={() => toggle(column, state)}>{count} {state}</button>);
  // Only expand the selected area, and only derive its list when expanded.
  const ids = filter ? area.stories.filter(id => {
    const story = stories[id];
    if (filter.column === "all") return true;
    if (filter.column === "blind") return story.reasons.length > 0;
    if (filter.column === "unknown") return story.reasons.length === 0 && story.uncertainReasons.length > 0;
    return story[filter.column] === filter.state;
  }) : [];
  return <Fragment>
    <tr>
      <th scope="row"><button type="button" aria-expanded={filter !== null} onClick={() => filter ? setFilter(null) : toggle("all")}>{filter ? "▾" : "▸"} {area.title}</button></th>
      <td>{figures(area.machines, "machine")}</td>
      {reviews && <td>{Object.keys(area.you).length ? figures(area.you, "owner") : "—"}</td>}
      <td>{(area.blindSpots > 0 || !area.unknownBlindSpots) && <button type="button" aria-expanded={filter?.column === "blind"} onClick={() => toggle("blind")}>{area.blindSpots}</button>}
        {area.unknownBlindSpots > 0 && <button type="button" aria-expanded={filter?.column === "unknown"} onClick={() => toggle("unknown")}>{area.unknownBlindSpots} unknown</button>}</td>
    </tr>
    {filter && <tr><td colSpan={reviews ? 4 : 3}><StoryList key={`${filter.column}:${filter.state}`} ids={ids} stories={stories} reviews={reviews} /></td></tr>}
  </Fragment>;
}

export function TestingView(props: TestingProps) {
  const { stories, reviews } = props;
  const [unchecked, setUnchecked] = useState(false);
  const all = Object.values(stories);
  const blind = all.filter(story => story.reasons.length > 0).length;
  const finished = (count: number, one: string, many: string) => `${count} finished ${count === 1 ? `story ${one}` : `stories ${many}`}`;
  const empty = props.blindGroups.filter(group => group.stories.length === 0 && group.also === 0);
  const unknown = empty.filter(group => group.unknown), clear = empty.filter(group => !group.unknown);
  return <main className="testing-page">
    <nav aria-label="Breadcrumb"><a href="constellation.html">{props.projectName}</a> / Testing</nav>
    <Heading level={1}>Testing</Heading>
    {!reviews ? <p>{finished(all.length, "is", "are")} listed, {blind} with a blind spot. This project keeps no record of what you tested.</p>
      : <p>{props.unchecked === null ? "The records of your tests cannot be read, so it is unknown which stories nobody has checked." :
        <><button type="button" aria-expanded={unchecked} onClick={() => setUnchecked(!unchecked)}>{unchecked ? "▾" : "▸"} {finished(props.unchecked.length, "has", "have")} no recorded check by you</button>{props.unknownChecks > 0 && <span> {props.unknownChecks} more cannot be told.</span>}</>}
        {" "}<a href={props.start}>Start testing</a></p>}
    {unchecked && props.unchecked && <StoryList ids={props.unchecked} stories={stories} reviews={reviews} />}
    <Heading level={2}>Blind spots</Heading>
    {props.blindGroups.filter(group => group.stories.length + group.also > 0).map(group =>
      <BlindGroup key={group.reason} group={group} stories={stories} reviews={reviews} />)}
    {clear.length > 0 && <p className="testing-muted">None found: {clear.map(group => group.reason).join("; ")}.</p>}
    {unknown.length > 0 && <p className="testing-muted">Cannot be told yet: {unknown.map(group => group.reason).join("; ")}.</p>}
    <p className="testing-muted">{props.unnamedMerges === null ? "It is unknown how many changes name no story." : `${props.unnamedMerges} merged ${props.unnamedMerges === 1 ? "change names" : "changes name"} no story, so this page cannot place ${props.unnamedMerges === 1 ? "it" : "them"}.`}
      {reviews && !props.mergeHistoryKnown && " The record of changes does not reach back to every verdict, so this page cannot tell whether the older ones are still current."}</p>
    <Heading level={2}>Areas</Heading>
    <table className="testing-areas">
      <thead><tr><th scope="col">Area</th><th scope="col">Machines</th>{reviews && <th scope="col">You</th>}<th scope="col">Blind spots</th></tr></thead>
      <tbody>{props.areas.map(area => <AreaRow key={area.id} area={area} stories={stories} reviews={reviews} />)}</tbody>
    </table>
    <p className="testing-muted">Test results are not recorded yet, so no story is shown as passed.</p>
  </main>;
}
