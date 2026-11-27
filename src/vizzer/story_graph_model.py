"""Story graph model: dataclasses, deterministic (de)serialization, validation.

Standard library only and no imports from the rest of Vizzer, so illmater can
vendor this file unchanged. Unknown fields are preserved in ``extra`` on the
graph, nodes, links and alternate groups so a load -> save round trip never
drops data another tool wrote.
"""
from __future__ import annotations

import copy
from collections import Counter
import re
from dataclasses import dataclass, field

SCHEMA = 1
LEVELS = ("movement", "scene", "beat", "shot", "angle")
STATES = ("owner-established", "proposed", "historical", "open")
LINK_KINDS = ("causal", "audience", "cut", "related")
ORDER_KINDS = ("causal", "audience")
CONTENT_FOLDERS = ("story", "script", "images", "vo+sounds", "notes")


class StoryGraphFormatError(ValueError):
    """graph.json is not a valid story graph document."""


@dataclass
class Origin:
    file: str
    path: str
    anchor: str
    sha256: str


@dataclass
class Node:
    id: str
    level: str
    title: str
    parent: str | None
    order: int
    state: str
    wiki_state: str | None
    folder: str
    lanes: dict = field(default_factory=dict)
    selected: list = field(default_factory=list)
    origins: list = field(default_factory=list)
    extra: dict = field(default_factory=dict)


@dataclass
class Link:
    id: str
    source: str
    target: str
    kind: str
    label: str = ""
    extra: dict = field(default_factory=dict)


@dataclass
class AlternateGroup:
    id: str
    members: list = field(default_factory=list)
    chosen: str | None = None
    extra: dict = field(default_factory=dict)


@dataclass
class StoryGraph:
    schema: int = SCHEMA
    revision: int = 0
    next_id: int = 1
    nodes: dict = field(default_factory=dict)
    links: list = field(default_factory=list)
    alternates: list = field(default_factory=list)
    unplaced: list = field(default_factory=list)
    extra: dict = field(default_factory=dict)


_ORIGIN_KEYS = ("file", "path", "anchor", "sha256")
_NODE_KEYS = ("id", "level", "title", "parent", "order", "state", "wiki_state",
              "folder", "lanes", "selected", "origins")
_NODE_REQUIRED = ("id", "level", "title", "parent", "order", "state", "folder")
_LINK_KEYS = ("id", "source", "target", "kind", "label")
_LINK_REQUIRED = ("id", "source", "target", "kind")
_GROUP_KEYS = ("id", "members", "chosen")
_GROUP_REQUIRED = ("id", "members")
_TOP_KEYS = ("schema", "revision", "next_id", "nodes", "links", "alternates", "unplaced")
_NODE_ID_RE = re.compile(r"^n[0-9]{4,12}\Z")
_LINK_ID_RE = re.compile(r"^l[0-9]{4,12}\Z")
_GROUP_ID_RE = re.compile(r"^a[0-9]{4,12}\Z")
_LONG_TOKEN_RE = re.compile(r"\S{81,}")
_TOP_REQUIRED = ("schema", "revision", "next_id", "nodes")


def empty_graph() -> StoryGraph:
    return StoryGraph()


def _fail(message: str):
    raise StoryGraphFormatError(message)


def _obj(value, subject):
    if not isinstance(value, dict):
        _fail(f"{subject} must be an object")
    return value


def _require(d, keys, subject):
    _obj(d, subject)
    missing = [k for k in keys if k not in d]
    if missing:
        _fail(f"{subject} is missing {', '.join(missing)}")


def _extra(d: dict, known) -> dict:
    return {k: v for k, v in d.items() if k not in known}


def _int(value, subject) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        _fail(f"{subject} must be an integer")
    return value


def _str(value, subject) -> str:
    if not isinstance(value, str):
        _fail(f"{subject} must be a string")
    return value


def _opt_str(value, subject):
    if value is not None and not isinstance(value, str):
        _fail(f"{subject} must be a string or null")
    return value


def _list(value, subject) -> list:
    if not isinstance(value, list):
        _fail(f"{subject} must be a list")
    return value


def _str_list(value, subject) -> list:
    return [_str(v, f"{subject} entry") for v in _list(value, subject)]


def from_dict(data: dict, *, copy: bool = True) -> StoryGraph:
    """Build a graph from JSON-like data.

    By default ``data`` is deep-copied first, so the graph shares nothing with the caller's
    dict. ``copy=False`` skips that copy: the graph then holds ``data``'s nested lists and
    dicts, so pass it only data you own and will never read or change again.
    """
    try:
        return _from_dict(data, copy)
    except RecursionError:
        _fail("story graph is nested too deeply")


def _from_dict(data: dict, copy_input: bool = True) -> StoryGraph:
    data = _obj(data, "story graph")
    if copy_input:
        data = copy.deepcopy(data)
    _require(data, ("schema",), "story graph")
    schema = data["schema"]
    if isinstance(schema, bool) or not isinstance(schema, int) or schema != SCHEMA:
        _fail(f"unsupported story graph schema {schema!r}; this version reads schema {SCHEMA}")
    _require(data, _TOP_REQUIRED, "story graph")
    nodes_raw = _obj(data["nodes"], "nodes")
    nodes = {}
    for key, raw in nodes_raw.items():
        _require(raw, _NODE_REQUIRED, f"node {key}")
        who = f"node {key}"
        if _str(raw["id"], f"{who} id") != key:
            _fail(f"node key {key!r} does not match its id {raw['id']!r}")
        origins = []
        for o in _list(raw.get("origins", []), f"{who} origins"):
            _require(o, _ORIGIN_KEYS, f"{who} origin")
            origins.append(Origin(**{k: _str(o[k], f"{who} origin {k}") for k in _ORIGIN_KEYS}))
        lanes = _obj(raw.get("lanes", {}), f"{who} lanes")
        for lk, lv in lanes.items():
            _str(lk, f"{who} lanes key")
            _int(lv, f"{who} lanes {lk}")
        nodes[key] = Node(
            id=key, level=_str(raw["level"], f"{who} level"),
            title=_str(raw["title"], f"{who} title"),
            parent=_opt_str(raw["parent"], f"{who} parent"),
            order=_int(raw["order"], f"{who} order"),
            state=_str(raw["state"], f"{who} state"),
            wiki_state=_opt_str(raw.get("wiki_state"), f"{who} wiki_state"),
            folder=_str(raw["folder"], f"{who} folder"), lanes=lanes,
            selected=_str_list(raw.get("selected", []), f"{who} selected"),
            origins=origins, extra=_extra(raw, _NODE_KEYS),
        )
    links = []
    for raw in _list(data.get("links", []), "links"):
        _require(raw, _LINK_REQUIRED, "link")
        lid = _str(raw["id"], "link id")
        who = f"link {lid}"
        links.append(Link(
            id=lid, source=_str(raw["source"], f"{who} source"),
            target=_str(raw["target"], f"{who} target"), kind=_str(raw["kind"], f"{who} kind"),
            label=_str(raw.get("label", ""), f"{who} label"), extra=_extra(raw, _LINK_KEYS)))
    groups = []
    for raw in _list(data.get("alternates", []), "alternates"):
        _require(raw, _GROUP_REQUIRED, "alternate group")
        gid = _str(raw["id"], "alternate group id")
        who = f"alternate group {gid}"
        groups.append(AlternateGroup(
            id=gid, members=_str_list(raw["members"], f"{who} members"),
            chosen=_opt_str(raw.get("chosen"), f"{who} chosen"),
            extra=_extra(raw, _GROUP_KEYS)))
    return StoryGraph(
        schema=SCHEMA, revision=_int(data["revision"], "revision"),
        next_id=_int(data["next_id"], "next_id"), nodes=nodes, links=links,
        alternates=groups, unplaced=_str_list(data.get("unplaced", []), "unplaced"),
        extra=_extra(data, _TOP_KEYS),
    )


def _norm(value):
    """Copy of a JSON-like value with dict keys sorted recursively (lists keep order)."""
    if isinstance(value, dict):
        return {k: _norm(value[k]) for k in sorted(value, key=str)}
    if isinstance(value, list):
        return [_norm(v) for v in value]
    return copy.deepcopy(value)


def to_dict(graph: StoryGraph) -> dict:
    """Stable key order: known keys in declared order, then unknown keys sorted.

    Nodes are written sorted by id, ``lanes`` and every dict inside an extra value
    are key-sorted, and the result shares nothing with ``graph``.
    """
    def tail(extra):
        return {k: _norm(extra[k]) for k in sorted(extra, key=str)}

    nodes = {}
    for nid, n in sorted(graph.nodes.items(), key=lambda kv: str(kv[0])):
        nodes[nid] = {
            "id": n.id, "level": n.level, "title": n.title, "parent": n.parent,
            "order": n.order, "state": n.state, "wiki_state": n.wiki_state,
            "folder": n.folder, "lanes": _norm(n.lanes), "selected": list(n.selected),
            "origins": [{k: getattr(o, k) for k in _ORIGIN_KEYS} for o in n.origins],
            **tail(n.extra),
        }
    return {
        "schema": graph.schema, "revision": graph.revision, "next_id": graph.next_id,
        "nodes": nodes,
        "links": [{"id": l.id, "source": l.source, "target": l.target, "kind": l.kind,
                   "label": l.label, **tail(l.extra)} for l in graph.links],
        "alternates": [{"id": g.id, "members": list(g.members), "chosen": g.chosen,
                        **tail(g.extra)} for g in graph.alternates],
        "unplaced": list(graph.unplaced),
        **tail(graph.extra),
    }


def new_id(graph: StoryGraph, prefix: str) -> str:
    value = f"{prefix}{graph.next_id:04d}"
    graph.next_id += 1
    return value


def children(graph: StoryGraph, node_id: str | None) -> list:
    kids = [n for n in graph.nodes.values() if n.parent == node_id]
    if node_id is None:
        kids = [n for n in kids if n.level == LEVELS[0]]
    return sorted(kids, key=lambda n: (n.order, n.id))


def _find_cycles(edges: dict) -> list:
    """Return one node list per cycle found (iterative DFS, terminates)."""
    state = {}
    cycles = []
    for start in sorted(edges):
        if start in state:
            continue
        state[start] = 1
        stack = [(start, iter(sorted(edges.get(start, ()))))]
        path = [start]
        while stack:
            node, it = stack[-1]
            nxt = next(it, None)
            if nxt is None:
                state[node] = 2
                stack.pop()
                path.pop()
            elif state.get(nxt) == 1:
                cycles.append(path[path.index(nxt):])
            elif nxt not in state:
                state[nxt] = 1
                stack.append((nxt, iter(sorted(edges.get(nxt, ())))))
                path.append(nxt)
    return cycles


def validate(graph: StoryGraph) -> list:
    problems = []
    nodes = graph.nodes
    for n in nodes.values():
        if not _NODE_ID_RE.match(n.id):
            problems.append(f"node id {n.id} does not match the id format n + 4 to 12 digits")
        for lk in n.lanes:
            if lk not in ORDER_KINDS:
                problems.append(f"node {n.id} lanes has unknown key {lk!r}")
        if n.level not in LEVELS:
            problems.append(f"node {n.id} has unknown level {n.level!r}")
        if n.state not in STATES:
            problems.append(f"node {n.id} has unknown state {n.state!r}")
        if n.wiki_state is not None and n.wiki_state not in STATES:
            problems.append(f"node {n.id} has invalid wiki_state {n.wiki_state!r}")
        for s in n.selected:
            if "/" in s or "\\" in s:
                problems.append(f"node {n.id} selected entry {s!r} contains a path separator")
        if n.parent is None:
            continue
        parent = nodes.get(n.parent)
        if parent is None:
            problems.append(f"node {n.id} parent {n.parent} does not exist")
        elif n.level in LEVELS and parent.level in LEVELS:
            want = LEVELS.index(n.level) - 1
            if want < 0 or LEVELS.index(parent.level) != want:
                if want < 0:
                    problems.append(
                        f"node {n.id} is a movement with parent {parent.id}; "
                        f"a movement must have no parent")
                else:
                    problems.append(
                        f"node {n.id} ({n.level}) has parent {parent.id} ({parent.level}); "
                        f"its parent must be a {LEVELS[want]}")
    for n in nodes.values():
        seen = {n.id}
        cur = n.parent
        while cur is not None and cur in nodes:
            if cur in seen:
                if cur == n.id:
                    problems.append(f"node {n.id} is its own ancestor")
                break
            seen.add(cur)
            cur = nodes[cur].parent
    endpoints = set(nodes) | {g.id for g in graph.alternates}
    edges = {k: {} for k in ORDER_KINDS}
    for link in graph.links:
        if link.kind not in LINK_KINDS:
            problems.append(f"link {link.id} has unknown kind {link.kind!r}")
        for role, end in (("source", link.source), ("target", link.target)):
            if end not in endpoints:
                problems.append(f"link {link.id} {role} {end} does not exist")
        if link.kind in edges:
            edges[link.kind].setdefault(link.source, set()).add(link.target)
    for kind, adj in edges.items():
        for cyc in _find_cycles(adj):
            problems.append(f"{kind} cycle: {' -> '.join(cyc + [cyc[0]])}")
    owner = {}
    for g in graph.alternates:
        if len(set(g.members)) < len(g.members):
            problems.append(f"alternate group {g.id} has a duplicate member")
        elif len(g.members) < 2:
            problems.append(f"alternate group {g.id} has fewer than two members")
        for m in dict.fromkeys(g.members):
            if m in owner and owner[m] != g.id:
                problems.append(f"node {m} is in two alternate groups: {owner[m]} and {g.id}")
            owner.setdefault(m, g.id)
        found = [nodes[m] for m in g.members if m in nodes]
        for m in g.members:
            if m not in nodes:
                problems.append(f"alternate group {g.id} member {m} does not exist")
        if len({n.parent for n in found}) > 1:
            problems.append(f"alternate group {g.id} members have different parents")
        if len({n.level for n in found}) > 1:
            problems.append(f"alternate group {g.id} members have different levels")
        if g.chosen is not None and g.chosen not in g.members:
            problems.append(f"alternate group {g.id} chosen {g.chosen} is not a member")
    for kind, ids_, rx in (("link", [l.id for l in graph.links], _LINK_ID_RE),
                           ("alternate group", [g.id for g in graph.alternates], _GROUP_ID_RE)):
        for i in ids_:
            if not rx.match(i):
                problems.append(f"{kind} id {i} does not match the id format "
                                f"{rx.pattern[1]} + 4 to 12 digits")
        for i in sorted(k for k, c in Counter(ids_).items() if c > 1):
            problems.append(f"duplicate {kind} id {i}")
    users = {}
    for kind, ids_ in (("node", list(nodes)), ("link", sorted({l.id for l in graph.links})),
                       ("alternate group", sorted({g.id for g in graph.alternates}))):
        for i in ids_:
            users.setdefault(i, []).append(kind)
    for i, kinds in sorted(users.items()):
        if len(kinds) > 1:
            problems.append(f"id {i} is used by more than one of node, link, group "
                            f"({', '.join(kinds)})")
    seen_folders = {}
    for n in nodes.values():
        parts = n.folder.split("/")
        if not (len(parts) == 2 and parts[0] == "nodes" and parts[1] not in ("", ".", "..")
                and "\\" not in parts[1] and "\x00" not in parts[1]):
            problems.append(f"node {n.id} folder {n.folder!r} must be nodes/<name> with one path component")
        elif n.folder in seen_folders:
            problems.append(f"nodes {seen_folders[n.folder]} and {n.id} share folder {n.folder!r}")
        else:
            seen_folders[n.folder] = n.id
    ids = [i for i in nodes if _NODE_ID_RE.match(i)] \
        + [l.id for l in graph.links if _LINK_ID_RE.match(l.id)] \
        + [g.id for g in graph.alternates if _GROUP_ID_RE.match(g.id)]
    suffixes = [int(i[1:]) for i in ids]
    if suffixes and graph.next_id <= max(suffixes):
        problems.append(
            f"next_id {graph.next_id} is not greater than the highest existing id suffix "
            f"{max(suffixes)}; new ids would be reused")
    listed = set()
    for uid in graph.unplaced:
        listed.add(uid)
        n = nodes.get(uid)
        if n is None:
            problems.append(f"unplaced entry {uid} does not exist")
        elif n.level == LEVELS[0]:
            problems.append(f"unplaced entry {uid} is a movement")
        elif n.parent is not None:
            problems.append(f"unplaced entry {uid} has a parent ({n.parent})")
    for n in nodes.values():
        if n.parent is None and n.level in LEVELS[1:] and n.id not in listed:
            problems.append(f"node {n.id} has no parent but is missing from unplaced")
    return [_LONG_TOKEN_RE.sub(lambda m: m.group(0)[:80] + "\u2026", p) for p in problems]
