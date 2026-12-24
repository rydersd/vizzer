import { Fragment, useLayoutEffect, useRef, type ChangeEvent, type FormEvent } from "react";

import type { PlainRecord } from "./panel-model";
import { usePanelActions } from "./panel";

export function FeedbackIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
      <path d="M2.5 3h11v7.5H8l-3.5 2.5v-2.5h-2z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

function FeedbackButton({ questionId, panelId, label, text, open, optionId }: {
  questionId: string;
  panelId: string;
  label: string;
  text: string;
  open: boolean;
  optionId?: string;
}) {
  const actions = usePanelActions();
  const attributes = optionId === undefined
    ? { "data-question-feedback": "" }
    : { "data-option-feedback": optionId };
  return (
    <button
      type="button"
      className={`questionfeedback${text.trim() ? " has-comment" : ""}`}
      {...attributes}
      aria-controls={panelId}
      aria-expanded={open}
      aria-label={label}
      title={label}
      onClick={() => actions.toggleQuestionComment(questionId, optionId)}
    >
      <FeedbackIcon />
    </button>
  );
}

export function TestingPlan({ questionId, cases, selected, disabled = true, revision = false }: {
  questionId: string;
  cases: PlainRecord[];
  selected: string[];
  disabled?: boolean;
  revision?: boolean;
}) {
  const actions = usePanelActions();
  if (!cases.length) return null;
  const change = (id: string, checked: boolean) => {
    const next = new Set(selected || []);
    if (checked) next.add(id); else next.delete(id);
    actions.updatePlanCases(questionId, [...next], revision);
  };
  return (
    <section className="testingplan" aria-label="Testing plan">
      <strong>Testing plan</strong>
      <p>Checked cases are included in the plan. This does not record that a test ran or passed.</p>
      {cases.map((testCase) => (
        <label key={testCase.id}>
          <input type="checkbox" data-plan-case="" value={testCase.id} checked={selected.includes(testCase.id)} disabled={disabled} onChange={(event) => change(testCase.id, event.currentTarget.checked)} />
          <span>{testCase.action}<small>Expected: {testCase.expected}</small></span>
        </label>
      ))}
    </section>
  );
}

function QuestionStory({ story }: { story: PlainRecord }) {
  if (story.mode === "missing") return <p className="questionstory missing" role="status">This question names no story.</p>;
  if (story.mode === "static") return <p className="questionstory"><span>Story <code>{story.slug}</code> · open the served view (vizzer serve) to read it inline.</span></p>;
  return (
    <p className="questionstory" data-question-story-row={story.id}>
      <button type="button" className="questionstorybtn" data-open-question-story={story.id}>Read story: {story.slug}</button>{" "}
      <span className="questionstorystatus" aria-live="polite" />
    </p>
  );
}

function Option({ question, option, index }: { question: PlainRecord; option: PlainRecord; index: number }) {
  const actions = usePanelActions();
  const id = `${question.token}-option-${index}`;
  const panelId = `${question.token}-oc-${index}`;
  const comment = question.draft.comments?.[option.id] || "";
  const open = Boolean(question.openComments?.includes(option.id));
  return (
    <div className="questionoptionrow">
      <input
        className="questionradio"
        type="radio"
        id={id}
        name={`${question.token}-answer`}
        value={option.id}
        data-question-option=""
        checked={question.draft.kind === "option" && question.draft.optionId === option.id}
        disabled={!question.writable}
        onChange={() => actions.chooseQuestionOption(question.id, option.id)}
      />
      <label className="questionoption" htmlFor={id}>
        <b>{option.label}{option.id === question.recommendation.optionId ? <> <em>recommended</em></> : null}</b>
        <span>{option.tradeoff}</span>
      </label>
      <FeedbackButton questionId={question.id} panelId={panelId} label={`Comment on “${option.label}”`} text={comment} open={open} optionId={option.id} />
      <div className="questionfeedbackpanel" id={panelId} hidden={!open}>
        <label htmlFor={`${panelId}-text`}>Your comment on “{option.label}”</label>
        <textarea id={`${panelId}-text`} maxLength={2000} data-option-comment={option.id} disabled={!question.writable} value={comment} onChange={(event) => actions.updateQuestionComment(question.id, option.id, event.currentTarget.value)} />
      </div>
    </div>
  );
}

export function QuestionCard({ question }: { question: PlainRecord }) {
  const actions = usePanelActions();
  const questionPanelId = `${question.token}-qc`;
  const customId = `${question.token}-custom`;
  const custom = question.draft.kind === "freeform";
  const questionOpen = Boolean(question.openComments?.includes(""));
  const words = useRef<HTMLTextAreaElement>(null);
  const text = question.draft.text || "";
  useLayoutEffect(() => {
    if (custom && words.current) actions.fitQuestionText(words.current);
  }, [actions, custom, text]);
  const submit = (event: FormEvent) => event.preventDefault();
  const focus = () => actions.focusQuestion(question.id);
  const chooseCustom = () => actions.chooseQuestionCustom(question.id, `${question.token}-text`);
  const updateText = (event: ChangeEvent<HTMLTextAreaElement>) => actions.updateQuestionText(question.id, event.currentTarget.value);
  return (
    <form className="questioncard" data-question-id={question.id} onSubmit={submit} onFocusCapture={focus}>
      <QuestionStory story={question.story} />
      <fieldset disabled={!question.writable || question.pending}>
        <legend>
          <strong>decision required · {question.owner}</strong>
          <span className="questiontitle">
            <h3>{question.prompt}</h3>
            <FeedbackButton questionId={question.id} panelId={questionPanelId} label="Comment on the question" text={question.draft.comment || ""} open={questionOpen} />
          </span>
        </legend>
        <div className="questionfeedbackpanel" id={questionPanelId} hidden={!questionOpen}>
          <label htmlFor={`${questionPanelId}-text`}>Your comment on the question</label>
          <textarea id={`${questionPanelId}-text`} maxLength={2000} data-question-comment="" disabled={!question.writable} value={question.draft.comment || ""} onChange={(event) => actions.updateQuestionComment(question.id, "", event.currentTarget.value)} />
        </div>
        {question.note ? <p className="questionnote" role="status" data-question-note="">{question.note}</p> : null}
        {question.problems.length ? <p className="questionproblem" role="note"><strong>needs attention</strong> · {question.problems.join(", ")}</p> : null}
        {question.draft.planChanged ? <p className="questionnote" role="alert">The testing plan changed. Review the current cases and choose your answer again.</p> : null}
        <TestingPlan questionId={question.id} cases={question.testingPlan} selected={question.draft.includedCaseIds || []} disabled={!question.writable} />
        <div className="questionoptions">
          {question.options.map((option: PlainRecord, index: number) => <Option key={option.id} question={question} option={option} index={index} />)}
          <div>
            <input className="questionradio" type="radio" id={customId} name={`${question.token}-answer`} value="__freeform" data-question-custom="" checked={custom} disabled={!question.writable} onChange={chooseCustom} />
            <label className="questionoption" htmlFor={customId}><b>Suggest something else</b><span>Record a different owner direction in your own words.</span></label>
          </div>
        </div>
        <div className="questioncustom" hidden={!custom}>
          <button type="button" data-question-edit="" onClick={() => actions.editQuestion(question.id, `${question.token}-text`)}>Edit in Markdown panel</button>
          <label htmlFor={`${question.token}-text`}>Your suggestion · Markdown supported</label>
          <textarea ref={words} id={`${question.token}-text`} maxLength={2000} data-question-text="" disabled={!custom || !question.writable} value={text} onFocus={() => actions.ensureQuestionCustom(question.id)} onClick={() => actions.editQuestion(question.id, `${question.token}-text`)} onChange={updateText} />
        </div>
        <div className="recommendation">recommended · {question.recommendationLabel} — {question.recommendation.rationale}</div>
        <small>falsifier · {question.falsifier}<br />evidence<br />{question.evidence.map((value: string, index: number) => <Fragment key={`${value}-${index}`}><code>{value}</code>{index < question.evidence.length - 1 ? <br /> : null}</Fragment>)}</small>
        <div className={`questionstatus${question.ready ? " ready" : ""}`} aria-live="polite">{question.status}</div>
      </fieldset>
    </form>
  );
}
