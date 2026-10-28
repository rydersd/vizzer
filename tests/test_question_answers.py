import json

import pytest

from vizzer.config import Config, DEFAULTS, deep_merge
from vizzer.model import (
    Graph, Item, OwnerQuestion, OwnerQuestionOption,
    OwnerQuestionRecommendation, owner_question_fingerprint,
)
from vizzer.question_answers import (
    QuestionAnswerConflict, QuestionAnswerError, append_answer, append_answers,
    read_answers, reconcile_answers,
)


def _cfg(path="vizzer/question-answers.json"):
    return Config(data=deep_merge(DEFAULTS, {"questions": {"answers_path": path}}))


def _question(prompt="Which route wins?", question_id="question:route"):
    return OwnerQuestion(
        id=question_id,
        story_id="story:a",
        owner="Ryder",
        prompt=prompt,
        options=[
            OwnerQuestionOption("shared", "Shared", "One portable contract."),
            OwnerQuestionOption("native", "Native", "Deeper vendor coupling."),
        ],
        recommendation=OwnerQuestionRecommendation(
            "shared", "It keeps the protocol model-neutral."
        ),
        falsifier="A required provider cannot express the shared contract.",
        evidence=["docs/architecture.md:12"],
    )


def _graph(question=None):
    questions = [] if question is None else [question]
    return Graph(items=[Item(id="story:a", title="A")], owner_questions=questions)


def test_answer_ledger_snapshots_question_and_reconciles_decision(tmp_path):
    question = _question()
    graph = _graph(question)

    ledger, decision = append_answer(
        graph, _cfg(), tmp_path, question.id,
        expected_revision=0,
        expected_fingerprint=owner_question_fingerprint(question),
        kind="option", option_id="shared",
    )

    assert ledger["revision"] == 1
    event = ledger["answers"][0]
    assert event["question"]["prompt"] == question.prompt
    assert event["question"]["options"][0]["id"] == "shared"
    assert event["fingerprint"] == owner_question_fingerprint(question)
    assert decision.question == question
    assert decision.option_id == "shared"

    rebuilt = _graph(_question())
    assert reconcile_answers(rebuilt, _cfg(), tmp_path) == [
        "accepted decision question:route revision 1 is not journaled in its "
        "source story"
    ]
    assert rebuilt.owner_questions == []
    assert len(rebuilt.owner_decisions) == 1
    assert rebuilt.owner_decisions[0].question.prompt == question.prompt
    assert rebuilt.owner_decisions[0].revision == 1

    # The derived graph round trip preserves decisions independently of opens.
    round_tripped = Graph.from_dict(json.loads(rebuilt.dumps()))
    assert round_tripped.owner_questions == []
    assert round_tripped.owner_decisions == rebuilt.owner_decisions


def test_batch_answers_are_one_validated_atomic_ledger_write(tmp_path):
    first = _question(question_id="question:first")
    second = _question(question_id="question:second")
    graph = Graph(
        items=[Item(id="story:a", title="A")],
        owner_questions=[first, second],
    )
    payload = [
        {"questionId": first.id,
         "expectedFingerprint": owner_question_fingerprint(first),
         "kind": "option", "optionId": "shared", "text": None},
        {"questionId": second.id,
         "expectedFingerprint": owner_question_fingerprint(second),
         "kind": "freeform", "optionId": None, "text": "Use the adapter."},
    ]

    ledger, decisions = append_answers(
        graph, _cfg(), tmp_path, payload, expected_revision=0,
    )

    assert ledger["revision"] == 2
    assert [entry["revision"] for entry in ledger["answers"]] == [1, 2]
    assert [decision.question.id for decision in decisions] == [
        first.id, second.id,
    ]

    invalid_root = tmp_path / "invalid"
    invalid = [*payload]
    invalid[1] = {**invalid[1], "kind": "option", "optionId": "invented",
                  "text": None}
    with pytest.raises(QuestionAnswerError, match="current option"):
        append_answers(
            graph, _cfg(), invalid_root, invalid, expected_revision=0,
        )
    assert not (invalid_root / "vizzer/question-answers.json").exists()


def test_changed_question_fingerprint_reopens_without_erasing_history(tmp_path):
    original = _question()
    append_answer(
        _graph(original), _cfg(), tmp_path, original.id,
        expected_revision=0,
        expected_fingerprint=owner_question_fingerprint(original),
        kind="freeform", text="Use an adapter boundary.",
    )
    revised = _question(prompt="Which adapter boundary wins?")
    rebuilt = _graph(revised)

    assert reconcile_answers(rebuilt, _cfg(), tmp_path) == []
    assert rebuilt.owner_questions == [revised]
    assert rebuilt.owner_decisions == []
    ledger, _ = read_answers(_cfg(), tmp_path)
    assert ledger["revision"] == 1
    assert ledger["answers"][0]["question"]["prompt"] == original.prompt


def test_revision_and_fingerprint_compare_and_swap_prevent_stale_answers(tmp_path):
    first = _question(question_id="question:first")
    append_answer(
        _graph(first), _cfg(), tmp_path, first.id,
        expected_revision=0,
        expected_fingerprint=owner_question_fingerprint(first),
        kind="option", option_id="shared",
    )
    second = _question(question_id="question:second")

    with pytest.raises(QuestionAnswerConflict, match="stale question answer revision"):
        append_answer(
            _graph(second), _cfg(), tmp_path, second.id,
            expected_revision=0,
            expected_fingerprint=owner_question_fingerprint(second),
            kind="option", option_id="shared",
        )

    with pytest.raises(QuestionAnswerConflict, match="stale question fingerprint"):
        append_answer(
            _graph(second), _cfg(), tmp_path, second.id,
            expected_revision=1,
            expected_fingerprint="0" * 64,
            kind="option", option_id="shared",
        )

    ledger, _ = read_answers(_cfg(), tmp_path)
    assert ledger["revision"] == 1
    assert len(ledger["answers"]) == 1


def test_answer_validation_and_malformed_ledger_fail_open(tmp_path):
    question = _question()
    with pytest.raises(QuestionAnswerError, match="current option"):
        append_answer(
            _graph(question), _cfg(), tmp_path, question.id,
            expected_revision=0,
            expected_fingerprint=owner_question_fingerprint(question),
            kind="option", option_id="invented",
        )
    with pytest.raises(QuestionAnswerError, match="1..2000"):
        append_answer(
            _graph(question), _cfg(), tmp_path, question.id,
            expected_revision=0,
            expected_fingerprint=owner_question_fingerprint(question),
            kind="freeform", text="   ",
        )

    path = tmp_path / "vizzer/question-answers.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text('{"schema":1,"revision":4,"answers":[]}', encoding="utf-8")
    graph = _graph(question)
    warnings = reconcile_answers(graph, _cfg(), tmp_path)
    assert graph.owner_questions == [question]
    assert graph.owner_decisions == []
    assert len(warnings) == 1
    assert "question answers ignored" in warnings[0]


def test_answers_path_cannot_escape_project_or_follow_leaf_symlink(tmp_path):
    with pytest.raises(QuestionAnswerError, match="inside the project"):
        read_answers(_cfg("../answers.json"), tmp_path)

    outside = tmp_path / "outside.json"
    outside.write_text("do not overwrite", encoding="utf-8")
    ledger = tmp_path / "vizzer/question-answers.json"
    ledger.parent.mkdir()
    ledger.symlink_to(outside)
    with pytest.raises(QuestionAnswerError, match="not a symlink"):
        read_answers(_cfg(), tmp_path)
    assert outside.read_text(encoding="utf-8") == "do not overwrite"


def _planned_question():
    question = _question(question_id="question:coverage")
    question.testing_plan = [
        {"id": "single", "action": "Join one path", "expected": "One undo restores it."},
        {"id": "mixed", "action": "Join a path and a group", "expected": "Group semantics shown."},
    ]
    return question


def test_testing_plan_selection_is_recorded_and_journaled_as_coverage_not_evidence(tmp_path):
    from vizzer.decision_journal import render_evolution_event

    question = _planned_question()
    ledger, decision = append_answer(
        _graph(question), _cfg(), tmp_path, question.id,
        expected_revision=0, expected_fingerprint=owner_question_fingerprint(question),
        kind="option", option_id="shared", included_case_ids=["mixed"],
    )

    assert ledger["answers"][0]["includedCaseIds"] == ["mixed"]
    assert ledger["answers"][0]["question"]["testing_plan"] == question.testing_plan
    rebuilt = _graph(_planned_question())
    reconcile_answers(rebuilt, _cfg(), tmp_path)
    assert rebuilt.owner_decisions[0].included_case_ids == ["mixed"]
    event = render_evolution_event(decision)
    assert "Included · `mixed`" in event and "Excluded · `single`" in event
    assert "No test execution or pass is certified" in event


@pytest.mark.parametrize("planned,selected", [
    (True, None), (True, ["unknown"]), (True, ["single", "single"]), (True, [3]),
    (False, []),
])
def test_testing_plan_selection_fails_closed(tmp_path, planned, selected):
    question = _planned_question() if planned else _question()
    with pytest.raises(QuestionAnswerError):
        append_answer(
            _graph(question), _cfg(), tmp_path, question.id,
            expected_revision=0, expected_fingerprint=owner_question_fingerprint(question),
            kind="option", option_id="shared", included_case_ids=selected,
        )
    assert not (tmp_path / "vizzer/question-answers.json").exists()


def test_question_without_plan_keeps_its_historical_fingerprint():
    import hashlib
    from dataclasses import asdict

    question = _question()
    payload = asdict(question)
    payload.pop("testing_plan")
    legacy = hashlib.sha256(json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")).hexdigest()

    assert owner_question_fingerprint(question) == legacy
    assert owner_question_fingerprint(_planned_question()) != owner_question_fingerprint(
        _question(question_id="question:coverage"))


def test_answer_ledger_union_keeps_both_branches_and_refuses_a_split_answer(tmp_path):
    from vizzer.question_answers import union_answer_ledger_texts

    first, second = _question(question_id="question:first"), _question(question_id="question:second")
    graph = Graph(items=[Item(id="story:a", title="A")], owner_questions=[first, second])
    path = tmp_path / "vizzer/question-answers.json"

    def answer(question, revision, option):
        append_answer(graph, _cfg(), tmp_path, question.id, expected_revision=revision,
                      expected_fingerprint=owner_question_fingerprint(question),
                      kind="option", option_id=option)
        return path.read_text(encoding="utf-8")

    base = answer(first, 0, "shared")
    ours = answer(second, 1, "shared")
    path.write_text(base, encoding="utf-8")
    theirs = answer(second, 1, "native")

    assert json.loads(union_answer_ledger_texts(base, ours))["revision"] == 2
    with pytest.raises(QuestionAnswerError, match="revision 2"):
        union_answer_ledger_texts(ours, theirs)
