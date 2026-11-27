"""Story graph model: dataclasses, deterministic (de)serialization, validation.

Standard library only and no imports from the rest of Vizzer, so illmater can
vendor this file unchanged. Unknown fields are preserved in ``extra`` on the
graph, nodes, links and alternate groups so a load -> save round trip never
drops data another tool wrote.
"""
from __future__ import annotations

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
_LINK_KEYS = ("id", "source", "target", "kind", "label")
_GROUP_KEYS = ("id", "members", "chosen")
_TOP_KEYS = ("schema", "revision", "next_id", "nodes", "links", "alternates", "unplaced")


def empty_graph() -> StoryGraph:
    return StoryGraph()


def _fail(message: str):
    raise StoryGraphFormatError(message)


def _require(d, keys, subject):
    if not isinstance(d, dict):
        _fail(f"{subject} must be an object")
    missing = [k for k in keys if k not in d]
    if missing:
        _fail(f"{subject} is missing {', '.join(missing)}")


def _extra(d: dict, known) -> dict:
    return {k: v for k, v in d.items() if k not in known}


def _int(value, subject) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        _fail(f"{subject} must be an integer")
    return value


def _list(value, subject) -> list:
    if not isinstance(value, list):
        _fail(f"{subject} must be a list")
    return value


def from_dict(data: dict) -> StoryGraph:
    _require(data, ("schema",), "story graph")
    if data["schema"] != SCHEMA:
        _fail(f"unsupported story graph schema {data['schema']!r}; this version reads schema {SCHEMA}")
    _require(data, _TOP_KEYS, "story graph")
    nodes_raw = data["nodes"]
    if not isinstance(nodes_raw, dict):
        _fail("nodes must be an object keyed by node id")
    nodes = {}
    for key, raw in nodes_raw.items():
        _require(raw, _NODE_KEYS, f"node {key}")
        if raw["id"] != key:
            _fail(f"node key {key!r} does not match its id {raw['id']!r}")
        origins = []
        for o in _list(raw["origins"], f"node {key} origins"):
            _require(o, _ORIGIN_KEYS, f"node {key} origin")
            origins.append(Origin(**{k: o[k] for k in _ORIGIN_KEYS}))
        if not isinstance(raw["lanes"], dict):
            _fail(f"node {key} lanes must be an object")
        nodes[key] = Node(
            id=raw["id"], level=raw["level"], title=raw["title"], parent=raw["parent"],
            order=_int(raw["order"], f"node {key} order"), state=raw["state"],
            wiki_state=raw["wiki_state"], folder=raw["folder"], lanes=dict(raw["lanes"]),
            selected=list(_list(raw["selected"], f"node {key} selected")), origins=origins,
            extra=_extra(raw, _NODE_KEYS),
        )
    links = []
    for raw in _list(data["links"], "links"):
        _require(raw, _LINK_KEYS, "link")
        links.append(Link(**{k: raw[k] for k in _LINK_KEYS}, extra=_extra(raw, _LINK_KEYS)))
    groups = []
    for raw in _list(data["alternates"], "alternates"):
        _require(raw, _GROUP_KEYS, "alternate group")
        groups.append(AlternateGroup(
            id=raw["id"], members=list(_list(raw["members"], f"group {raw['id']} members")),
            chosen=raw["chosen"], extra=_extra(raw, _GROUP_KEYS)))
    return StoryGraph(
        schema=SCHEMA, revision=_int(data["revision"], "revision"),
        next_id=_int(data["next_id"], "next_id"), nodes=nodes, links=links,
        alternates=groups, unplaced=list(_list(data["unplaced"], "unplaced")),
        extra=_extra(data, _TOP_KEYS),
    )


def to_dict(graph: StoryGraph) -> dict:
    """Stable key order: known keys in declared order, then unknown keys sorted."""
    def tail(extra):
        return {k: extra[k] for k in sorted(extra)}

    nodes = {}
    for nid, n in graph.nodes.items():
        nodes[nid] = {
            "id": n.id, "level": n.level, "title": n.title, "parent": n.parent,
            "order": n.order, "state": n.state, "wiki_state": n.wiki_state,
            "folder": n.folder, "lanes": dict(n.lanes), "selected": list(n.selected),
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
                expected = LEVELS[want] if want >= 0 else "no parent"
                problems.append(
                    f"node {n.id} ({n.level}) has parent {parent.id} ({parent.level}); "
                    f"its parent must be a {expected}")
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
        if len(g.members) < 2:
            problems.append(f"alternate group {g.id} has fewer than two members")
        for m in g.members:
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
    return problems
