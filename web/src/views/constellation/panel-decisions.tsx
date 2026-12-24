import { Fragment } from "react";

import { Markdown } from "./panel-markdown";
import type { PlainRecord } from "./panel-model";
import { usePanelActions } from "./panel";
import { TestingPlan } from "./panel-questions";

function OwnerComments({ comments }: { comments: PlainRecord[] }) {
  if (!comments.length) return null;
  return (
    <ul className="ownercomments" aria-label="Owner comments">
      {comments.map((comment, index) => <li key={`${comment.label}-${index}`}><b>{comment.label}</b> · {comment.text}</li>)}
    </ul>
  );
}

function Superseded({ answers }: { answers: PlainRecord[] }) {
  if (!answers.length) return null;
  return (
    <details className="supersededanswers">
      <summary>superseded answers · {answers.length}</summary>
      {answers.map((answer, index) => (
        <div className="supersededanswer" key={`${answer.revision}-${index}`}>
          r{answer.revision} · {answer.choice || ""} <small>recorded {answer.answeredAt || ""} · {answer.answeredBy || "owner"}</small>
        </div>
      ))}
    </details>
  );
}

function ReviseAnswer({ decision }: { decision: PlainRecord }) {
  const actions = usePanelActions();
  const revise = decision.revise;
  if (!revise) return null;
  const update = (field: string, value: unknown) => actions.updateRevision(decision.question.id, field, value);
  return (
    <details
      className="reviseanswer"
      data-revise-question={decision.question.id}
      data-revise-revision={decision.revision || 1}
      data-revise-fingerprint={decision.fingerprint || ""}
      open={revise.open}
    >
      <summary>revise answer{decision.superseded.length ? ` · ${decision.superseded.length} superseded` : ""}</summary>
      <div>
        {decision.question.options.map((option: PlainRecord, index: number) => (
          <Fragment key={option.id}>
            <label><input type="radio" name={revise.token} value={option.id} checked={revise.kind === "option" && revise.optionId === option.id} onChange={() => update("choice", option.id)} /> {option.label}</label>
            {index < decision.question.options.length - 1 ? <br /> : null}
          </Fragment>
        ))}
        <br />
        <label><input type="radio" name={revise.token} value="__freeform" checked={revise.kind === "freeform"} onChange={() => update("choice", "__freeform")} /> Suggest something else</label>
        <TestingPlan questionId={decision.question.id} cases={decision.question.testingPlan} selected={revise.includedCaseIds || []} disabled={false} revision />
        <textarea maxLength={2000} data-revise-text="" aria-label="Your corrected suggestion" value={revise.text || ""} onChange={(event) => update("text", event.currentTarget.value)} />
        <label>Comment on the question<textarea maxLength={2000} data-revise-comment="" value={revise.comment || ""} onChange={(event) => update("comment", event.currentTarget.value)} /></label>
        {decision.question.options.map((option: PlainRecord) => (
          <label key={option.id}>Comment on {option.label}<textarea maxLength={2000} data-revise-option-comment={option.id} value={revise.comments?.[option.id] || ""} onChange={(event) => actions.updateRevisionOptionComment(decision.question.id, option.id, event.currentTarget.value)} /></label>
        ))}
        <button type="button" data-revise-submit="" disabled={revise.pending} onClick={() => void actions.submitRevision(decision.question.id, decision.revision || 1, decision.fingerprint || "")}>Record correction</button>{" "}
        <span className="revisestatus" aria-live="polite">{revise.status || ""}</span>
      </div>
    </details>
  );
}

export function DecisionCard({ decision }: { decision: PlainRecord }) {
  return (
    <div className="questioncard answered">
      <strong>answered · {decision.answeredBy || decision.question.owner || "owner"}{decision.supersedes ? " · corrected" : ""}</strong>
      <h3>{decision.question.prompt}</h3>
      <div className="acceptedanswer">
        {decision.kind === "option" ? <>accepted option · {decision.chosen || ""}</> : <Markdown className="storymarkdown" html={decision.chosenHtml} />}
      </div>
      <OwnerComments comments={decision.comments} />
      <Superseded answers={decision.superseded} />
      {decision.note ? <p className="questionnote" role="status" data-question-note="">{decision.note}</p> : null}
      <TestingPlan questionId={decision.question.id} cases={decision.question.testingPlan} selected={decision.includedCaseIds || []} />
      <small>recorded {decision.answeredAt || ""} · decision r{decision.revision || 1} · fingerprint <code>{(decision.fingerprint || "").slice(0, 12)}</code></small>
      <ReviseAnswer decision={decision} />
    </div>
  );
}
