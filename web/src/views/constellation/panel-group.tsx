import { Markdown } from "./panel-markdown";
import type { GroupPanelModel, PlainRecord } from "./panel-model";
import { usePanelActions } from "./panel";

export function GroupIdentity({ model }: { model: GroupPanelModel }) {
  return (
    <>
      <h2>{model.identity.title}</h2>
      <p className="dossiersummary">{model.identity.summary}</p>
    </>
  );
}

function StuckStory({ story }: { story: PlainRecord }) {
  const actions = usePanelActions();
  return (
    <article className="groupstuck">
      <button type="button" data-j={story.index} onClick={() => actions.openNode(story.index)}>
        <b>{story.title}</b> · {story.status}
      </button>
      {story.blockers ? (
        <div><b>Declared blockers</b><Markdown className="storymd" html={story.blockers} /></div>
      ) : null}
      {story.work.length ? (
        <div>
          <b>Blocked agent work</b>
          <ul>{story.work.map((entry: PlainRecord, index: number) => (
            <li key={`${entry.agent}-${index}`}>{entry.agent}: {entry.task}{entry.blockedBy?.length ? ` · waiting on ${entry.blockedBy.join(", ")}` : ""}</li>
          ))}</ul>
        </div>
      ) : null}
      {story.unmet.length ? (
        <div><b>Unmet prerequisites</b><ul>{story.unmet.map((title: string) => <li key={title}>{title}</li>)}</ul></div>
      ) : null}
      {story.nextAction ? (
        <div><b>Next action</b><Markdown className="storymd" html={story.nextAction} /></div>
      ) : null}
    </article>
  );
}

export function GroupBody({ model }: { model: GroupPanelModel }) {
  const progress = model.progress;
  return (
    <>
      <p>
        {model.remaining ? <><span className="foundationcount" title={`${model.remaining} unfinished foundational ${model.remaining === 1 ? "story" : "stories"}`}>{model.remaining} F</span>{" "}</> : null}
        {model.shipped}/{model.total} delivery stories shipped
      </p>
      <ul className="groupstatus">
        <li>{progress.declaredBlockers} stories with declared blocker notes</li>
        <li>{progress.blockedTasks} blocked agent-work records</li>
        <li>{progress.unmetPrerequisites} stories with unmet prerequisites</li>
        <li>{progress.workStories} stories with agent work</li>
        {progress.checkpointTotal
          ? <li>{progress.checkpointDone}/{progress.checkpointTotal} reported checkpoints</li>
          : <li>Checkpoint progress not estimated</li>}
      </ul>
      <section className="groupstucklist">
        <h3>Blockers and next actions</h3>
        {model.stuck.length
          ? model.stuck.map((story) => <StuckStory key={story.id} story={story} />)
          : <p>No declared blockers, blocked agent-work records, or unmet prerequisites in this group.</p>}
      </section>
      <details open><summary>Purpose &amp; details</summary><Markdown {...model.purpose} /></details>
      <details open><summary>Plans</summary><Markdown {...model.plans} /></details>
      {model.source ? <p><a className="story" href={model.source.href}>Open {model.source.label} source</a></p> : null}
    </>
  );
}
