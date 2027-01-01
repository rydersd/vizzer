import { Fragment, useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";

import { DecisionCard } from "./panel-decisions";
import { Insight } from "./panel-insight";
import { Markdown } from "./panel-markdown";
import type { PlainRecord, StoryPanelModel } from "./panel-model";
import { usePanelActions } from "./panel";
import { Planning } from "./panel-planning";
import { QuestionCard } from "./panel-questions";
import { StoryChecks } from "./checks";

function SymbolIcon({ name, fill = false }: { name: string; fill?: boolean }) {
  return <svg className={`symbol${fill ? " fill" : ""}`} aria-hidden="true"><use href={`#sym-${name}`} /></svg>;
}

function StoryLocation({ location }: { location?: PlainRecord }) {
  const actions = usePanelActions();
  if (!location) return null;
  return (
    <nav className="dossiercrumbs" aria-label="Story location">
      {location.crumbs.map((crumb: PlainRecord, index: number) => (
        <Fragment key={crumb.id}>
          {index ? <span className="crumbsep" aria-hidden="true">›</span> : null}
          <button type="button" className="crumb" data-crumb-group={crumb.id} title={`Open ${crumb.kind || "group"} details`} onClick={() => actions.openGroup(crumb.id, location.capability)}>{crumb.title}</button>
        </Fragment>
      ))}
      {location.progress ? <small>{location.progress}</small> : null}
    </nav>
  );
}

function QuestionNavigator({ navigator }: { navigator?: PlainRecord | null }) {
  const actions = usePanelActions();
  if (!navigator) return null;
  const keyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault(); actions.navigateQuestion(step);
  };
  return (
    <nav className="questionnav" aria-label="Owner questions" aria-keyshortcuts="ArrowLeft ArrowRight" data-question-nav="" onKeyDown={keyDown}>
      <button type="button" data-question-nav-previous="" aria-label="Previous owner question" disabled={!navigator.previous} onClick={() => actions.navigateQuestion(-1)}>Previous</button>
      <span data-question-nav-position="">{navigator.position + 1} of {navigator.total}</span>
      <button type="button" data-question-nav-next="" aria-label="Next owner question" disabled={!navigator.next} onClick={() => actions.navigateQuestion(1)}>Next</button>
    </nav>
  );
}

export function StoryIdentity({ model }: { model: StoryPanelModel }) {
  const hint = model.identity.navigationHint as unknown as PlainRecord | undefined;
  return (
    <>
      <StoryLocation location={model.identity.location} />
      <QuestionNavigator navigator={model.identity.navigator} />
      <h2>{model.identity.title}</h2>
      <div className="dossierpills">
        {(model.identity.pills || []).map((pill) => <span className="pill" style={{ background: pill.background }} key={pill.text}>{pill.icon ? <><SymbolIcon name={pill.icon} fill /> </> : null}{pill.text}</span>)}
      </div>
      {model.identity.summary ? <p className="dossiersummary">{model.identity.summary}</p> : null}
      {hint && (hint.active || hint.recent) ? (
        <p className="dossierkeyboard" aria-label="Keyboard Story navigation">
          {hint.active ? <span><kbd>←</kbd><kbd>→</kbd> active {hint.active}</span> : null}
          {hint.recent ? <span><kbd>↑</kbd><kbd>↓</kbd> recent {hint.recent}</span> : null}
        </p>
      ) : null}
    </>
  );
}

function Journeys({ links }: { links: PlainRecord[] }) {
  const actions = usePanelActions();
  if (!links.length) return null;
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (actions.dismissPanel(false) === false) event.preventDefault();
  };
  return <nav className="jm-uses" aria-label="Related journeys"><b>Used in</b>{links.map((link) => <a href={link.href} key={link.href} onClick={click}>{link.text} ↗</a>)}</nav>;
}

function TestReview({ packet }: { packet: PlainRecord }) {
  const actions = usePanelActions();
  return (
    <details className={`testreviewcard risk-${String(packet.risk).toLowerCase()} outcome-${packet.outcome} state-${packet.state}`} open>
      <summary><b>Test Risk {packet.risk}</b><span>{packet.state} · {packet.verdict} · {packet.outcome}</span></summary>
      {packet.designGate === "approved" ? <p className="testownergate approved"><b>Independent design review</b> PASS for this exact bounded packet.</p> : null}
      {packet.designGate === "rejected" ? <p className="testownergate rejected"><b>Independent design review required</b> Risk {packet.risk} must not run until a separate testing agent returns PASS.<button type="button" data-review-test="" onClick={() => actions.queueDiscussion(packet.storyId)}>Discuss</button></p> : null}
      {packet.snag ? <p className="testsnag"><b>Snag</b> {packet.snag}</p> : null}
      {packet.facts.length ? <dl className="testreviewfacts">{packet.facts.map((fact: PlainRecord) => <Fragment key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></Fragment>)}</dl> : null}
      <Markdown className="storymd" html={packet.bodyHtml} />
      <small>{packet.author || "unknown author"} · {packet.createdAt || "undated"} · {packet.workstreamId}</small>
    </details>
  );
}

function CreateTest({ action }: { action?: PlainRecord | null }) {
  const actions = usePanelActions();
  if (!action) return null;
  if (action.queued) return <section className="createtestcallout queued"><b>Test design queued</b><span>{action.provider} · fingerprint {action.fingerprint}</span></section>;
  return <section className="createtestcallout"><b>Review needs stronger evidence</b><span>No bounded test-review packet is recorded.</span><button type="button" data-create-test={action.index} onClick={(event) => void actions.createTest(action.index, event.currentTarget)}>Create bounded test</button></section>;
}

function Facts({ facts }: { facts: PlainRecord[] }) {
  return <div className="kv">{facts.map((fact, index) => <Fragment key={`${fact.label}-${index}`}><span>{fact.label}</span><b>{fact.value}</b></Fragment>)}</div>;
}

function WorkCard({ work }: { work: PlainRecord }) {
  return <div className={`workcard ${work.state}${work.stale ? " stale" : ""}`}><b>{work.agent} · {work.stateText}</b>{work.task}<small>{work.progress}{work.checkpoint}<br />updated {work.updatedAt} · stale after {work.staleAt}</small></div>;
}

function DeepLink({ value }: { value?: string }) {
  const actions = usePanelActions();
  const [label, setLabel] = useState("Copy link");
  if (!value) return null;
  const copy = async () => setLabel(await actions.copyStoryLink(value));
  return <div className="deeplink"><label>Share this object<input type="text" readOnly value={value} /></label><button type="button" data-copy-story-link="" onClick={() => void copy()}>{label}</button></div>;
}

function StorySection({ section }: { section: PlainRecord }) {
  if (section.content) return <section className={section.className} data-story-section={section.key}><h3>{section.title}</h3><Markdown className="storymd" html={section.content} /></section>;
  return <section className={section.className} data-story-section={section.key}><h3>{section.title}</h3><p className="storysectionmissing">{section.missing}</p></section>;
}

function StoryAccordion({ section }: { section: PlainRecord }) {
  const actions = usePanelActions();
  const [open, setOpen] = useState(Boolean(section.open));
  const [body, setBody] = useState<PlainRecord | null>(null);
  const [loading, setLoading] = useState<boolean>();
  const load = async () => {
    if (!section.full || loading || body?.ok) return;
    setLoading(true);
    setBody(await actions.loadStoryBody(section.storyId));
    setLoading(false);
  };
  // A document is open from the start; a story is read when it is opened.
  useEffect(() => { if (section.open) void load(); }, []);
  const toggle = () => {
    setOpen(!open);
    if (!open) void load();
  };
  let contents = section.content ? <Markdown className="storymd" html={section.content} /> : <p className="storysectionmissing">{section.missing}</p>;
  if (section.full) {
    if (body?.ok) contents = <Markdown className="storymd storyfull" html={body.html} />;
    else contents = <p className="storysectionmissing" data-story-body={section.storyId} data-loading={loading}>{body && !body.ok ? "Could not load the story body." : "Loading story…"}</p>;
  }
  return <section className={section.className}><button type="button" data-story-accordion={section.key} aria-expanded={open} onClick={toggle}>{section.title}</button><div data-story-accordion-panel={section.key} hidden={!open}>{contents}</div></section>;
}

function Dependencies({ groups, ...place }: { groups: PlainRecord[]; id?: string; className?: string }) {
  const actions = usePanelActions();
  return <div {...place}>{groups.map((group) => <Fragment key={group.label}><h4>{group.label}</h4>{group.items.map((item: PlainRecord) => <button data-j={item.index} key={`${group.label}-${item.index}-${item.text}`} onClick={() => actions.openNode(item.index)}><i style={{ background: `var(--${item.group},var(--faint))` }} />{item.text}</button>)}</Fragment>)}</div>;
}

function StoryLinks({ links }: { links: PlainRecord[] }) {
  const actions = usePanelActions();
  const [opened, setOpened] = useState<Record<string, string>>({});
  const open = async (id: string) => {
    setOpened((current) => ({ ...current, [id]: "loading" }));
    const result = await actions.openItem(id);
    setOpened((current) => ({ ...current, [id]: result }));
  };
  return <>{links.map((link) => link.kind === "read"
    ? <button className="story" type="button" data-read-item={link.id} key={link.key} onClick={(event) => actions.readItem(link.id, event.currentTarget)}>read story</button>
    : link.kind === "open"
    ? <button className="story" type="button" data-open-item={link.id} disabled={opened[link.id] === "loading" || opened[link.id] === "opened"} key={link.key} onClick={() => void open(link.id)}>{opened[link.id] === "opened" ? "file opened" : opened[link.id] === "failed" ? "could not open" : "open file"}</button>
    : <a className="story" href={link.href} target={link.target} rel={link.rel} key={link.key}>{link.text}{link.external ? <> <SymbolIcon name="arrow-up-right" /></> : null}</a>)}</>;
}

function Historical({ questions }: { questions: PlainRecord[] }) {
  if (!questions.length) return null;
  return <section className="historicalquestions"><h3>Historical questions</h3>{questions.map((question) => <article className="historicalquestion" key={question.id}><h4>Historical owner question</h4><b>{question.owner}</b><p>{question.prompt}</p><small>{question.storyId} → {question.canonicalTarget} · {question.sourceReason}</small></article>)}</section>;
}

function NormalStory({ model }: { model: StoryPanelModel }) {
  return (
    <>
      <CreateTest action={model.createTest} />
      {model.testReviews.length ? <section className="testreviews"><h3>Test reviews</h3>{model.testReviews.map((packet) => <TestReview packet={packet} key={packet.key} />)}</section> : null}
      <Facts facts={model.facts} />
      <StoryChecks id={model.node.id} />
      {model.work.map((work, index) => <WorkCard work={work} key={`${work.agent}-${index}`} />)}
      {model.decisions.map((decision) => <DecisionCard decision={decision} key={`${decision.question.id}-${decision.revision}`} />)}
      <Historical questions={model.historicalQuestions} />
      <Planning planning={model.planning} />
      <DeepLink value={model.deepLink} />
      {model.sections.map((section) => section.accordion ? <StoryAccordion section={section} key={section.key} /> : <StorySection section={section} key={section.key} />)}
      <StoryLinks links={model.links} />
      <Dependencies id="deps" groups={model.dependencies} />
    </>
  );
}

function OpenQuestions({ model }: { model: StoryPanelModel }) {
  return (
    <>
      {model.blocker ? <div className="questionblocker" role="status"><strong>Blocked — answer required</strong><span>{model.blocker.text}</span></div> : null}
      {model.questions.map((question) => <QuestionCard question={question} key={question.id} />)}
    </>
  );
}

function ReferenceStory({ model }: { model: StoryPanelModel }) {
  return <>{model.sections[0] ? <StoryAccordion section={model.sections[0]} /> : null}<DeepLink value={model.deepLink} /><StoryLinks links={model.links} /></>;
}

export function StoryBody({ model }: { model: StoryPanelModel }) {
  const actions = usePanelActions();
  return (
    <>
      {model.reference ? null : <OpenQuestions model={model} />}
      {model.linkList.length ? <section data-selected-link-list=""><Dependencies className="selectedlinklist" groups={[{ label: "Related stories off the map", items: model.linkList }]} /></section> : null}
      {model.node.canEdit ? <button className="story" type="button" data-edit-story={model.node.id} onClick={(event) => actions.editStory(model.index, event.currentTarget)}>Edit story</button> : null}
      <Insight insight={model.insight} />
      <Journeys links={model.journeys} />
      {model.reference ? <ReferenceStory model={model} /> : <NormalStory model={model} />}
    </>
  );
}

export function StoryFooter({ model }: { model: StoryPanelModel }) {
  const actions = usePanelActions();
  const footer = model.footer;
  const [menu, setMenu] = useState(false);
  if (!footer) return null;
  const choose = (provider: string) => {
    setMenu(false);
    void actions.queueDiscussion(model.node.id, provider);
  };
  return (
    <div className="questionqueuefooter" data-story-actions="" data-question-queue={footer.questionCount ? "" : undefined} aria-busy={footer.pending || undefined}>
      <div className="actionstatus">
        {footer.questionCount ? <span data-question-queue-status="">{footer.queueStatus}</span> : null}
        <span data-discussion-status="">{footer.discussionStatus}</span>
        {footer.viewsBehind ? <span className="viewsbehind" role="status" data-views-behind="">{footer.viewsBehind}</span> : null}
      </div>
      <div className="dossieractions">
        {footer.questionCount ? <button type="button" data-question-submit="" disabled={!footer.canSubmit} aria-disabled={!footer.canSubmit} onClick={() => void actions.submitQuestions()}>{footer.pending ? "Providing…" : `Provide ${footer.questionCount === 1 ? "answer" : `${footer.questionCount} answers`}`}</button> : null}
        <div className="chatsplit" data-chat-split="">
          <button type="button" data-chat-primary="" data-provider={footer.provider} disabled={!footer.discussionReady || footer.discussionBusy} onClick={() => void actions.queueDiscussion(model.node.id, footer.provider)}>Chat · {footer.provider === "claude" ? "Claude" : "Codex"}</button>
          <button type="button" data-chat-overflow="" aria-label="Choose discussion provider" aria-expanded={menu} disabled={!footer.discussionReady || footer.discussionBusy} onClick={() => setMenu((open) => !open)}>…</button>
          <div className="chatmenu" data-chat-menu="" hidden={!menu}><button type="button" data-chat-provider="codex" onClick={() => choose("codex")}>Codex</button><button type="button" data-chat-provider="claude" onClick={() => choose("claude")}>Claude</button></div>
        </div>
      </div>
    </div>
  );
}
