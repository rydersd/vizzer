"""Placement suggestions for the story graph, asked as Vizzer owner questions.

After a seed leaves numbered or lettered prompt files unplaced, this module suggests a parent beat
for each and asks the owner through the activity feed's ``questions`` array, the same records and
the same served answer route as every other Vizzer question. It never places anything itself.

* Items: shot nodes below an unplaced root whose copied original is a numbered or lettered prompt
  file (``03-toll-gate.txt``, ``02a-ferry-bell-wide.txt``), in filename order. A package is the
  folder holding those files.
* Beats: the beats of a configured ``[story_graph.seed] beats`` page that sits beside the package
  (in the package folder or its parent), in page order, matched to their nodes by origin.
* Alignment: each item/beat pair is scored by word overlap weighted by idf over both sets
  (filename words count three times), then a monotone dynamic program picks one beat per item so
  the beat index never decreases along the item order.
* Questions: id ``question:sg-place-<node id>`` (Vizzer ids are ``kind:slug``), ``storyId`` the work
  item of the beats page, evidence ``story-graph:<node id>``, the item's file, ``<page>#<beat>`` and
  ``sha256:<text hash>``. Options are the suggested beat, the best other beat, and ``unplaced``
  (the question schema allows two or three options, so the "next two beats" of the owner's ruling
  is capped at ``BEAT_OPTIONS``).
* The store file: questions are written to ``<store>/questions.json`` (``story_graph_questions``), never
  to the activity feed, which the seed does not touch. The seed is the file's only writer, under the
  store lock; entries are added or refreshed in place. An item whose text hash already has an accepted
  answer in the answers ledger is never asked again; its entry is left untouched, since rewriting it
  would change its fingerprint and reopen it.
* ``place`` applies an accepted answer only after regenerating the suggestion from the graph and the
  source text and finding the answered question identical to it: one owner ``move_node`` (one undo),
  the outcome recorded in ``<store>/question-applications.json`` inside the same lock, and the
  application note in the wiki page's evolution record. A failed move never rolls back the answer.
* ``reconcile`` finishes recorded answers from that outcome file alone: no outcome means place once,
  ``applied`` means at most write the missing note, so an owner's undo is never overridden.

Pure Python, no dependencies; runs on Python 3.9.
"""
from __future__ import annotations

import collections
import hashlib
import json
import logging
import math
import os
import posixpath
import re
import shutil
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from . import story_graph_seed as seeder
from . import story_graph_questions as sgq
from . import story_graph_store as store
from .model import owner_question_fingerprint
from .story_graph_model import children

log = logging.getLogger(__name__)

from .story_graph_questions import PREFIX  # noqa: E402  (shared with the readers)
LINK = "story-graph:"
SHA = "sha256:"
BEAT_OPTIONS = 2
MAX_WORDS = 5
TEXT_CHARS = 4000
FILENAME_WEIGHT = 3
FALSIFIER = "The item's text describes a moment from a different beat."
STOP = frozenset(
    "the a an and of to in on at his her its is it as he she they with for from into by be this "
    "that or not are was were before after then until one two remain remains".split())
_WORD = re.compile(r"[a-z]+")


def tokens(text: str) -> list:
    return [w for w in _WORD.findall(text.lower()) if len(w) > 2 and w not in STOP]


def _idf(docs):
    df = collections.Counter(w for d in docs for w in d)
    n = len(docs)
    return lambda w: math.log(n / df[w])


def _similarity(item, beat, idf) -> float:
    num = sum(min(item[w], beat[w]) * idf(w) for w in item if w in beat)
    return num / (1 + math.sqrt(sum(item.values())))


def align(items, beats):
    """``(beat index per item, score matrix)`` for word-count Counters, in story order.

    The beat index never decreases along ``items``. Scores are rounded so the same texts always give the
    same questions; ties go to the earliest beat.
    """
    if not items or not beats:
        return [], []
    idf = _idf(list(beats) + list(items))
    scores = [[round(_similarity(i, b, idf), 6) for b in beats] for i in items]
    count, width = len(items), len(beats)
    best = [[-1e9] * width for _ in range(count)]
    back = [[0] * width for _ in range(count)]
    for j in range(width):
        best[0][j] = scores[0][j]
    for i in range(1, count):
        run, arg = -1e9, 0
        for j in range(width):
            if best[i - 1][j] > run:
                run, arg = best[i - 1][j], j
            best[i][j] = run + scores[i][j]
            back[i][j] = arg
    j = max(range(width), key=lambda k: (best[count - 1][k], -k))
    choice = [0] * count
    for i in range(count - 1, -1, -1):
        choice[i] = j
        j = back[i][j]
    return choice, scores


def matched_words(item, beat, idf) -> list:
    """The words both texts share, strongest first (at most ``MAX_WORDS``)."""
    shared = [w for w in item if w in beat]
    shared.sort(key=lambda w: (-round(min(item[w], beat[w]) * idf(w), 6), w))
    return shared[:MAX_WORDS]


# --------------------------------------------------------------------------- inputs

@dataclass
class _Item:
    node: object
    title: str
    path: str
    sha: str
    words: collections.Counter


@dataclass
class _Beat:
    node: object
    title: str
    words: collections.Counter


def _root_of(graph, node):
    seen = set()
    while node.parent is not None and node.parent in graph.nodes and node.id not in seen:
        seen.add(node.id)
        node = graph.nodes[node.parent]
    return node


def _items(root: Path, cfg, graph) -> list:
    """Numbered or lettered prompt shots that are still below an unplaced root, in filename order."""
    out = []
    for node in graph.nodes.values():
        if node.level != "shot" or _root_of(graph, node).level == "movement":
            continue
        origin = next((o for o in node.origins if o.file.startswith("images/") and o.anchor == ""), None)
        if origin is None or not seeder._NUMBERED_FILE_RE.match(posixpath.splitext(posixpath.basename(origin.path))[0]):
            continue
        text = _read_text(root, origin.path)
        if text is None:
            try:
                text = (store.node_dir(root, cfg, node) / origin.file).read_text(encoding="utf-8-sig")
            except (OSError, UnicodeError, store.StoryGraphError):
                continue
        stem = posixpath.splitext(posixpath.basename(origin.path))[0]
        words = collections.Counter(tokens(stem.replace("-", " ").replace("_", " ")) * FILENAME_WEIGHT
                                    + tokens(text[:TEXT_CHARS]))
        out.append(_Item(node, node.title, origin.path,
                         hashlib.sha256(text.encode("utf-8")).hexdigest(), words))
    out.sort(key=lambda i: (posixpath.dirname(i.path), posixpath.basename(i.path), i.path))
    return out


def _read_text(root: Path, rel: str):
    path = root / rel
    try:
        if path.is_symlink() or not path.is_file():
            return None
        return path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        return None


def _beat_pages(root: Path, cfg, graph) -> dict:
    """{beats page path: [_Beat in page order]} for every configured beats anchor with nodes."""
    by_origin = {}
    for node in graph.nodes.values():
        if node.level == "beat":
            for o in node.origins:
                by_origin.setdefault((o.path, o.anchor), node)
    src = seeder._Source(root, cfg)
    pages = {}
    for spec in seeder._as_list((cfg.get("story_graph.seed", {}) or {}).get("beats")):
        got = seeder._section_body(src, spec)
        if got is None:
            continue
        path, head, body, level, _ = got
        for title, lines, _, _ in seeder._beat_units(body, level):
            node = by_origin.get((path, src.anchor(path, f"{head} > {title}")))
            if node is None:
                continue
            words = collections.Counter(tokens(seeder._plain("\n".join(lines))))
            pages.setdefault(path, []).append(_Beat(node, title, words))
    return pages


def _page_for(pages: dict, package_dir: str):
    near = [p for p in pages if posixpath.dirname(p) in (package_dir, posixpath.dirname(package_dir))]
    return min(near, key=lambda p: (-len(pages[p]), p)) if near else None


def default_story_ids(root: Path):
    """Resolver ``path -> work item id`` over the stored work graph (``vizzer/vizzer-graph.json``)."""
    found = {}
    try:
        data = json.loads((Path(root) / "vizzer" / "vizzer-graph.json").read_text(encoding="utf-8"))
        for item in data.get("items", []):
            path = (item.get("source") or {}).get("path")
            if isinstance(path, str) and isinstance(item.get("id"), str):
                found.setdefault(path, item["id"])
    except (OSError, UnicodeError, ValueError, AttributeError, TypeError):
        pass
    return found.get


# --------------------------------------------------------------------------- questions

def _question(item, beats, scores, pick, page, story_id, owner, idf) -> dict:
    rank = sorted((j for j in range(len(beats)) if j != pick), key=lambda j: (-scores[j], j))
    chosen = [pick] + rank[:BEAT_OPTIONS - 1]
    words = {j: matched_words(item.words, beats[j].words, idf) for j in chosen}

    def tradeoff(j):
        return "Matched words: " + (", ".join(words[j]) if words[j] else "none; its place in the story order")

    options = [{"id": "beat:" + beats[j].node.id, "label": beats[j].title, "tradeoff": tradeoff(j)}
               for j in chosen]
    options.append({"id": "unplaced", "label": "Leave unplaced",
                    "tradeoff": "The item stays in the unplaced tray and the question closes."})
    return {
        "id": PREFIX + item.node.id,
        "storyId": story_id,
        "owner": owner,
        "prompt": f"Which beat does {item.title} belong to?",
        "options": options,
        "recommendation": {"optionId": options[0]["id"], "rationale": tradeoff(pick)},
        "falsifier": FALSIFIER,
        "evidence": [LINK + item.node.id, item.path, f"{page}#{beats[pick].title}", SHA + item.sha],
    }


def _answered(cfg, root: Path):
    """{question id: {text hashes already answered}}, or None when the ledger cannot be read."""
    from .question_answers import read_answers
    ledger, _ = read_answers(cfg, root, strict=False)
    if ledger is None:
        return None
    out = {}
    for answer in ledger["answers"]:
        for e in (answer.get("question") or {}).get("evidence", []):
            if isinstance(e, str) and e.startswith(SHA):
                out.setdefault(answer["questionId"], set()).add(e)
    return out


def _dump(data: dict, raw) -> bytes:
    return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def _write_atomic(path: Path, data: bytes) -> None:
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


def _merged(raw, name: str, wanted: list, answered: dict):
    """``(entries present, new bytes or None when nothing changes, notes)`` for the file bytes ``raw``."""
    if raw is None:
        data = {"schema": 1, "questions": []}
    else:
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeError, ValueError):
            return 0, None, [f"story store {name} is unreadable or malformed; suggestions not written"]
    if not isinstance(data, dict) or data.get("schema") != 1 or not isinstance(data.get("questions"), list):
        return 0, None, [f"story store {name} must be a schema-1 object with a questions array; suggestions not written"]
    questions = data["questions"]
    index = {q.get("id"): i for i, q in enumerate(questions) if isinstance(q, dict)}
    present, changed = 0, False
    for q in wanted:
        sha = next(e for e in q["evidence"] if e.startswith(SHA))
        if sha in answered.get(q["id"], ()):
            present += 1 if q["id"] in index else 0
            continue
        if q["id"] in index:
            present += 1
            if questions[index[q["id"]]] != q:
                questions[index[q["id"]]] = q
                changed = True
        else:
            questions.append(q)
            present += 1
            changed = True
    return present, (_dump(data, raw) if changed else None), []


def _write_questions(root: Path, cfg, wanted: list, answered: dict):
    """``(entries present for wanted, notes, whether the file was rewritten)``; this is the file's only writer."""
    path = sgq.questions_path(root, cfg)
    with store._locked(store.store_dir(root, cfg)):
        raw = path.read_bytes() if path.exists() and not path.is_symlink() else None
        present, out, notes = _merged(raw, path.name, wanted, answered)
        if out is not None:
            _write_atomic(path, out)
    return present, notes, out is not None


def _owner_hint(cfg, root: Path) -> str:
    """The owner name other questions in the activity feed carry (read only), else ``Owner``."""
    configured = cfg.get("activity.path", "")
    if isinstance(configured, str) and configured.strip():
        from .activity import _safe_feed_path
        feed, _ = _safe_feed_path(root, configured)
        try:
            for q in json.loads(feed.read_text(encoding="utf-8")).get("questions", []):
                if isinstance(q, dict) and isinstance(q.get("owner"), str) and q["owner"].strip():
                    return q["owner"]
        except (AttributeError, OSError, UnicodeError, ValueError):
            pass
    return "Owner"


def build_questions(root: Path, cfg, graph, resolve, owner: str):
    """``(questions for every unplaced numbered prompt, notes)`` from the graph and the source text."""
    items = _items(root, cfg, graph)
    if not items:
        return [], []
    pages = _beat_pages(root, cfg, graph)
    notes, wanted = [], []
    groups = collections.OrderedDict()
    for item in items:
        groups.setdefault(posixpath.dirname(item.path), []).append(item)
    for package_dir, members in groups.items():
        page = _page_for(pages, package_dir)
        if page is None:
            continue
        story_id = resolve(page)
        if not story_id:
            notes.append(f"suggestions need a work item for {page}; run vizzer refresh, then seed again")
            continue
        beats = pages[page]
        choice, scores = align([m.words for m in members], [b.words for b in beats])
        idf = _idf([b.words for b in beats] + [m.words for m in members])
        for member, pick, row in zip(members, choice, scores):
            wanted.append(_question(member, beats, row, pick, page, story_id, owner, idf))
    return wanted, notes


def suggest(root, cfg, graph, *, story_ids=None):
    """Ask where each unplaced numbered prompt belongs: ``(questions in the file, notes, file rewritten)``."""
    root = Path(root)
    if not store.enabled(cfg):
        return 0, [], False
    resolve = story_ids if story_ids is not None else default_story_ids(root)
    wanted, notes = build_questions(root, cfg, graph, resolve, _owner_hint(cfg, root))
    if not wanted:
        return 0, notes, False
    answered = _answered(cfg, root)
    if answered is None:
        return 0, notes + ["the answers ledger is unreadable; suggestions not written"], False
    present, more, wrote = _write_questions(root, cfg, wanted, answered)
    return present, notes + more, wrote


# --------------------------------------------------------------------------- answering

def node_of(question) -> str:
    """The story-graph node a question concerns, from its ``story-graph:<id>`` evidence, or ''."""
    for e in question.evidence:
        if isinstance(e, str) and e.startswith(LINK):
            return e[len(LINK):]
    return ""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _note(work_graph, root, decision, record) -> str:
    """Write the wiki application note; returns an error text or ''."""
    try:
        from .decision_journal import DecisionJournalError, append_application_event
        append_application_event(
            work_graph, Path(root), decision, applied_at=record.get("at") or _now(),
            summary=record["summary"],
            evidence=[LINK + record["nodeId"], f"story graph revision {record['revision']}"])
    except (DecisionJournalError, OSError, UnicodeError) as exc:
        log.warning("placement of %s was applied but its note could not be written: %s", record["nodeId"], exc)
        return f"The node was moved but its note could not be written: {exc}"
    return ""


def _check_suggestion(root, cfg, graph, question):
    """A reason the answered question cannot be trusted, or ''. Regenerates it from the graph and sources."""
    stored = sgq.stored_question(root, cfg, question.id)
    if stored is None:
        return "The question is not one the story store asked; it was not applied."
    if owner_question_fingerprint(stored) != owner_question_fingerprint(question):
        return "The question differs from the one the story store asked; it was not applied."
    fresh = {q["id"]: q for q in build_questions(root, cfg, graph, lambda page: "doc:regenerated", "Owner")[0]}
    mine = fresh.get(question.id)
    if mine is None:
        return "The suggestion no longer exists (the item is placed or its prompt changed); run the seed again."
    if [o["id"] for o in mine["options"]] != [o.id for o in question.options] \
            or [e for e in mine["evidence"] if e.startswith(SHA)] != [e for e in question.evidence if e.startswith(SHA)]:
        return "The suggestion has changed since it was asked; run the seed again and answer the new question."
    return ""


def place(root, cfg, work_graph, decision) -> dict:
    """Apply an accepted placement answer once; the answer itself is already recorded and stays so.

    Nothing in the answer is trusted: the question must be the store's own and equal to what the graph
    and sources suggest now. Returns ``{"questionId", "status", ...}`` for the served response, or ``{}``
    when the decision is not a placement question. ``status`` is ``placed``, ``left-unplaced``,
    ``not-applied`` (with ``message``, recorded as final) or ``failed`` (with ``error``; tried again later).
    """
    question = decision.question
    if not question.id.startswith(PREFIX):
        return {}
    out = {"questionId": question.id, "nodeId": node_of(question)}

    def refuse(message, final=True):
        if final:
            try:
                sgq.write_application(root, cfg, decision.fingerprint,
                                      {"state": "not-applied", "reason": message, "questionId": question.id,
                                       "nodeId": out["nodeId"], "at": _now()})
            except (OSError, store.StoryGraphError) as exc:
                log.warning("could not record the refusal for %s: %s", question.id, exc)
        return dict(out, status="not-applied", message=message)

    if decision.kind != "option":
        return dict(out, status="not-applied", message="A free-form answer is recorded; nothing was moved.")
    if decision.option_id == "unplaced":
        return dict(out, status="left-unplaced", message="Left unplaced; the question is closed.")
    if decision.option_id not in {o.id for o in question.options} or not (decision.option_id or "").startswith("beat:"):
        return refuse(f"{decision.option_id!r} is not a placement option of this question.")
    beat_id = decision.option_id[len("beat:"):]
    out["parent"] = beat_id
    record = None
    try:
        if not store.enabled(cfg):
            raise store.StoryGraphError("the story graph is not enabled")
        graph = store.load(root, cfg)
        node, beat = graph.nodes.get(out["nodeId"]), graph.nodes.get(beat_id)
        if node is None or node.level != "shot":
            return refuse("The question does not name a shot of the story graph.")
        if beat is None:
            raise store.StoryGraphError(f"beat {beat_id} no longer exists")
        if beat.level != "beat":
            return refuse(f"{beat_id} is not a beat.")
        summary = f"Placed under {beat.title}"

        def write_record(done):
            nonlocal record
            record = {"state": "applied", "questionId": question.id, "nodeId": node.id, "parent": beat_id,
                      "revision": done.revision, "summary": summary, "at": _now()}
            sgq.write_application_unlocked(root, cfg, decision.fingerprint, record)

        if node.parent == beat_id:      # already there (an interrupted earlier run, or placed by hand)
            with store._locked(store.store_dir(root, cfg)):
                write_record(graph)
        else:
            reason = _check_suggestion(root, cfg, graph, question)
            if reason:
                return refuse(reason)
            if _root_of(graph, node).level == "movement":
                return refuse("The shot is not in the unplaced tray any more; it was not moved.")
            siblings = [n for n in children(graph, beat_id) if n.id != node.id]
            store.apply(root, cfg, [{"op": "move_node", "id": node.id, "parent": beat_id,
                                     "order": len(siblings)}],
                        actor="owner", expected_revision=graph.revision, after=write_record)
    except (store.StoryGraphError, OSError, UnicodeError) as exc:
        log.warning("story graph placement for %s failed: %s", question.id, exc)
        return dict(out, status="failed", error=f"The placement failed: {exc}")
    out.update(status="placed", revision=record["revision"], summary=summary)
    error = _note(work_graph, root, decision, record)
    if error:
        out["noteError"] = error
    return out


def reconcile(root, cfg, work_graph) -> dict:
    """Finish every accepted placement answer from the outcome file; safe to repeat.

    For the latest answer of each placement question: no recorded outcome means place it (once); ``applied``
    means write the wiki note if it is missing and never move again; ``not-applied`` is final. Returns
    ``{question id: result}`` for what was done or answered without side effects.
    """
    from .decision_journal import decision_application_is_recorded
    from .question_answers import _decision, read_answers
    if not store.enabled(cfg):
        return {}
    ledger, _ = read_answers(cfg, root, strict=False)
    if ledger is None:
        return {}
    latest = {}
    for answer in ledger["answers"]:
        if answer["questionId"].startswith(PREFIX):
            latest[answer["questionId"]] = answer
    apps = sgq.read_applications(root, cfg)
    out = {}
    for qid, answer in sorted(latest.items()):
        decision = _decision(answer)
        record = apps.get(decision.fingerprint)
        if decision.kind != "option" or decision.option_id == "unplaced":
            out[qid] = place(root, cfg, work_graph, decision)
        elif record and record.get("state") == "not-applied":
            continue
        elif record and record.get("state") == "applied":
            if decision_application_is_recorded(work_graph, Path(root), decision):
                continue
            result = dict(questionId=qid, nodeId=record.get("nodeId", ""), parent=record.get("parent", ""),
                          status="placed", revision=record.get("revision"), summary=record.get("summary", ""))
            error = _note(work_graph, root, decision, record)
            if error:
                result["noteError"] = error
            out[qid] = result
        else:
            result = place(root, cfg, work_graph, decision)
            if result:
                out[qid] = result
    return out
