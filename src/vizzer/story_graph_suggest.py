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
* The feed: only entries with this id prefix are added or refreshed, in place and under the store
  lock; every other entry keeps its value and position. An item whose text hash already has an
  accepted answer in the answers ledger is never asked again; its entry is left untouched, since
  rewriting it would change its fingerprint and reopen it.
* ``place`` applies an accepted answer: one owner ``move_node`` (one undo) and the application note
  in the wiki page's evolution record. A failed move never rolls back the answer.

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
from . import story_graph_store as store
from .story_graph_model import children

log = logging.getLogger(__name__)

PREFIX = "question:sg-place-"
LINK = "story-graph:"
SHA = "sha256:"
BEAT_OPTIONS = 2
MAX_WORDS = 5
TEXT_CHARS = 4000
FILENAME_WEIGHT = 3
FALSIFIER = "The item's text describes a moment from a different beat."
NEEDS_ACTIVITY = "suggestions need [activity] path"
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
    """Serialise like the file already is: its indent width (or compact) and trailing newline."""
    text = raw.decode("utf-8") if raw else ""
    indent = 2
    if raw:
        body = text.strip()
        if "\n" not in body:
            out = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            return (out + ("\n" if text.endswith("\n") else "")).encode("utf-8")
        m = re.search(r"\n(\t| +)\"", text)
        if m:
            indent = "\t" if m.group(1) == "\t" else len(m.group(1))
    out = json.dumps(data, indent=indent, ensure_ascii=False)
    return (out + ("\n" if not raw or text.endswith("\n") else "")).encode("utf-8")


def _write_atomic(path: Path, data: bytes) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        if path.exists():
            shutil.copymode(path, tmp)
        else:
            os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


SWAP_TRIES = 5


def _before_swap(feed: Path) -> None:
    """Seam between building the merged feed and swapping it in (tests race a second writer here)."""


def _merged(raw, name: str, wanted: list, answered: dict):
    """``(entries present, new bytes or None when nothing changes, notes)`` for the feed bytes ``raw``."""
    if raw is None:
        data = {"schema": 1, "work": [], "questions": []}
    else:
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeError, ValueError):
            return 0, None, [f"activity feed {name} is unreadable or malformed; suggestions not written"]
    if not isinstance(data, dict) or data.get("schema") != 1:
        return 0, None, [f"activity feed {name} must be a schema-1 JSON object; suggestions not written"]
    questions = data.setdefault("questions", [])
    if not isinstance(questions, list):
        return 0, None, [f"activity feed {name} questions must be an array; suggestions not written"]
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


def _merge(root: Path, cfg, feed: Path, wanted: list, answered: dict):
    """``(entries present for wanted, notes, whether the feed was rewritten)``.

    Other feed writers do not take the store lock, so the swap is optimistic: the merged bytes are built
    from a snapshot and written only if the feed still holds exactly that snapshot; otherwise the merge is
    redone from the new bytes (``SWAP_TRIES`` times), and the feed is left as the other writer left it.
    """
    with store._locked(store.store_dir(root, cfg)):
        for _ in range(SWAP_TRIES):
            raw = feed.read_bytes() if feed.exists() else None
            present, out, notes = _merged(raw, feed.name, wanted, answered)
            if notes or out is None:
                return present, notes, False
            _before_swap(feed)
            if (feed.read_bytes() if feed.exists() else None) != raw:
                continue
            _write_atomic(feed, out)
            return present, [], True
    return 0, ["activity feed kept changing; suggestions not written"], False


def suggest(root, cfg, graph, *, story_ids=None):
    """Ask where each unplaced numbered prompt belongs: ``(questions in the feed, notes, feed rewritten)``."""
    root = Path(root)
    from .activity import _safe_feed_path
    items = _items(root, cfg, graph)
    if not items:
        return 0, [], False
    configured = cfg.get("activity.path", "")
    if not isinstance(configured, str) or not configured.strip():
        return 0, [NEEDS_ACTIVITY], False
    feed, warning = _safe_feed_path(root, configured)
    if feed is None:
        return 0, [warning or NEEDS_ACTIVITY], False
    pages = _beat_pages(root, cfg, graph)
    resolve = story_ids if story_ids is not None else default_story_ids(root)
    notes, wanted = [], []
    groups = collections.OrderedDict()
    for item in items:
        groups.setdefault(posixpath.dirname(item.path), []).append(item)
    existing_owner = None
    try:
        for q in json.loads(feed.read_text(encoding="utf-8")).get("questions", []):
            if isinstance(q, dict) and isinstance(q.get("owner"), str) and q["owner"].strip():
                existing_owner = existing_owner or q["owner"]
    except (OSError, UnicodeError, ValueError, AttributeError):
        pass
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
            wanted.append(_question(member, beats, row, pick, page, story_id,
                                    existing_owner or "Owner", idf))
    if not wanted:
        return 0, notes, False
    answered = _answered(cfg, root)
    if answered is None:
        return 0, notes + ["the answers ledger is unreadable; suggestions not written"], False
    present, merge_notes, wrote = _merge(root, cfg, feed, wanted, answered)
    return present, notes + merge_notes, wrote


# --------------------------------------------------------------------------- answering

def node_of(question) -> str:
    """The story-graph node a question concerns, from its ``story-graph:<id>`` evidence, or ''."""
    for e in question.evidence:
        if isinstance(e, str) and e.startswith(LINK):
            return e[len(LINK):]
    return ""


def place(root, cfg, work_graph, decision) -> dict:
    """Apply an accepted placement answer; the answer itself is already recorded and stays so.

    Nothing in the answer is trusted: the question comes from an editable feed, so the node and the beat are
    checked against the story graph as it is now. Returns ``{"questionId", "status", ...}`` for the served
    response, or ``{}`` when the decision is not a placement question. ``status`` is ``placed``,
    ``left-unplaced``, ``not-applied`` (with ``message``) or ``failed`` (with ``error``).
    """
    question = decision.question
    if not question.id.startswith(PREFIX):
        return {}
    out = {"questionId": question.id, "nodeId": node_of(question)}

    def refuse(message):
        return dict(out, status="not-applied", message=message)

    if decision.kind != "option":
        return refuse("A free-form answer is recorded; nothing was moved.")
    if decision.option_id == "unplaced":
        return dict(out, status="left-unplaced", message="Left unplaced; the question is closed.")
    if decision.option_id not in {o.id for o in question.options} or not (decision.option_id or "").startswith("beat:"):
        return refuse(f"{decision.option_id!r} is not a placement option of this question.")
    beat_id = decision.option_id[len("beat:"):]
    out["parent"] = beat_id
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
        revision = graph.revision
        if node.parent != beat_id:
            if _root_of(graph, node).level == "movement":
                return refuse("The shot is not in the unplaced tray any more; it was not moved.")
            siblings = [n for n in children(graph, beat_id) if n.id != node.id]
            revision = store.apply(root, cfg, [{"op": "move_node", "id": node.id, "parent": beat_id,
                                                "order": len(siblings)}],
                                   actor="owner", expected_revision=graph.revision).revision
    except (store.StoryGraphError, OSError, UnicodeError) as exc:
        log.warning("story graph placement for %s failed: %s", question.id, exc)
        return dict(out, status="failed", error=f"The placement failed: {exc}")
    out.update(status="placed", revision=revision)
    summary = f"Placed under {beat.title}"
    out["summary"] = summary
    try:
        from .decision_journal import DecisionJournalError, append_application_event
        append_application_event(
            work_graph, Path(root), decision,
            applied_at=datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            summary=summary,
            evidence=[LINK + node.id, f"story graph revision {revision}"])
    except (DecisionJournalError, OSError, UnicodeError) as exc:
        log.warning("placement of %s was applied but its note could not be written: %s", node.id, exc)
        out["noteError"] = f"The node was moved but its note could not be written: {exc}"
    return out


def reconcile(root, cfg, work_graph) -> dict:
    """Finish every accepted placement answer that was recorded but not applied; safe to repeat.

    For the latest answer of each placement question with no application note yet: a node still in the
    tray is moved and noted; one already under the chosen beat is only noted. An answer already noted is
    skipped, so an owner's later undo is never re-applied. Returns ``{question id: place() result}``.
    """
    from .decision_journal import decision_application_is_recorded
    from .question_answers import _decision, read_answers
    ledger, _ = read_answers(cfg, root, strict=False)
    if ledger is None:
        return {}
    latest = {}
    for answer in ledger["answers"]:
        if answer["questionId"].startswith(PREFIX):
            latest[answer["questionId"]] = answer
    out = {}
    for qid, answer in sorted(latest.items()):
        decision = _decision(answer)
        if decision.kind == "option" and decision.option_id != "unplaced" \
                and decision_application_is_recorded(work_graph, Path(root), decision):
            continue
        result = place(root, cfg, work_graph, decision)
        if result:
            out[qid] = result
    return out
