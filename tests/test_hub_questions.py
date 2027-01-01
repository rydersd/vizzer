"""The hub's owner-question inventory comes from source files, not a built graph."""
import json
from pathlib import Path

from vizzer import hub_questions, hub_registry
from vizzer.activity import _repair_question_fields
from vizzer.model import (
    owner_question_fingerprint,
    owner_question_from_dict,
    owner_question_to_dict,
)


def question(question_id, story_id="story:known", **changes):
    value = {
        "id": question_id,
        "storyId": story_id,
        "owner": "Ryder",
        "prompt": f"Choose for {question_id}?",
        "options": [
            {"id": "first", "label": "First", "tradeoff": "Fast, but narrow."},
            {"id": "second", "label": "Second", "tradeoff": "Broad, but slower."},
        ],
        "recommendation": {"optionId": "first", "rationale": "It is reversible."},
        "default": "Use First until Ryder answers.",
        "falsifier": "The narrow path blocks delivery.",
        "evidence": ["product-spec/stories/known.md"],
        "raisedAt": "2026-12-25T12:00:00Z",
    }
    value.update(changes)
    return value


def parsed(raw):
    repaired, _ = _repair_question_fields(raw)
    return owner_question_from_dict(repaired)


def answer(raw, revision=1):
    current = parsed(raw)
    return {
        "revision": revision,
        "questionId": current.id,
        "question": owner_question_to_dict(current),
        "fingerprint": owner_question_fingerprint(current),
        "answeredAt": "2026-12-25T13:00:00Z",
        "answeredBy": "owner",
        "kind": "option",
        "optionId": "first",
        "text": None,
    }


def make_project(root: Path, questions, answers=(), *, aliases=None):
    (root / "vizzer").mkdir(parents=True)
    config = '[project]\nname = "Questions"\n\n[activity]\npath = "vizzer/active-work.json"\n'
    if aliases is not None:
        config += '\n[render]\nstory_aliases = "vizzer/story-aliases.json"\n'
    (root / "vizzer/vizzer.toml").write_text(config)
    (root / "vizzer/active-work.json").write_text(json.dumps({
        "schema": 1, "work": [], "questions": questions,
    }, indent=2) + "\n")
    (root / "vizzer/question-answers.json").write_text(json.dumps({
        "schema": 1,
        "revision": max((entry["revision"] for entry in answers), default=0),
        "answers": list(answers),
    }, indent=2) + "\n")
    (root / "vizzer/vizzer-graph.json").write_text(json.dumps({
        "items": [{"id": "story:known", "status": "building"}],
    }))
    if aliases is not None:
        (root / "vizzer/story-aliases.json").write_text(json.dumps(aliases))
    return hub_registry.Project("project-id", "Questions", root)


def test_every_open_question_is_listed_with_the_reason_it_was_hidden(tmp_path):
    open_question = question("question:open")
    answered = question("question:answered")
    wrong_options = question("question:wrong-options", options=[
        {"id": "only", "label": "Only", "tradeoff": "No real choice."},
    ])
    wrong_evidence = question("question:wrong-evidence", evidence="not a list")
    duplicate = dict(open_question, prompt="A duplicate copy?")
    unknown = question("question:unknown", "story:not-built")
    historical = question("question:historical", "story:retired")
    aliases = {
        "schema": 1,
        "aliases": {"story:retired": "story:known"},
        "historical_question_ids": ["question:historical"],
        "historical_questions": [{
            "id": "question:historical",
            "story_id": "story:retired",
            "canonical_target": "story:known",
            "status": "historical",
            "source_reason": "It was set aside without an owner answer.",
        }],
    }
    project = make_project(
        tmp_path / "project",
        [open_question, answered, wrong_options, wrong_evidence,
         duplicate, unknown, historical, {**open_question, "id": []}],
        [answer(answered)],
        aliases=aliases,
    )

    result = hub_questions.QuestionReader(
        worktrees=lambda root: [root],
    ).read(project)

    assert not result.error
    assert [entry["id"] for entry in result.questions].count("question:open") == 2
    assert "question:answered" not in {entry["id"] for entry in result.questions}
    reasons = [entry.get("reason", "") for entry in result.questions]
    for words in ("duplicate id", "2 or 3 options", "evidence must be a list",
                  "unknown story", "set aside as historical"):
        assert any(words in reason for reason in reasons), words
    assert len(result.questions) == 7, "an entry whose id is not text is still listed"
    assert result.questions[-1]["reason"]
    shown = result.questions[0]
    assert shown["project"] == "Questions"
    assert shown["default"] == "Use First until Ryder answers."
    assert shown["options"][0]["tradeoff"] == "Fast, but narrow."
    assert shown["openedAt"] == "2026-12-25T12:00:00Z"


def test_a_worktree_only_question_is_listed_once(tmp_path):
    main = tmp_path / "main"
    side_one = tmp_path / "side-one"
    side_two = tmp_path / "side-two"
    shared = question("question:main")
    already_answered = question("question:answered")
    only_side = question("question:side-only")
    twice = question("question:twice")
    project = make_project(main, [shared, already_answered], [answer(already_answered)])
    make_project(side_one, [shared, already_answered, only_side])
    make_project(side_two, [only_side, twice, {**twice, "prompt": "Another choice?"}])

    result = hub_questions.QuestionReader(
        worktrees=lambda root: [root, side_one, side_two],
    ).read(project)

    assert [entry["id"] for entry in result.questions] == [
        "question:main", "question:side-only", "question:twice", "question:twice",
    ]
    assert "duplicate id" in result.questions[3]["reason"]
    side = result.questions[1]
    assert side["location"] == "side checkout"
    assert side["folder"] == str(side_one)
    assert "in a side checkout" in side["reason"]


def test_an_answer_in_any_checkout_closes_the_question(tmp_path):
    main, side_one, side_two = (tmp_path / name for name in ("main", "side-one", "side-two"))
    stale = question("question:answered-elsewhere")
    asked_again = question("question:asked-again")
    waiting = question("question:side-answered-elsewhere")
    withdrawn = question("question:withdrawn")
    project = make_project(
        main, [stale, {**asked_again, "prompt": "A new choice?"}, withdrawn],
        [answer({**withdrawn, "prompt": "An older wording?"})])
    make_project(side_one, [waiting])
    make_project(side_two, [], [answer(stale), answer(asked_again, 2), answer(waiting, 3),
                                answer(withdrawn, 4)])

    result = hub_questions.QuestionReader(
        worktrees=lambda root: [root, side_one, side_two],
    ).read(project)

    # Another wording is another question, and the main folder's own answers come first.
    assert [entry["id"] for entry in result.questions] == [
        "question:asked-again", "question:withdrawn"]


def test_an_unreadable_file_never_decides_which_answers_count(tmp_path):
    main, side = tmp_path / "main", tmp_path / "side"
    asked = question("question:asked")
    project = make_project(main, [asked])
    make_project(side, [], [answer(asked)])

    def listed():
        return hub_questions.QuestionReader(worktrees=lambda root: [root, side]).read(project)

    # The side folder's answers still count when its list of questions is broken or gone.
    (side / "vizzer/active-work.json").write_text("{broken")
    assert not listed().questions and "could not be read" in listed().error
    (side / "vizzer/active-work.json").unlink()
    assert not listed().questions
    # Without the main folder's own record nothing can say the question is closed.
    (main / "vizzer/question-answers.json").write_text("{broken")
    assert [entry["id"] for entry in listed().questions] == ["question:asked"]


def test_a_large_project_still_has_its_story_names_checked(tmp_path):
    known, unknown = question("question:known"), question("question:unknown", "story:missing")
    project = make_project(tmp_path / "large", [known, unknown])
    graph = tmp_path / "large/vizzer/vizzer-graph.json"
    graph.write_text(json.dumps({
        "items": [{"id": "story:known", "status": "building"}], "padding": "x" * 18_000_000,
    }))

    result = hub_questions.QuestionReader(worktrees=lambda root: [root]).read(project)

    assert "story not checked" not in repr(result)
    assert "story:missing" in repr(result)


def test_unchanged_files_are_parsed_once_however_often_the_hub_reads(tmp_path, monkeypatch):
    """The hub reads every checkout every few seconds, all day."""
    answered = question("question:answered")
    aliases = {"schema": 1, "aliases": {"story:old": "story:known"}}
    projects = [make_project(tmp_path / name,
                             [question("question:open", "story:old"), answered],
                             [answer(answered)], aliases=aliases)
                for name in ("main", "side")]
    reader = hub_questions.QuestionReader(
        worktrees=lambda _root: [project.root for project in projects])
    first = reader.read(projects[0])
    assert [entry["canonicalStoryId"] for entry in first.questions] == ["story:known"]

    def parsed_again(*_args, **_kwargs):
        raise AssertionError("an unchanged file was parsed again")

    with monkeypatch.context() as patch:
        patch.setattr(json, "loads", parsed_again)
        for name in ("parse_toml_subset", "owner_question_from_dict", "_validate_ledger",
                     "load_story_aliases"):
            patch.setattr(hub_questions, name, parsed_again)
        assert reader.read(projects[0]) == first


def test_a_change_to_any_one_file_is_seen_by_the_next_read(tmp_path):
    project = make_project(tmp_path / "main", [question("question:open", "story:old")],
                           aliases={"schema": 1, "aliases": {}})
    folder = project.root / "vizzer"
    reader = hub_questions.QuestionReader(worktrees=lambda root: [root])

    def reasons():
        return [entry.get("reason", "") for entry in reader.read(project).questions]

    assert reasons() == ["unknown story: story:old"]
    (folder / "story-aliases.json").write_text(json.dumps(
        {"schema": 1, "aliases": {"story:old": "story:new"}}))
    assert reasons() == ["unknown story: story:old"]  # the alias names no story yet
    (folder / "vizzer-graph.json").write_text(json.dumps({"items": [{"id": "story:new"}]}))
    assert reasons() == [""]  # the alias file did not change, but what it means did
    config = (folder / "vizzer.toml").read_text()
    (folder / "vizzer.toml").write_text(config.replace("story-aliases.json", "none.json"))
    assert reasons() == ["unknown story: story:old"]
    (folder / "vizzer.toml").write_text(config)
    second = question("question:second", "story:new")
    (folder / "active-work.json").write_text(json.dumps({"questions": [second]}))
    assert reasons() == [""]
    (folder / "question-answers.json").write_text(json.dumps(
        {"schema": 1, "revision": 1, "answers": [answer(second)]}))
    assert reasons() == []
    (folder / "question-answers.json").write_text("{")
    assert "could not be read" in reader.read(project).error
    (folder / "question-answers.json").unlink()
    assert reasons() == [""]
