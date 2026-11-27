"""Story graph store: location, load, atomic save, revisions, undo, node folders, operations.

Vizzer writes only inside the configured store folder. The store must resolve
inside the project root and neither it nor anything written in it may be a
symlink. Every change (apply, undo, layout repair) holds an exclusive flock on
``<store>/.lock`` for its whole read-check-write.
"""
from __future__ import annotations

import fcntl
import json
import logging
import os
import re
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import partial
from pathlib import Path

from .story_graph_model import (
    CONTENT_FOLDERS, LEVELS, ORDER_KINDS, AlternateGroup, Link, Node, StoryGraph,
    StoryGraphFormatError, empty_graph, from_dict, new_id, to_dict, validate,
)

log = logging.getLogger(__name__)

SNAPSHOT_LIMIT = 100
UNDO_CURSOR = "undo_cursor"
OWNER_ONLY = ("set_state", "select_image", "unselect_image", "choose_alternate")


class StoryGraphError(ValueError):
    """A story graph request that cannot be honoured."""


class StoryGraphConflict(StoryGraphError):
    """The caller's expected revision is not the stored revision."""


class StoryGraphForbidden(StoryGraphError):
    """An owner-only operation was requested by someone else."""


# --------------------------------------------------------------------------- location

def enabled(cfg) -> bool:
    value = cfg.get("story_graph.store")
    return isinstance(value, str) and bool(value.strip())


def store_dir(root, cfg) -> Path:
    """Validated store path. Nothing is created here."""
    if not enabled(cfg):
        raise StoryGraphError("story graph is not configured (set story_graph.store)")
    name = cfg.get("story_graph.store")
    root_r = Path(root).resolve()
    rel = Path(name)
    if rel.is_absolute():
        raise StoryGraphError(f"story graph store {name!r} must be a path inside the project")
    candidate = Path(os.path.normpath(root_r / rel))
    if candidate == root_r or not candidate.is_relative_to(root_r):
        raise StoryGraphError(f"story graph store {name!r} must be inside the project root")
    cur = root_r
    for part in candidate.relative_to(root_r).parts:
        cur = cur / part
        if cur.is_symlink():
            raise StoryGraphError(f"story graph store path {cur} must not be a symlink")
    if cur.exists() and not cur.is_dir():
        raise StoryGraphError(f"story graph store {cur} is not a folder")
    return candidate


def slug(title: str) -> str:
    text = re.sub(r"[^a-z0-9]+", "-", str(title).lower()).strip("-")[:40].strip("-")
    return text or "node"


def _node_path(store: Path, folder) -> Path:
    if not isinstance(folder, str):
        raise StoryGraphError(f"node folder {folder!r} is not a string")
    parts = Path(folder).parts
    if (Path(folder).is_absolute() or len(parts) != 2 or parts[0] != "nodes"
            or parts[1] in ("", ".", "..") or "/" in parts[1] or "\\" in parts[1]):
        raise StoryGraphError(f"node folder {folder!r} must be nodes/<name> inside the store")
    path = store / parts[0] / parts[1]
    if path.is_symlink() or (store / "nodes").is_symlink():
        raise StoryGraphError(f"node folder {path} must not be a symlink")
    return path


def node_dir(root, cfg, node: Node) -> Path:
    return _node_path(store_dir(root, cfg), node.folder)


# --------------------------------------------------------------------------- file helpers

def _dump(graph: StoryGraph) -> bytes:
    return (json.dumps(to_dict(graph), ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def _atomic_write(path: Path, data: bytes) -> None:
    if path.is_symlink():
        raise StoryGraphError(f"{path} must not be a symlink")
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


def _ensure_dir(store: Path, path: Path) -> Path:
    """Create ``path`` (inside ``store``) one component at a time, refusing symlinks."""
    cur = store
    for part in path.relative_to(store).parts:
        cur = cur / part
        if cur.is_symlink():
            raise StoryGraphError(f"{cur} must not be a symlink")
        if not cur.exists():
            cur.mkdir()
        elif not cur.is_dir():
            raise StoryGraphError(f"{cur} is not a folder")
    return path


@contextmanager
def _locked(store: Path):
    store.mkdir(parents=True, exist_ok=True)
    lock = store / ".lock"
    if lock.is_symlink():
        raise StoryGraphError(f"{lock} must not be a symlink")
    fd = os.open(lock, os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        try:
            fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


def _parse(raw: bytes, label: str) -> StoryGraph:
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise StoryGraphError(
            f"{label} is damaged and was left unchanged: not valid JSON ({exc})") from exc
    try:
        return from_dict(data)
    except StoryGraphFormatError as exc:
        raise StoryGraphError(f"{label} is damaged and was left unchanged: {exc}") from exc


def _read_current(store: Path):
    """(graph, raw bytes or None). Raises StoryGraphError on a damaged file."""
    path = store / "graph.json"
    if path.is_symlink():
        raise StoryGraphError(f"{path} must not be a symlink")
    if not path.exists():
        return empty_graph(), None
    try:
        raw = path.read_bytes()
    except OSError as exc:
        raise StoryGraphError(f"{path} is unreadable and was left unchanged: {exc}") from exc
    return _parse(raw, str(path)), raw


def load(root, cfg) -> StoryGraph:
    store = store_dir(root, cfg)
    if not store.exists():
        return empty_graph()
    return _read_current(store)[0]


# --------------------------------------------------------------------------- folder effects
# Each effect takes the store path, performs the folder change and returns an undo callable.

def _fx_create(store: Path, folder: str):
    path = _node_path(store, folder)
    _ensure_dir(store, store / "nodes")
    created = []
    for p in [path] + [path / name for name in CONTENT_FOLDERS]:
        if p.is_symlink():
            raise StoryGraphError(f"{p} must not be a symlink")
        if not p.exists():
            p.mkdir()
            created.append(p)
        elif not p.is_dir():
            raise StoryGraphError(f"{p} is not a folder")

    def undo():
        for p in reversed(created):
            try:
                p.rmdir()
            except OSError:
                log.warning("could not remove %s while rolling back", p)
    return undo


def _removed_candidates(store: Path, name: str):
    removed = store / "removed"
    found = []
    if removed.is_dir():
        for entry in removed.iterdir():
            m = re.fullmatch(re.escape(name) + r"(?:~(\d+))?", entry.name)
            if m:
                found.append((int(m.group(1) or 0), entry))
    return [e for _, e in sorted(found, key=lambda t: t[0], reverse=True)]


def _fx_remove(store: Path, folder: str):
    src = _node_path(store, folder)
    if not src.exists():
        return lambda: None
    removed = _ensure_dir(store, store / "removed")
    dest = removed / src.name
    n = 0
    while dest.exists() or dest.is_symlink():
        n += 1
        dest = removed / f"{src.name}~{n}"
    os.rename(src, dest)

    def undo():
        os.rename(dest, src)
    return undo


def _fx_restore(store: Path, folder: str):
    dst = _node_path(store, folder)
    candidates = _removed_candidates(store, dst.name)
    if dst.exists() or not candidates or candidates[0].is_symlink():
        return _fx_create(store, folder)
    src = candidates[0]
    _ensure_dir(store, store / "nodes")
    os.rename(src, dst)
    undo_create = _fx_create(store, folder)

    def undo():
        undo_create()
        os.rename(dst, src)
    return undo


def _fx_note(store: Path, folder: str, text: str):
    undo_create = _fx_create(store, folder)
    notes = _node_path(store, folder) / "notes"
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    n, path = 1, notes / f"{stamp}.md"
    while path.exists() or path.is_symlink():
        n += 1
        path = notes / f"{stamp}-{n}.md"
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o644)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(text if text.endswith("\n") else text + "\n")
    except BaseException:
        undo_create()
        raise

    def undo():
        path.unlink(missing_ok=True)
        undo_create()
    return undo


# --------------------------------------------------------------------------- operations

def _need(op: dict, *fields):
    missing = [f for f in fields if f not in op]
    if missing:
        raise StoryGraphError(f"op {op['op']!r} is missing {', '.join(missing)}")
    return [op[f] for f in fields]


def _node(g: StoryGraph, op: dict, key="id") -> Node:
    (nid,) = _need(op, key)
    node = g.nodes.get(nid) if isinstance(nid, str) else None
    if node is None:
        raise StoryGraphError(f"op {op['op']!r}: node {nid!r} does not exist")
    return node


def _group(g: StoryGraph, op: dict, key="id") -> AlternateGroup:
    (gid,) = _need(op, key)
    for group in g.alternates:
        if group.id == gid:
            return group
    raise StoryGraphError(f"op {op['op']!r}: alternate group {gid!r} does not exist")


def _siblings(g: StoryGraph, parent, movement: bool, skip=None):
    return sorted((n for n in g.nodes.values()
                   if n.parent == parent and n.id != skip
                   and (parent is not None or (n.level == LEVELS[0]) == movement)),
                  key=lambda n: (n.order, n.id))


def _place(g: StoryGraph, node: Node, index) -> None:
    sibs = _siblings(g, node.parent, node.level == LEVELS[0], skip=node.id)
    at = len(sibs) if index is None else max(0, min(int(index), len(sibs)))
    sibs.insert(at, node)
    for i, n in enumerate(sibs):
        n.order = i


def _renumber(g: StoryGraph, parent, movement: bool) -> None:
    for i, n in enumerate(_siblings(g, parent, movement)):
        n.order = i


def _set_unplaced(g: StoryGraph, node: Node) -> None:
    want = node.parent is None and node.level != LEVELS[0]
    if want and node.id not in g.unplaced:
        g.unplaced.append(node.id)
    if not want and node.id in g.unplaced:
        g.unplaced.remove(node.id)


def _repoint(g: StoryGraph, old: str, new: str) -> None:
    kept = []
    for link in g.links:
        if link.source == old:
            link.source = new
        if link.target == old:
            link.target = new
        if link.source != link.target:
            kept.append(link)
    g.links = kept


def _dissolve(g: StoryGraph, group: AlternateGroup) -> None:
    if group.members:
        survivor = group.chosen if group.chosen in group.members else group.members[0]
        _repoint(g, group.id, survivor)
    else:
        g.links = [l for l in g.links if group.id not in (l.source, l.target)]
    g.alternates = [a for a in g.alternates if a.id != group.id]


def _leave_group(g: StoryGraph, node_id: str) -> None:
    for group in list(g.alternates):
        if node_id in group.members:
            group.members.remove(node_id)
            if group.chosen == node_id:
                group.chosen = None
            if len(group.members) < 2:
                _dissolve(g, group)


def _op_add_node(g, op, ctx):
    level, title, parent = _need(op, "level", "title", "parent")
    if not isinstance(title, str) or not title.strip():
        raise StoryGraphError("op 'add_node': title must be a non-empty string")
    if parent is not None and parent not in g.nodes:
        raise StoryGraphError(f"op 'add_node': parent {parent!r} does not exist")
    nid = new_id(g, "n")
    node = Node(id=nid, level=level, title=title, parent=parent, order=0, state="proposed",
                wiki_state=op.get("wiki_state"), folder=f"nodes/{nid}-{slug(title)}")
    g.nodes[nid] = node
    _set_unplaced(g, node)
    index = None
    after = op.get("after")
    if after is not None:
        ids = [n.id for n in _siblings(g, parent, level == LEVELS[0], skip=nid)]
        if after not in ids:
            raise StoryGraphError(f"op 'add_node': after {after!r} is not a sibling")
        index = ids.index(after) + 1
    _place(g, node, index)
    ctx.append(partial(_fx_create, folder=node.folder))


def _op_rename_node(g, op, ctx):
    node = _node(g, op)
    (title,) = _need(op, "title")
    if not isinstance(title, str) or not title.strip():
        raise StoryGraphError("op 'rename_node': title must be a non-empty string")
    node.title = title


def _op_move_node(g, op, ctx):
    node = _node(g, op)
    parent, order = _need(op, "parent", "order")
    if parent is not None and parent not in g.nodes:
        raise StoryGraphError(f"op 'move_node': parent {parent!r} does not exist")
    if isinstance(order, bool) or not isinstance(order, int):
        raise StoryGraphError("op 'move_node': order must be an integer")
    old_parent = node.parent
    node.parent = parent
    _set_unplaced(g, node)
    for group in list(g.alternates):
        if node.id in group.members:
            others = [g.nodes[m] for m in group.members if m != node.id and m in g.nodes]
            if others and others[0].parent != parent:
                _leave_group(g, node.id)
    if old_parent != parent:
        _renumber(g, old_parent, node.level == LEVELS[0])
    _place(g, node, order)


def _op_set_lane(g, op, ctx):
    node = _node(g, op)
    kind, lane = _need(op, "order_kind", "lane")
    if kind not in ORDER_KINDS:
        raise StoryGraphError(f"op 'set_lane': order_kind must be one of {', '.join(ORDER_KINDS)}")
    if isinstance(lane, bool) or not isinstance(lane, int):
        raise StoryGraphError("op 'set_lane': lane must be an integer")
    node.lanes[kind] = lane


def _op_delete_node(g, op, ctx):
    node = _node(g, op)
    _leave_group(g, node.id)
    for child in sorted((n for n in g.nodes.values() if n.parent == node.id),
                        key=lambda n: (n.order, n.id)):
        child.parent = None
        _set_unplaced(g, child)
        _place(g, child, None)
    g.links = [l for l in g.links if node.id not in (l.source, l.target)]
    if node.id in g.unplaced:
        g.unplaced.remove(node.id)
    del g.nodes[node.id]
    _renumber(g, node.parent, node.level == LEVELS[0])
    ctx.append(partial(_fx_remove, folder=node.folder))


def _op_add_link(g, op, ctx):
    source, target, kind = _need(op, "source", "target", "kind")
    label = op.get("label", "")
    if not isinstance(label, str):
        raise StoryGraphError("op 'add_link': label must be a string")
    g.links.append(Link(id=new_id(g, "l"), source=source, target=target, kind=kind, label=label))


def _op_remove_link(g, op, ctx):
    (lid,) = _need(op, "id")
    if not any(l.id == lid for l in g.links):
        raise StoryGraphError(f"op 'remove_link': link {lid!r} does not exist")
    g.links = [l for l in g.links if l.id != lid]


def _op_group_alternates(g, op, ctx):
    (members,) = _need(op, "members")
    if (not isinstance(members, list) or len(members) < 2
            or any(not isinstance(m, str) for m in members) or len(set(members)) != len(members)):
        raise StoryGraphError("op 'group_alternates': members must be a list of two or more distinct node ids")
    for m in members:
        if m not in g.nodes:
            raise StoryGraphError(f"op 'group_alternates': node {m!r} does not exist")
    gid = new_id(g, "a")
    inside = set(members)
    for link in g.links:
        s_in, t_in = link.source in inside, link.target in inside
        if s_in and not t_in:
            link.source = gid
        elif t_in and not s_in:
            link.target = gid
    g.alternates.append(AlternateGroup(id=gid, members=list(members), chosen=None))


def _op_ungroup_alternates(g, op, ctx):
    _dissolve(g, _group(g, op))


def _op_add_note(g, op, ctx):
    node = _node(g, op)
    (text,) = _need(op, "text")
    if not isinstance(text, str) or not text.strip():
        raise StoryGraphError("op 'add_note': text must be a non-empty string")
    ctx.append(partial(_fx_note, folder=node.folder, text=text))


def _op_set_state(g, op, ctx):
    node = _node(g, op)
    (state,) = _need(op, "state")
    node.state = state


def _op_select_image(g, op, ctx):
    node = _node(g, op)
    (name,) = _need(op, "name")
    if not isinstance(name, str) or not name:
        raise StoryGraphError("op 'select_image': name must be a file name")
    if name not in node.selected:
        node.selected.append(name)


def _op_unselect_image(g, op, ctx):
    node = _node(g, op)
    (name,) = _need(op, "name")
    if name not in node.selected:
        raise StoryGraphError(f"op 'unselect_image': {name!r} is not selected on {node.id}")
    node.selected.remove(name)


def _op_choose_alternate(g, op, ctx):
    group = _group(g, op)
    (chosen,) = _need(op, "chosen")
    group.chosen = chosen


_OPS = {
    "add_node": _op_add_node, "rename_node": _op_rename_node, "move_node": _op_move_node,
    "set_lane": _op_set_lane, "delete_node": _op_delete_node, "add_link": _op_add_link,
    "remove_link": _op_remove_link, "group_alternates": _op_group_alternates,
    "ungroup_alternates": _op_ungroup_alternates, "add_note": _op_add_note,
    "set_state": _op_set_state, "select_image": _op_select_image,
    "unselect_image": _op_unselect_image, "choose_alternate": _op_choose_alternate,
}


def _run_op(g: StoryGraph, op, actor: str, effects: list) -> None:
    if not isinstance(op, dict) or not isinstance(op.get("op"), str):
        raise StoryGraphError("each op must be an object with an 'op' name")
    name = op["op"]
    fn = _OPS.get(name)
    if fn is None:
        raise StoryGraphError(f"unknown op {name!r}")
    if name in OWNER_ONLY and actor != "owner":
        raise StoryGraphForbidden(f"op {name!r} is owner-only; actor {actor!r} may not use it")
    fn(g, op, effects)


# --------------------------------------------------------------------------- commit

def _commit(store: Path, current: StoryGraph, raw, new: StoryGraph, effects: list) -> None:
    """Folder effects, then snapshot, then graph write; folder effects roll back on failure."""
    undos = []
    try:
        for fx in effects:
            undos.append(fx(store))
        _ensure_dir(store, store / "snapshots")
        _atomic_write(store / "snapshots" / f"{current.revision}.json",
                      raw if raw is not None else _dump(current))
        _atomic_write(store / "graph.json", _dump(new))
    except BaseException:
        for undo_fx in reversed(undos):
            try:
                undo_fx()
            except OSError:
                log.exception("rollback of a folder change failed")
        raise
    _prune(store)


def _prune(store: Path) -> None:
    snaps = []
    for p in (store / "snapshots").glob("*.json"):
        if p.stem.isdigit():
            snaps.append((int(p.stem), p))
    snaps.sort(reverse=True)
    for _, p in snaps[SNAPSHOT_LIMIT:]:
        try:
            p.unlink()
        except OSError:
            log.warning("could not prune snapshot %s", p)


def apply(root, cfg, ops, *, actor, expected_revision=None) -> StoryGraph:
    store = store_dir(root, cfg)
    if not isinstance(ops, list) or not ops:
        raise StoryGraphError("ops must be a non-empty list")
    if expected_revision is not None and (isinstance(expected_revision, bool)
                                          or not isinstance(expected_revision, int)):
        raise StoryGraphError("expected_revision must be an integer or null")
    with _locked(store):
        current, raw = _read_current(store)
        if expected_revision is not None and expected_revision != current.revision:
            raise StoryGraphConflict(
                f"story graph is at revision {current.revision}, not {expected_revision}; "
                f"reload and try again")
        work = from_dict(to_dict(current))
        effects: list = []
        for op in ops:
            _run_op(work, op, actor, effects)
        work.extra.pop(UNDO_CURSOR, None)
        problems = validate(work)
        if problems:
            raise StoryGraphError("story graph change refused: " + "; ".join(problems))
        work.revision = current.revision + 1
        _commit(store, current, raw, work, effects)
        return work


def undo(root, cfg) -> StoryGraph:
    store = store_dir(root, cfg)
    if not (store / "graph.json").exists():
        raise StoryGraphError("nothing to undo")
    with _locked(store):
        current, raw = _read_current(store)
        cursor = current.extra.get(UNDO_CURSOR)
        base = cursor if isinstance(cursor, int) and not isinstance(cursor, bool) else current.revision
        target = base - 1
        if target < 0:
            raise StoryGraphError("nothing to undo")
        snap = store / "snapshots" / f"{target}.json"
        if snap.is_symlink() or not snap.exists():
            raise StoryGraphError(f"snapshot for revision {target} is no longer available")
        try:
            restored = _parse(snap.read_bytes(), str(snap))
        except OSError as exc:
            raise StoryGraphError(f"{snap} is unreadable: {exc}") from exc
        restored.extra[UNDO_CURSOR] = target
        restored.revision = current.revision + 1
        restored.next_id = max(restored.next_id, current.next_id)
        effects = [partial(_fx_remove, folder=n.folder)
                   for nid, n in sorted(current.nodes.items()) if nid not in restored.nodes]
        effects += [partial(_fx_restore, folder=n.folder)
                    for nid, n in sorted(restored.nodes.items()) if nid not in current.nodes]
        _commit(store, current, raw, restored, effects)
        return restored


# --------------------------------------------------------------------------- layout report

def layout_report(root, cfg) -> list:
    """Compare ``nodes/`` with the graph; recreate what is missing, report what is foreign."""
    store = store_dir(root, cfg)
    if not store.exists():
        return []
    root_r = Path(root).resolve()

    def rel(p: Path) -> str:
        return p.relative_to(root_r).as_posix()

    report = []
    with _locked(store):
        graph, _ = _read_current(store)
        owned = set()
        for node in sorted(graph.nodes.values(), key=lambda n: n.id):
            try:
                path = _node_path(store, node.folder)
            except StoryGraphError as exc:
                report.append({"kind": "bad-node-folder", "path": f"{node.id}: {exc}", "repaired": False})
                continue
            owned.add(path.name)
            nodes_root = store / "nodes"
            if not path.exists():
                renamed = []
                if nodes_root.is_dir():
                    renamed = [e for e in nodes_root.iterdir()
                               if e.name.startswith(node.id + "-") and e.name != path.name]
                if renamed:
                    report.append({"kind": "renamed-folder", "path": rel(renamed[0]), "repaired": False})
                    owned.update(e.name for e in renamed)
                    continue
                _fx_create(store, node.folder)
                report.append({"kind": "missing-node-folder", "path": rel(path), "repaired": True})
                continue
            for name in CONTENT_FOLDERS:
                sub = path / name
                if sub.is_symlink() or (sub.exists() and not sub.is_dir()):
                    report.append({"kind": "blocked-content-folder", "path": rel(sub), "repaired": False})
                elif not sub.exists():
                    sub.mkdir()
                    report.append({"kind": "missing-content-folder", "path": rel(sub), "repaired": True})
        nodes_root = store / "nodes"
        if nodes_root.is_dir():
            for entry in sorted(nodes_root.iterdir()):
                if entry.name.startswith(".") or entry.name in owned:
                    continue
                report.append({"kind": "unowned-folder", "path": rel(entry), "repaired": False})
    return report
