"""The story store's own owner questions and the record of what answering them did.

``<store>/questions.json`` (schema 1, ``{"questions": [...]}``, entries shaped like activity-feed
questions) is written only by the seed's placement suggestions. Vizzer reads it wherever it
collects owner questions, next to the activity feed, which the seed never touches. Only ids with
the ``question:sg-place-`` prefix are accepted from it; for those ids the store file wins over a feed
entry, and any other id clash keeps the feed question and warns.

``<store>/question-applications.json`` keeps, per accepted answer fingerprint, whether its placement
was ``applied`` or ``not-applied`` (with a reason). It is the only memory reconcile uses, so an applied
answer is never moved a second time, whatever the owner has done since (undo included).
"""
from __future__ import annotations

import json
import os
import tempfile
from dataclasses import asdict
from pathlib import Path

from . import story_graph_store as store
from .model import owner_question_fingerprint, owner_question_from_dict

PREFIX = "question:sg-place-"
QUESTIONS = "questions.json"
APPLICATIONS = "question-applications.json"


def questions_path(root, cfg) -> Path:
    return store.store_dir(root, cfg) / QUESTIONS


def applications_path(root, cfg) -> Path:
    return store.store_dir(root, cfg) / APPLICATIONS


def _entries(root, cfg):
    """(entries, warnings) of the store's questions file; a missing file holds none."""
    path = questions_path(root, cfg)
    if path.is_symlink() or not path.exists():
        return [], ([f"{QUESTIONS} must not be a symlink (ignored)"] if path.is_symlink() else [])
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError):
        return [], [f"story store {QUESTIONS} is unreadable or malformed (ignored)"]
    entries = data.get("questions") if isinstance(data, dict) and data.get("schema") == 1 else None
    if not isinstance(entries, list):
        return [], [f"story store {QUESTIONS} must be a schema-1 object with a questions array (ignored)"]
    return entries, []


def _question(raw):
    rec = raw.get("recommendation")
    return owner_question_from_dict({
        "id": raw.get("id"), "story_id": raw.get("storyId"), "owner": raw.get("owner"),
        "prompt": raw.get("prompt"), "options": raw.get("options"),
        "recommendation": {"option_id": rec.get("optionId") if isinstance(rec, dict) else None,
                           "rationale": rec.get("rationale") if isinstance(rec, dict) else None},
        "falsifier": raw.get("falsifier"), "evidence": raw.get("evidence")})


def stored_question(root, cfg, question_id):
    """The ``OwnerQuestion`` the store file holds under ``question_id``, or None."""
    if not store.enabled(cfg):
        return None
    for raw in _entries(root, cfg)[0]:
        if isinstance(raw, dict) and raw.get("id") == question_id:
            try:
                return _question(raw)
            except ValueError:
                return None
    return None


def merge_into(graph, cfg, root) -> list:
    """Add the store's questions to ``graph.owner_questions``; returns warnings. Reads the file live."""
    if not store.enabled(cfg):
        return []
    entries, warnings = _entries(root, cfg)
    if not entries:
        return warnings
    items = set(graph.item_map())
    decided = {(d.question.id, d.fingerprint) for d in graph.owner_decisions}
    by_id = {q.id: q for q in graph.owner_questions}
    for n, raw in enumerate(entries, 1):
        label = f"story store question #{n}"
        if not isinstance(raw, dict):
            warnings.append(f"{label} must be an object (dropped)")
            continue
        try:
            question = _question(raw)
        except ValueError as exc:
            warnings.append(f"{label} {exc} (dropped)")
            continue
        if not question.id.startswith(PREFIX):
            warnings.append(f"{label} {question.id} is not a placement question (dropped)")
        elif question.story_id not in items:
            warnings.append(f"{label} references unknown item {question.story_id} (dropped)")
        elif (question.id, owner_question_fingerprint(question)) in decided:
            continue
        else:
            by_id[question.id] = question
    graph.owner_questions = sorted(by_id.values(), key=lambda q: q.id)
    return warnings


def entry_of(question) -> dict:
    """The camelCase file shape of an ``OwnerQuestion`` (for comparisons in tests and tools)."""
    d = asdict(question)
    return {"id": d["id"], "storyId": d["story_id"], "owner": d["owner"], "prompt": d["prompt"],
            "options": d["options"],
            "recommendation": {"optionId": d["recommendation"]["option_id"],
                               "rationale": d["recommendation"]["rationale"]},
            "falsifier": d["falsifier"], "evidence": d["evidence"]}


# --------------------------------------------------------------------------- applications

def read_applications(root, cfg) -> dict:
    path = applications_path(root, cfg)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        apps = data["applications"]
        return apps if isinstance(apps, dict) else {}
    except (OSError, UnicodeError, ValueError, KeyError, TypeError):
        return {}


def write_application_unlocked(root, cfg, fingerprint: str, record: dict) -> None:
    """Record ``fingerprint``'s outcome. The caller holds the store lock (``store.apply(after=...)`` does)."""
    path = applications_path(root, cfg)
    apps = read_applications(root, cfg)
    apps[fingerprint] = record
    data = (json.dumps({"schema": 1, "applications": apps}, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def write_application(root, cfg, fingerprint: str, record: dict) -> None:
    with store._locked(store.store_dir(root, cfg)):
        write_application_unlocked(root, cfg, fingerprint, record)
