"""Story graph seed: copy an existing story project's content into the story structure.

``seed`` reads the project's Markdown/text files (never modifies them), plans a
tree of nodes, creates every node through ``story_graph_store.apply`` as the
``agent`` actor, then copies text into each node's folders and records an Origin
for every copy. Only ``.md`` and ``.txt`` are copied; images are never seeded.
The store folder and the project's ``vizzer/`` folder are excluded from every
glob.

Configuration (``[story_graph.seed]``): ``movements`` is ``"path#Heading"``;
``scenes`` and ``shots`` are lists of globs; ``beats`` is a list of
``"path#Heading"``.

Heuristics (everything beyond the plan's pinned rules; kept deliberately simple):

* Heading match: an anchor names the first heading whose text equals it, ignoring
  case and Markdown emphasis. A section runs to the next heading of the same or a
  higher level. A configured anchor that is not found is logged and skipped.
* Movements: each data row of the first Markdown table in the anchor's section. Title
  is the row's second cell (first when there is only one). The row line is copied to
  ``story/outline.md``. Links in the row (resolved relative to the outline) decide
  which scenes belong to it.
* Scenes: one per file matched by the ``scenes`` globs, in config order then path
  order. Title is the first ``#`` heading, else the file stem (the folder name for
  ``README``/``index`` files). Parent is the first movement whose row links the file
  or its folder (README/index only); no linking row leaves the scene unplaced.
* Beats: under each beats anchor, in this order of preference: sub-headings (the
  shallowest level, excluding dialogue/script headings), else table rows, else
  top-level list items (indented lines continue an item). Title is the item's lead
  text cut at the first " - ", ": " or ". " (60 characters at most) or the heading.
  The beat's text is copied to ``story/<slug of title>.md``. A beat's parent is the
  scene seeded from the same page, else it is unplaced.
* Script: a heading containing the word dialogue or script (whole word, optional
  plural, any case) starts a section that is copied to ``script/<slug>.md`` and left
  out of the ``story/`` copy of the same source. Applies to scenes and beats.
* Shots: one per file matched by the ``shots`` globs in filename order, the file copied
  to ``images/``. A ``.md`` file with level-2 sections headed ``1 — Title`` (number) or
  ``A — Title`` (capital letter), separated by a dash, is split: one shot per section,
  titled by the heading, each fenced block in the section copied to ``images/`` as its
  own ``.txt`` named after the line above it (``prompt-N`` when there is none); a
  section with no fenced block is copied whole. Letter sections form an alternate
  group only when the file also says "alternative(s)"/"alternate(s)" outright.
  Files whose names start with a number and an optional letter (``02``, ``02a``)
  belong to one number; a file whose name after that prefix (or whole stem) slugs to
  a beat's title is placed under that beat, and so is its whole number. Anything
  else goes under a placeholder scene and beat: one shared placeholder
  ("Numbered prompts") for numbered files, one per named package (the file stem).
  Placeholder scenes are parentless (unplaced).
* ``wiki_state``: the earliest of ``owner-established``, ``proposed``, ``historical``,
  ``open`` (whole words, any case) in the node's copied text. Prompt text (fenced
  blocks and ``.txt`` prompt files) is not searched, because prompts routinely say
  "open"; a section shot searches its heading and the prose around its prompts.
* Duplicates: text identical (after stripping) to something already copied to the
  same node is skipped and counted.
* Anchors recorded in an Origin: movement ``<heading> > <title>``; beat
  ``<heading> > <title>``; scene or whole-file prompt ``""``; package section its
  heading text; a script copy the dialogue heading's text. Equal anchors within a
  source get `` (2)``, `` (3)``... Origin ``file`` is the copy's path inside the node
  folder (``story/outline.md``), so a name can be found in any of the folders.
* Re-seed (any existing node): only units whose ``(path, anchor)`` is not recorded
  are added, each as a parentless node; a new movement is simply appended. Nothing
  is moved, renamed, relinked or deleted, and ``state`` is never written.
  ``wiki_state`` follows the source's current word.

* Placement by links: a scene page, or a named prompt package, that no outline row
  links takes the movement of the first already-placed scene whose text links to it
  (breadth-first from the placed scenes, in outline order). A package placeholder
  scene is then parented to that movement instead of staying unplaced.

One ``apply`` call (one revision, one undo) creates the whole tree: ``add_node`` with
refs, ``set_wiki_state``, ``add_origin`` and ``group_alternates``. Files are copied into
the node folders after it succeeds; a copy that fails is reported in
``SeedReport.copy_errors`` and the applied graph is left as it is.
"""
from __future__ import annotations

import hashlib
import logging
import os
import posixpath
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

from . import story_graph_store as store
from .story_graph_model import STATES

log = logging.getLogger(__name__)

TEXT_SUFFIXES = (".md", ".txt")
NUMBERED_PLACEHOLDER = "Numbered prompts"


@dataclass
class SeedReport:
    created: int = 0
    copied: int = 0
    duplicates_skipped: int = 0
    unplaced: int = 0
    changed_originals: list = field(default_factory=list)
    tree: str = ""
    placeholders: list = field(default_factory=list)
    copy_errors: list = field(default_factory=list)


# --------------------------------------------------------------------------- markdown

_FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})")
_HEAD_RE = re.compile(r"^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$")
_SCRIPT_RE = re.compile(r"\b(?:dialogue|script)s?\b", re.I)
_STATE_RE = re.compile(r"(?<![\w-])(owner[- ]established|proposed|historical|open)(?![\w-])", re.I)
_LINK_RE = re.compile(r"\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
_SEP_RE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")
_ITEM_RE = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(.*\S)\s*$")
_SECTION_RE = re.compile(r"^(?:(\d+)|([A-Z]))\s*[—–-]+\s*(.+)$")
_NUMBERED_FILE_RE = re.compile(r"^(\d+)([a-z]?)(?=$|[-_ .])[-_ .]*(.*)$", re.I)
_UPDATED_RE = re.compile(r"\.updated-\d{4}-\d{2}-\d{2}(?:-\d+)?(?=\.[^./]*$|$)")


def _plain(text: str) -> str:
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*_`]+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _norm(text: str) -> str:
    return _plain(text).casefold()


def _headings(lines):
    out, fence = [], None
    for i, line in enumerate(lines):
        m = _FENCE_RE.match(line)
        if m:
            if fence is None:
                fence = m.group(1)[0]
            elif m.group(1)[0] == fence:
                fence = None
            continue
        if fence:
            continue
        h = _HEAD_RE.match(line)
        if h:
            out.append((i, len(h.group(1)), _plain(h.group(2))))
    return out


def _section_end(heads, k, n):
    level = heads[k][1]
    for i, lv, _ in heads[k + 1:]:
        if lv <= level:
            return i
    return n


def _find_section(lines, text):
    heads = _headings(lines)
    for k, (i, lv, t) in enumerate(heads):
        if _norm(t) == _norm(text):
            return i, _section_end(heads, k, len(lines)), lv
    return None


def _split_script(lines):
    """(lines without script sections, [(heading, section lines)])."""
    heads, n = _headings(lines), len(lines)
    drop, blocks, covered = [], [], -1
    for k, (i, _, t) in enumerate(heads):
        if i < covered or not _SCRIPT_RE.search(t):
            continue
        end = _section_end(heads, k, n)
        blocks.append((t, lines[i:end]))
        drop.append((i, end))
        covered = end
    rest = [l for j, l in enumerate(lines) if not any(a <= j < b for a, b in drop)]
    return rest, blocks


def _cells(line):
    s = line.strip()
    s = s[1:] if s.startswith("|") else s
    s = s[:-1] if s.endswith("|") else s
    return [c.strip() for c in s.split("|")]


def _table_rows(lines):
    """Data rows (line, cells) of the first table that has a separator row."""
    for j in range(1, len(lines)):
        if _SEP_RE.match(lines[j]) and lines[j - 1].lstrip().startswith("|"):
            rows = []
            for line in lines[j + 1:]:
                if not line.lstrip().startswith("|"):
                    break
                rows.append((line, _cells(line)))
            return rows
    return []


def _list_items(lines):
    """[(first-line text, item lines)] of the top-level list items."""
    starts = [(i, len(m.group(1).expandtabs(4))) for i, l in enumerate(lines)
              if (m := _ITEM_RE.match(l))]
    if not starts:
        return []
    top = min(ind for _, ind in starts)
    items, cur = [], None
    for l in lines:
        m = _ITEM_RE.match(l)
        indent = len(l) - len(l.lstrip()) if l.strip() else None
        if m and len(m.group(1).expandtabs(4)) == top:
            if cur:
                items.append(cur)
            cur = [m.group(3), [l]]
        elif cur is not None:
            if indent is None or indent > top:
                cur[1].append(l)
            else:
                items.append(cur)
                cur = None
    if cur:
        items.append(cur)
    for item in items:
        while item[1] and not item[1][-1].strip():
            item[1].pop()
    return [(t, ls) for t, ls in items]


def _title(text: str, fallback: str) -> str:
    text = _plain(text)
    cut = len(text)
    for sep in (" — ", " – ", ": ", ". "):
        at = text.find(sep)
        if 0 < at < cut:
            cut = at
    text = text[:cut].strip()
    if len(text) > 60:
        text = text[:60].rsplit(" ", 1)[0] or text[:60]
    return text or fallback


def _beat_units(body, base_level):
    heads = _headings(body)
    sub = [(i, lv, t) for i, lv, t in heads if lv > base_level and not _SCRIPT_RE.search(t)]
    if sub:
        level = min(lv for _, lv, _ in sub)
        keep = {i for i, lv, _ in sub if lv == level}
        return [(t, body[i:_section_end(heads, k, len(body))])
                for k, (i, lv, t) in enumerate(heads) if i in keep]
    rows = _table_rows(body)
    if rows:
        units = []
        for line, cells in rows:
            first = cells[0] if cells else ""
            lead = cells[1] if len(cells) > 1 and re.fullmatch(r"#?\d*\.?", first) else first
            units.append((_title(lead, "Beat"), [line]))
        return units
    return [(_title(text, "Beat"), ls) for text, ls in _list_items(body)]


def _fenced(lines):
    """([(label, body)], prose lines outside fences)."""
    blocks, prose, fence, cur, label = [], [], None, None, ""
    last = ""
    for line in lines:
        m = _FENCE_RE.match(line)
        if m and fence is None:
            fence, cur, label = m.group(1)[0], [], last
            continue
        if m and fence == m.group(1)[0]:
            blocks.append((label, "\n".join(cur)))
            fence = None
            continue
        if fence:
            cur.append(line)
        else:
            prose.append(line)
            if line.strip():
                last = line
    if fence:
        blocks.append((label, "\n".join(cur)))
    return blocks, prose


def _state_of(text: str):
    m = _STATE_RE.search(text)
    if not m:
        return None
    word = m.group(1).lower().replace(" ", "-")
    return word if word in STATES else None


def _humanize(stem: str) -> str:
    return re.sub(r"[-_]+", " ", stem).strip() or stem


def _links(line: str, page: str) -> set:
    out = set()
    for target in _LINK_RE.findall(line):
        target = unquote(target.split("#", 1)[0])
        if not target or target.startswith("/") or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            continue
        out.add(posixpath.normpath(posixpath.join(posixpath.dirname(page), target)))
    return out


# --------------------------------------------------------------------------- plan

@dataclass(eq=False)
class _Copy:
    folder: str
    name: str
    data: bytes
    path: str
    anchor: str
    sha: str


@dataclass(eq=False)
class _P:
    level: str
    title: str
    key: tuple | None = None
    wiki_state: str | None = None
    placeholder: bool = False
    parent: "_P | None" = None
    children: list = field(default_factory=list)
    copies: list = field(default_factory=list)
    links: set = field(default_factory=set)
    dups: int = 0
    source: str | None = None
    ref: str | None = None
    new: bool = True
    id: str | None = None
    seen: set = field(default_factory=set)
    names: set = field(default_factory=set)

    def add(self, folder, name, text, path, anchor, sha, data=None):
        digest = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
        if digest in self.seen:
            self.dups += 1
            return
        self.seen.add(digest)
        stem, ext = os.path.splitext(name)
        n, cand = 1, name
        while (folder, cand) in self.names:
            n += 1
            cand = f"{stem}-{n}{ext}"
        self.names.add((folder, cand))
        if data is None:
            data = (text if text.endswith("\n") else text + "\n").encode("utf-8")
        self.copies.append(_Copy(folder, cand, data, path, anchor, sha))


def _link(parent: _P, child: _P) -> None:
    child.parent = parent
    parent.children.append(child)


class _Source:
    """Reads project files once; resolves globs inside the project."""

    def __init__(self, root, cfg):
        self.root = Path(root).resolve()
        rel = store.store_dir(root, cfg).relative_to(self.root)
        self.skip = [rel.parts, ("vizzer",)]
        self.cache = {}
        self.used = set()

    def excluded(self, rel: str) -> bool:
        parts = tuple(rel.split("/"))
        return any(parts[:len(s)] == s for s in self.skip)

    def glob(self, pattern):
        pattern = str(pattern)
        if not pattern.strip() or Path(pattern).is_absolute() or ".." in Path(pattern).parts:
            raise store.StoryGraphError(f"seed pattern {pattern!r} must be relative to the project")
        try:
            hits = sorted(self.root.glob(pattern))
        except (NotImplementedError, ValueError) as exc:
            raise store.StoryGraphError(f"seed pattern {pattern!r} is not usable: {exc}") from exc
        out = []
        for p in hits:
            if p.suffix.lower() not in TEXT_SUFFIXES or p.is_symlink() or not p.is_file():
                continue
            try:
                p.resolve().relative_to(self.root)
                rel = p.relative_to(self.root).as_posix()
            except ValueError:
                continue
            if not self.excluded(rel):
                out.append(rel)
        return out

    def read(self, rel: str):
        """(text, sha256 of the full bytes, bytes) or None."""
        if rel not in self.cache:
            result = None
            path = self.root / rel
            if (not self.excluded(rel) and path.suffix.lower() in TEXT_SUFFIXES
                    and path.is_file() and not path.is_symlink()):
                data = path.read_bytes()
                try:
                    result = (data.decode("utf-8"), hashlib.sha256(data).hexdigest(), data)
                except UnicodeDecodeError:
                    log.warning("seed: %s is not UTF-8 text and was skipped", rel)
            else:
                log.warning("seed: %s is not a readable .md/.txt file in the project", rel)
            self.cache[rel] = result
        return self.cache[rel]

    def anchor(self, path: str, anchor: str) -> str:
        n, cand = 1, anchor
        while (path, cand) in self.used:
            n += 1
            cand = f"{anchor} ({n})"
        self.used.add((path, cand))
        return cand


def _as_list(value):
    if value is None:
        return []
    return [value] if isinstance(value, str) else [str(v) for v in value]


def _split_spec(spec: str):
    path, _, head = str(spec).partition("#")
    return path.strip(), head.strip()


def _section_body(src: _Source, spec: str):
    """(path, heading, body lines, heading level) or None."""
    path, head = _split_spec(spec)
    page = src.read(path)
    if page is None:
        return None
    lines = page[0].splitlines()
    if not head:
        return path, head, lines, 0
    found = _find_section(lines, head)
    if found is None:
        log.warning("seed: heading %r not found in %s", head, path)
        return None
    start, end, level = found
    return path, head, lines[start + 1:end], level


def _plan_movements(src: _Source, spec):
    got = _section_body(src, spec)
    if got is None:
        return []
    path, head, body, _ = got
    sha = src.read(path)[1]
    out = []
    for line, cells in _table_rows(body):
        title = _plain(cells[1] if len(cells) > 1 else cells[0]) if cells else ""
        if not title:
            continue
        p = _P("movement", title, key=(path, src.anchor(path, f"{head} > {title}")))
        p.links = _links(line, path)
        p.wiki_state = _state_of(line)
        p.add("story", "outline.md", line.strip(), path, p.key[1], sha)
        out.append(p)
    return out


def _copy_with_script(p: _P, lines, name, path, anchor, sha, whole=None):
    rest, blocks = _split_script(lines)
    text = "\n".join(rest)
    if whole is not None and not blocks:
        p.add("story", name, text, path, anchor, sha, data=whole)
    elif text.strip():
        p.add("story", name, text, path, anchor, sha)
    for heading, sec in blocks:
        p.add("script", store.slug(heading) + ".md", "\n".join(sec), path, heading, sha)
    return text


def _plan_scenes(src: _Source, patterns, movements):
    out, seen = [], set()
    for pattern in patterns:
        for rel in src.glob(pattern):
            if rel in seen:
                continue
            seen.add(rel)
            text, sha, data = src.read(rel)
            lines = text.splitlines()
            base = posixpath.basename(rel)
            stem = posixpath.splitext(base)[0]
            index = stem.lower() in ("readme", "index")
            h1 = next((t for _, lv, t in _headings(lines) if lv == 1), "")
            title = h1 or _humanize(posixpath.basename(posixpath.dirname(rel)) if index and
                                    posixpath.dirname(rel) else stem)
            p = _P("scene", title, key=(rel, src.anchor(rel, "")))
            story = _copy_with_script(p, lines, base, rel, "", sha, whole=data)
            p.wiki_state = _state_of(story)
            folder = posixpath.dirname(rel)
            for m in movements:
                if rel in m.links or (index and folder in m.links):
                    _link(m, p)
                    break
            out.append(p)
    return out


def _plan_beats(src: _Source, specs, scenes):
    out = []
    for spec in specs:
        got = _section_body(src, spec)
        if got is None:
            continue
        path, head, body, level = got
        sha = src.read(path)[1]
        scene = next((s for s in scenes if s.key[0] == path), None)
        for title, lines in _beat_units(body, level):
            p = _P("beat", title, key=(path, src.anchor(path, f"{head} > {title}")))
            story = _copy_with_script(p, lines, store.slug(title) + ".md", path, p.key[1], sha)
            p.wiki_state = _state_of(story)
            if scene is not None:
                _link(scene, p)
            out.append(p)
    return out


def _plan_shots(src: _Source, patterns, beats):
    files = []
    for pattern in patterns:
        files += [r for r in src.glob(pattern) if r not in files]
    groups = {}          # group key -> [(shot, rest-of-stem)]
    alternates = []
    for rel in files:
        text, sha, data = src.read(rel)
        base = posixpath.basename(rel)
        stem = posixpath.splitext(base)[0]
        shots = []
        if rel.lower().endswith(".md"):
            lines = text.splitlines()
            heads = _headings(lines)
            secs = []
            for k, (i, lv, t) in enumerate(heads):
                m = _SECTION_RE.match(t) if lv == 2 else None
                if m:
                    secs.append((m, t, lines[i:_section_end(heads, k, len(lines))]))
            numbered = [s for s in secs if s[0].group(1)]
            lettered = [s for s in secs if s[0].group(2)]
            stated = bool(re.search(r"alternat", text, re.I))
            chosen = numbered or (lettered if len(lettered) >= 2 else [])
            for m, t, sec in chosen:
                p = _P("shot", t, key=(rel, src.anchor(rel, t)))
                blocks, prose = _fenced(sec)
                p.wiki_state = _state_of("\n".join(prose))
                for n, (label, body) in enumerate(blocks, 1):
                    name = (store.slug(label) if label.strip() else f"prompt-{n}") + ".txt"
                    p.add("images", name, body, rel, t, sha)
                if not blocks:
                    p.add("images", store.slug(t) + ".md", "\n".join(sec), rel, t, sha)
                shots.append(p)
            if shots:
                if not numbered and stated:
                    alternates.append(shots)
                groups.setdefault(("pkg", stem), []).extend((s, None) for s in shots)
                continue
        p = _P("shot", _humanize(stem), key=(rel, src.anchor(rel, "")))
        if rel.lower().endswith(".md"):
            p.wiki_state = _state_of("\n".join(_fenced(text.splitlines())[1]))
        p.add("images", base, text, rel, "", sha, data=data)
        m = _NUMBERED_FILE_RE.match(stem)
        if m:
            groups.setdefault(("num", int(m.group(1))), []).append((p, m.group(3)))
        else:
            groups.setdefault(("file", stem), []).append((p, stem))
    by_slug = {}
    for b in beats:
        by_slug.setdefault(store.slug(b.title), b)
    holders, placeholders, shared = [], [], None
    for (kind, name), members in groups.items():
        beat = None
        for _, rest in members:
            if rest:
                beat = by_slug.get(store.slug(rest))
                if beat is not None:
                    break
        if beat is None:
            if kind == "num":
                title = NUMBERED_PLACEHOLDER
                if shared is None:
                    shared = _placeholder(title, holders, placeholders)
                beat = shared
            else:
                beat = _placeholder(_humanize(name), holders, placeholders,
                                    members[0][0].key[0])
        for shot, _ in members:
            _link(beat, shot)
    return holders, placeholders, alternates


def _placeholder(title, holders, placeholders, source=None):
    scene = _P("scene", title, placeholder=True, source=source)
    beat = _P("beat", title, placeholder=True)
    _link(scene, beat)
    holders.append(scene)
    placeholders.append(title)
    return beat


def _place_by_links(src: _Source, movements, scenes, holders) -> None:
    """Parent unplaced scenes and package placeholders under the movement of a placed page
    that links to them (breadth-first, outline order)."""
    def targets(scene):
        text = src.read(scene.key[0])[0]
        return _links(text.replace("\n", " "), scene.key[0])

    rel_links = {}
    queue = [s for m in movements for s in m.children if s.level == "scene"]
    for s in queue:
        rel_links[s.key[0]] = targets(s)
    seen = 0
    while seen < len(queue):
        page = queue[seen]
        seen += 1
        movement = page.parent
        for cand in scenes:
            if cand.parent is None and cand.key[0] != page.key[0] and (
                    cand.key[0] in rel_links[page.key[0]]
                    or (posixpath.splitext(posixpath.basename(cand.key[0]))[0].lower() in ("readme", "index")
                        and posixpath.dirname(cand.key[0]) in rel_links[page.key[0]])):
                _link(movement, cand)
                rel_links[cand.key[0]] = targets(cand)
                queue.append(cand)
    for h in holders:
        if h.source is None or h.parent is not None:
            continue
        for page in queue:
            if h.source in rel_links[page.key[0]]:
                _link(page.parent, h)
                break


def _dfs(roots):
    for r in roots:
        yield r
        yield from _dfs(r.children)


@dataclass
class _Plan:
    roots: list
    alternates: list
    placeholders: list
    first: bool
    existing: list     # planned nodes that already have a node, with .id set


def _plan_units(root, cfg):
    """(roots, alternate groups, placeholder titles) for every unit in the project."""
    src = _Source(root, cfg)
    opts = cfg.get("story_graph.seed", {}) or {}
    movements = []
    for spec in _as_list(opts.get("movements")):
        movements += _plan_movements(src, spec)
    scenes = _plan_scenes(src, _as_list(opts.get("scenes")), movements)
    beats = _plan_beats(src, _as_list(opts.get("beats")), scenes)
    holders, placeholders, alternates = _plan_shots(src, _as_list(opts.get("shots")), beats)
    _place_by_links(src, movements, scenes, holders)
    roots = (movements + [s for s in scenes if s.parent is None]
             + [b for b in beats if b.parent is None] + [h for h in holders if h.parent is None])
    return roots, alternates, placeholders


def _plan(root, cfg) -> tuple:
    roots, alternates, placeholders = _plan_units(root, cfg)
    graph = store.load(root, cfg)
    first = not graph.nodes
    existing = []
    if not first:
        recorded = {}
        for n in graph.nodes.values():
            for o in n.origins:
                recorded.setdefault((o.path, o.anchor), n.id)
        fresh = []
        for p in _dfs(roots):
            if p.placeholder:
                p.new = False
            elif p.key in recorded:
                p.new, p.id = False, recorded[p.key]
                existing.append(p)
            else:
                fresh.append(p)
        for p in fresh:
            p.parent, p.children = None, []
        roots = fresh
        alternates = [g for g in alternates if all(s in fresh for s in g)]
        placeholders = []
    return _Plan(roots, alternates, placeholders, first, existing), graph


def _label(p: _P) -> str:
    bits = []
    if p.wiki_state:
        bits.append(f"[wiki: {p.wiki_state}]")
    if p.placeholder:
        bits.append("(placeholder)")
    if p.copies:
        bits.append(f"({len(p.copies)} file{'s' if len(p.copies) != 1 else ''})")
    return f"{p.level}: {p.title}" + ("  " + " ".join(bits) if bits else "")


def _tree(plan: _Plan) -> str:
    lines = []
    mark = {id(s): f"alternative {i + 1}" for i, g in enumerate(plan.alternates) for s in g}

    def walk(p, depth):
        extra = f"  <{mark[id(p)]}>" if id(p) in mark else ""
        lines.append("  " * depth + _label(p) + extra)
        for c in p.children:
            walk(c, depth + 1)

    for r in plan.roots:
        if r.level == "movement":
            walk(r, 0)
    loose = [r for r in plan.roots if r.level != "movement"]
    if loose:
        lines.append("unplaced:")
        for r in loose:
            walk(r, 1)
    return "\n".join(lines)


# --------------------------------------------------------------------------- execution

def _write(folder: Path, name: str, data: bytes) -> str:
    if folder.is_symlink() or not folder.is_dir():
        raise store.StoryGraphError(f"{folder} is not a node folder")
    stem, ext = os.path.splitext(name)
    n, cand = 1, name
    while True:
        try:
            fd = os.open(folder / cand, os.O_WRONLY | os.O_CREAT | os.O_EXCL
                         | getattr(os, "O_NOFOLLOW", 0), 0o644)
        except FileExistsError:
            n += 1
            cand = f"{stem}-{n}{ext}"
            continue
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        return cand


def seed(root, cfg, *, dry_run: bool = False) -> SeedReport:
    root = Path(root)
    plan, graph = _plan(root, cfg)
    new = [p for p in _dfs(plan.roots) if p.new]
    report = SeedReport(
        created=len(new),
        copied=sum(len(p.copies) for p in new),
        duplicates_skipped=sum(p.dups for p in new),
        unplaced=sum(1 for p in new if p.parent is None and p.level != "movement"),
        tree=_tree(plan),
        placeholders=list(plan.placeholders),
    )
    if dry_run:
        report.changed_originals = _changed_paths(changed_originals(root, cfg))
        return report
    ops = []
    for i, p in enumerate(new):
        p.ref = f"p{i}"
        ops.append({"op": "add_node", "ref": p.ref, "level": p.level, "title": p.title,
                    "parent": f"@{p.parent.ref}" if p.parent else None})
    for p in new:
        if p.wiki_state:
            ops.append({"op": "set_wiki_state", "id": f"@{p.ref}", "wiki_state": p.wiki_state})
        for c in p.copies:
            ops.append({"op": "add_origin", "id": f"@{p.ref}", "file": f"{c.folder}/{c.name}",
                        "path": c.path, "anchor": c.anchor, "sha256": c.sha})
    for p in plan.existing:
        if graph.nodes[p.id].wiki_state != p.wiki_state:
            ops.append({"op": "set_wiki_state", "id": p.id, "wiki_state": p.wiki_state})
    for group in plan.alternates:
        ops.append({"op": "group_alternates", "members": [f"@{s.ref}" for s in group]})
    if ops:
        result = store.apply(root, cfg, ops, actor="agent", expected_revision=graph.revision)
        ids = sorted(set(result.nodes) - set(graph.nodes), key=lambda i: int(i[1:]))
        if len(ids) != len(new):
            raise store.StoryGraphError("story graph changed while seeding; run again")
        for p, nid in zip(new, ids):
            node = result.nodes[nid]
            folder = store.node_dir(root, cfg, node)
            for c in p.copies:
                try:
                    _write(folder / c.folder, c.name, c.data)
                except (OSError, store.StoryGraphError) as exc:
                    log.warning("seed: could not copy %s: %s", c.path, exc)
                    report.copy_errors.append(f"{nid} {c.folder}/{c.name}: {exc}")
    report.changed_originals = _changed_paths(changed_originals(root, cfg))
    return report


# --------------------------------------------------------------------------- originals

def _changed_paths(entries) -> list:
    return sorted({e["path"] for e in entries})


def _current_sha(root: Path, rel: str):
    parts = Path(rel).parts
    if not rel or Path(rel).is_absolute() or ".." in parts:
        return None
    path = root / rel
    try:
        path.resolve().relative_to(root)
    except ValueError:
        return None
    if path.is_symlink() or not path.is_file():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _latest_origins(graph):
    """Latest origin per (node, path, anchor, original file name); pulls supersede."""
    latest = {}
    for node in sorted(graph.nodes.values(), key=lambda n: n.id):
        for o in node.origins:
            latest[(node.id, o.path, o.anchor, _UPDATED_RE.sub("", o.file))] = o
    return latest


def changed_originals(root, cfg) -> list:
    """[{"node", "file", "path"}] for origins whose original no longer hashes the same."""
    root_r = Path(root).resolve()
    out = []
    for (nid, _, _, _), o in _latest_origins(store.load(root, cfg)).items():
        if _current_sha(root_r, o.path) != o.sha256:
            out.append({"node": nid, "file": o.file, "path": o.path})
    return out


def pull_original(root, cfg, node_id: str, file: str) -> Path:
    """Copy the original's current text in beside the old copy as ``<stem>.updated-<date><ext>``."""
    graph = store.load(root, cfg)
    node = graph.nodes.get(node_id)
    if node is None:
        raise store.StoryGraphError(f"node {node_id!r} does not exist")
    origin = None
    for o in node.origins:
        if _UPDATED_RE.sub("", o.file) == _UPDATED_RE.sub("", file) or o.file == file:
            origin = o
    if origin is None:
        raise store.StoryGraphError(f"node {node_id} has no copied file {file!r}")
    folder, _, name = _UPDATED_RE.sub("", origin.file).partition("/")
    found = None
    for p in _dfs(_plan_units(root, cfg)[0]):
        for c in p.copies:
            if (c.path, c.anchor, c.folder, c.name) == (origin.path, origin.anchor, folder, name):
                found = c
    if found is None:
        raise store.StoryGraphError(
            f"{origin.path} no longer holds the section copied as {origin.file!r}")
    stem, ext = os.path.splitext(name)
    date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    target = store.node_dir(root, cfg, node) / folder
    written = _write(target, f"{stem}.updated-{date}{ext}", found.data)
    store.apply(root, cfg, [{"op": "add_origin", "id": node_id, "file": f"{folder}/{written}",
                             "path": found.path, "anchor": found.anchor, "sha256": found.sha}],
                actor="agent")
    return target / written
