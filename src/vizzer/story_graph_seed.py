"""Story graph seed: copy an existing story project's content into the story structure.

``seed`` reads the project's Markdown/text files (never modifies them), plans a
tree of nodes, creates every node through ``story_graph_store.apply`` as the
``agent`` actor, then copies text into each node's folders and records an Origin
for every copy. Only ``.md`` and ``.txt`` are copied; images are never seeded.
The store folder and the project's ``vizzer/`` folder are excluded from every
glob. AppleDouble (``._*``) files and ``.DS_Store`` are ignored; a file that is
unreadable or not UTF-8 is skipped and listed in ``SeedReport.skipped``.

Configuration (``[story_graph.seed]``): ``movements`` is ``"path#Heading"``;
``scenes`` and ``shots`` are lists of globs; ``beats`` is a list of
``"path#Heading"``. A ``path#Heading`` path is normalised (``./``, ``//``, letter case
per the real file system); one that leaves the project or passes through a
symlinked folder is refused and listed in ``skipped``.

Heuristics (everything beyond the plan's pinned rules; kept deliberately simple):

* Heading match: an anchor names the first heading whose text equals it, ignoring
  case and Markdown emphasis. A section runs to the next heading of the same or a
  higher level. A configured anchor that is not found is listed in ``skipped``.
* Movements: each data row of the first Markdown table in the anchor's section. Title
  is the row's second cell (first when there is only one). The row line is copied to
  ``story/outline.md``. Links in the row (resolved relative to the outline, ignoring
  letter case and ``%20``-style escapes) decide which scenes belong to it.
* Scenes: one per file matched by the ``scenes`` globs, in config order then path
  order. Title is the first ``#`` heading, else the file stem (the folder name for
  ``README``/``index`` files). Parent is the first movement whose row links the file
  or its folder (README/index only); no linking row leaves the scene unplaced.
* Beats: under each beats anchor, in this order of preference: sub-headings (the
  shallowest level, excluding dialogue/script headings), else table rows, else
  top-level list items (indented lines continue an item). Title is the item's lead
  text cut at the first " - ", ": " or ". " (60 characters at most) or the heading.
  The beat's text is copied to ``story/<slug of title>.md``. A beat's parent is the
  scene seeded from the same page, else it is unplaced; the page's loose text (before
  the first beat, between beats, dialogue between beats) is then copied to the first
  beat's node so nothing is dropped. When the page is a scene its whole-file copy
  already holds all of it.
* Script: a heading containing the word dialogue or script (whole word, optional
  plural, any case) starts a section that is copied to ``script/<slug>.md`` and left
  out of the ``story/`` copy of the same source. Applies to scenes and beats.
* Shots: one per file matched by the ``shots`` globs in filename order, the file copied
  to ``images/``. A ``.md`` file with level-2 sections headed ``1 — Title`` (number) or
  ``A — Title`` (capital letter), separated by a dash, is split: one shot per section,
  titled by the heading, each fenced block in the section copied to ``images/`` as its
  own ``.txt`` named after the line above it (``prompt-N`` when there is none); a
  section with no fenced block is copied whole; the section's other prose goes to the
  shot's ``story/``. Text outside every section (the package preamble) goes to the
  package's placeholder scene. Letter sections form an alternate group only when the
  file also says "alternative(s)"/"alternate(s)" outright.
  Files whose names start with a number and an optional letter (``02``, ``02a``)
  belong to one number; a file whose name after that prefix (or whole stem) slugs to
  a beat's title is placed under that beat, and so is its whole number. Anything
  else goes under a placeholder scene and beat: one shared placeholder
  ("Numbered prompts") for numbered files, one per named package (the file stem).
  Placeholder scenes are parentless (unplaced) unless placed by links, below.
* ``wiki_state``: only from explicit markers, never prose. For a movement, the state
  word in the outline table's status/state/development column. For any other node,
  the state word on a ``Status:`` or ``State:`` line (optionally bold) within the
  first 15 lines of the node's text. ``owner-established``, ``proposed``,
  ``historical`` or ``open``; the first word in the marker wins. It is set with
  ``set_wiki_state`` only; ``state`` stays ``proposed``.
* Duplicates: text identical (after stripping) to something already copied to the
  same node is skipped and counted.
* Origins. Every created node has an origin whose ``(path, anchor)`` is its unit key,
  whatever else was copied. Anchors: movement and beat ``<heading> > <title>``; scene or
  whole-file prompt ``""``; package section its heading text; a script copy
  ``<unit anchor> > <heading>``; equal anchors within a source get `` (2)``, `` (3)``...
  so no two nodes share a ``(path, anchor)``. Origin ``file`` is the copy's path inside
  the node folder (``story/outline.md``).
* Origin ``sha256``: for a whole-file unit (scene, whole-file prompt) the hash of the
  file's bytes; for a section unit (movement row, beat, package section, script
  section) the hash of that unit's text lines joined with newlines. ``changed_originals``
  and ``pull_original`` re-extract each unit from the current source and compare per
  unit, so editing one section flags only that section.
* Re-seed (any seeded origin exists): only units whose ``(path, anchor)`` is not
  recorded are added, each as a parentless node (a new movement is simply appended).
  Nothing is moved, renamed, relinked or deleted, and ``state`` is never written.
  ``wiki_state`` follows the source's current marker. A recorded copy whose file is
  missing from its node folder is copied again only when the node's content folders
  hold no files at all (an interrupted seed) or ``heal`` is set, and its unit still hashes
  the same; otherwise it is listed in ``missing``.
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

import fnmatch
import hashlib
import logging
import os
import posixpath
import re
import tempfile
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

from . import story_graph_store as store
from .story_graph_model import STATES

log = logging.getLogger(__name__)

TEXT_SUFFIXES = (".md", ".txt")
NUMBERED_PLACEHOLDER = "Numbered prompts"
MARKER_LINES = 15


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
    skipped: list = field(default_factory=list)
    missing: list = field(default_factory=list)
    restored: list = field(default_factory=list)
    suggested: int = 0
    suggestion_notes: list = field(default_factory=list)
    suggestions_written: bool = False


# --------------------------------------------------------------------------- markdown

_FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})")
_HEAD_RE = re.compile(r"^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$")
_SCRIPT_RE = re.compile(r"\b(?:dialogue|script)s?\b", re.I)
_STATE_RE = re.compile(
    r"^[\s*_`\"'(\[]*(owner[- ]established|proposed|historical|open)(?![\w-])", re.I)
_STATUS_RE = re.compile(
    r"^\s*(?:\*\*|__)?(?:status|state)\s*(?::\s*(?:\*\*|__)|(?:\*\*|__)\s*:|:)\s*(.*)$", re.I)
_SEP_RE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")
_ITEM_RE = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(.*\S)\s*$")
_SECTION_RE = re.compile(r"^(?:(\d+)|([A-Z]))\s*[—–-]+\s*(.+)$")
_NUMBERED_FILE_RE = re.compile(r"^(\d+)([a-z]?)(?=$|[-_ .])[-_ .]*(.*)$", re.I)
_UPDATED_RE = re.compile(r"\.updated-\d{4}-\d{2}-\d{2}(?:-\d+)?(?=\.[^./]*$|$)")
_STRONG_STAR = re.compile(r"\*\*(?=[^\s*])([^*\n]{1,200}?)(?<=[^\s*])\*\*")
_STRONG_UNDER = re.compile(r"(?<![\w_])__(?=[^\s_])([^_\n]{1,200}?)(?<=[^\s_])__(?![\w_])")
_EM_STAR = re.compile(r"(?<![\w*])\*(?=[^\s*])([^*\n]{1,200}?)(?<=[^\s*])\*(?![\w*])")
_EM_UNDER = re.compile(r"(?<![\w_])_(?=[^\s_])([^_\n]{1,200}?)(?<=[^\s_])_(?![\w_])")
_CODE = re.compile(r"`([^`\n]{1,200})`")


def _iter_links(text: str):
    """Yield ``(start, end, label, target)`` for each ``[label](target)``, in linear time."""
    pos, close = 0, -1
    while True:
        j = text.find("](", pos)
        if j < 0:
            return
        if close < j + 2:
            close = text.find(")", j + 2)
            if close < 0:
                return
        i = text.rfind("[", pos, j)
        if i < 0 or text.find("]", i + 1, j) >= 0:
            pos = j + 2
            continue
        raw = text[j + 2:close].strip()
        if raw.startswith("<") and ">" in raw:
            target = raw[1:raw.index(">")]
        else:
            target = raw.split(None, 1)[0] if raw else ""
        yield i, close + 1, text[i + 1:j], target
        pos = close + 1


def _strip_links(text: str) -> str:
    out, pos = [], 0
    for start, end, label, _ in _iter_links(text):
        out.append(text[pos:start])
        out.append(label)
        pos = end
    out.append(text[pos:])
    return "".join(out)


def _plain(text: str) -> str:
    text = _strip_links(text)
    for rx in (_STRONG_STAR, _STRONG_UNDER, _EM_STAR, _EM_UNDER, _CODE):
        text = rx.sub(r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def _norm(text: str) -> str:
    return _plain(text).casefold()


def _cf(text: str) -> str:
    """Comparison form of a path or name: NFC, case-folded."""
    return unicodedata.normalize("NFC", text).casefold()


def _h(lines) -> str:
    text = lines if isinstance(lines, str) else "\n".join(lines)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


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
    gone = set()
    for a, b in drop:
        gone.update(range(a, b))
    return [l for j, l in enumerate(lines) if j not in gone], blocks


def _cells(line):
    s = line.strip()
    s = s[1:] if s.startswith("|") else s
    s = s[:-1] if s.endswith("|") else s
    return [c.strip() for c in s.split("|")]


def _table(lines):
    """(header cells, [(index, line, cells)]) of the first table that has a separator row."""
    for j in range(1, len(lines)):
        if _SEP_RE.match(lines[j]) and lines[j - 1].lstrip().startswith("|"):
            rows = []
            for k in range(j + 1, len(lines)):
                if not lines[k].lstrip().startswith("|"):
                    break
                rows.append((k, lines[k], _cells(lines[k])))
            return _cells(lines[j - 1]), rows
    return [], []


def _list_items(lines):
    """[(first-line text, item lines, start, end)] of the top-level list items."""
    starts = [len(m.group(1).expandtabs(4)) for l in lines if (m := _ITEM_RE.match(l))]
    if not starts:
        return []
    top = min(starts)
    items, cur = [], None
    for i, l in enumerate(lines):
        m = _ITEM_RE.match(l)
        indent = len(l) - len(l.lstrip()) if l.strip() else None
        if m and len(m.group(1).expandtabs(4)) == top:
            if cur:
                items.append(cur)
            cur = [m.group(3), [l], i]
        elif cur is not None:
            if indent is None or indent > top:
                cur[1].append(l)
            else:
                items.append(cur)
                cur = None
    if cur:
        items.append(cur)
    out = []
    for text, ls, start in items:
        while ls and not ls[-1].strip():
            ls.pop()
        out.append((text, ls, start, start + len(ls)))
    return out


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
    """[(title, lines, start, end)] with indexes into ``body``."""
    heads = _headings(body)
    sub = [(i, lv, t) for i, lv, t in heads if lv > base_level and not _SCRIPT_RE.search(t)]
    if sub:
        level = min(lv for _, lv, _ in sub)
        keep = {i for i, lv, _ in sub if lv == level}
        out = []
        for k, (i, lv, t) in enumerate(heads):
            if i in keep:
                end = _section_end(heads, k, len(body))
                out.append((t, body[i:end], i, end))
        return out
    header, rows = _table(body)
    if rows:
        units = []
        for idx, line, cells in rows:
            first = cells[0] if cells else ""
            lead = cells[1] if len(cells) > 1 and re.fullmatch(r"#?\d*\.?", first) else first
            units.append((_title(lead, "Beat"), [line], idx, idx + 1))
        return units
    return [(_title(text, "Beat"), ls, a, b) for text, ls, a, b in _list_items(body)]


def _fenced(lines, first_label=""):
    """([(label, body)], prose lines outside fences; label lines used for names are dropped)."""
    blocks, prose, fence, cur, label = [], [], None, None, ""
    last, last_idx = first_label, None
    for line in lines:
        m = _FENCE_RE.match(line)
        if m and fence is None:
            fence, cur, label = m.group(1)[0], [], last
            if last_idx is not None:
                prose[last_idx] = None
            last, last_idx = "", None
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
                last, last_idx = line, len(prose) - 1
    if fence:
        blocks.append((label, "\n".join(cur)))
    return blocks, [l for l in prose if l is not None]


def _state_of(text: str):
    """The state word that is the first token of ``text``, or None."""
    m = _STATE_RE.match(text)
    if not m:
        return None
    word = m.group(1).lower().replace(" ", "-")
    return word if word in STATES else None


def _marker_state(lines):
    """The state word on a ``Status:``/``State:`` line near the top of ``lines``."""
    for line in lines[:MARKER_LINES]:
        m = _STATUS_RE.match(line)
        if m:
            return _state_of(m.group(1))
    return None


def _humanize(stem: str) -> str:
    return re.sub(r"[-_]+", " ", stem).strip() or stem


def _links(text: str, page: str) -> list:
    """Case-folded project paths linked from ``text``, in order of appearance."""
    out = {}
    for _, _, _, target in _iter_links(text):
        target = unquote(target.split("#", 1)[0])
        if not target or target.startswith("/") or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            continue
        out[_cf(posixpath.normpath(posixpath.join(posixpath.dirname(page), target)))] = None
    return list(out)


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
    seen: dict = field(default_factory=dict)
    names: set = field(default_factory=set)

    def add(self, folder, name, text, path, anchor, sha, data=None):
        digest = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
        if digest in self.seen:
            self.dups += 1
            return self.seen[digest]
        stem, ext = os.path.splitext(name)
        n, cand = 1, name
        while (folder, cand) in self.names:
            n += 1
            cand = f"{stem}-{n}{ext}"
        self.names.add((folder, cand))
        self.seen[digest] = cand
        if data is None:
            data = (text if text.endswith("\n") else text + "\n").encode("utf-8")
        self.copies.append(_Copy(folder, cand, data, path, anchor, sha))
        return cand

    def ensure_key(self, name, text, sha):
        """Make sure an origin with this unit's own ``(path, anchor)`` exists."""
        path, anchor = self.key
        if any((c.path, c.anchor) == (path, anchor) for c in self.copies):
            return
        if self.copies:
            self.copies[0].path, self.copies[0].anchor = path, anchor
        else:
            self.add("story", name, text, path, anchor, sha)


def _link(parent: _P, child: _P) -> None:
    child.parent = parent
    parent.children.append(child)


class _Source:
    """Reads project files once; resolves paths and globs inside the project."""

    def __init__(self, root, cfg):
        self.root = Path(root).resolve()
        rel = store.store_dir(root, cfg).relative_to(self.root)
        self.skip = [tuple(_cf(p) for p in rel.parts), ("vizzer",)]
        self.cache = {}
        self.used = set()
        self.skipped = []

    def note(self, rel: str, reason: str) -> None:
        line = f"{rel}: {reason}"
        if line not in self.skipped:
            self.skipped.append(line)

    def excluded(self, rel: str) -> bool:
        parts = tuple(_cf(p) for p in rel.split("/"))
        return any(parts[:len(s)] == s for s in self.skip)

    @staticmethod
    def junk(rel: str) -> bool:
        name = posixpath.basename(rel)
        return name.startswith("._") or name == ".DS_Store"

    def resolve(self, spec_path: str):
        """Real project-relative path for a configured path, or None (listed in skipped)."""
        raw = spec_path.strip().replace("\\", "/")
        norm = posixpath.normpath(raw) if raw else ""
        if not raw or raw.startswith("/") or norm == ".." or norm.startswith("../"):
            self.note(spec_path, "is not a path inside the project")
            return None
        cur, parts = self.root, []
        for comp in norm.split("/"):
            if comp == ".":
                continue
            try:
                names = os.listdir(cur)
            except OSError:
                names = []
            match = comp if comp in names else next(
                (n for n in sorted(names) if _cf(n) == _cf(comp)), None)
            if match is None:
                self.note(spec_path, "not found")
                return None
            cur = cur / match
            if cur.is_symlink():
                self.note(spec_path, "passes through a symlink")
                return None
            parts.append(match)
        return "/".join(parts)

    def _walk(self, base: Path, parts: list):
        """Paths under ``base`` matching ``parts``; names compare NFC and case-insensitively."""
        if not parts:
            yield base
            return
        head, rest = parts[0], parts[1:]
        try:
            names = sorted(os.listdir(base))
        except OSError:
            return
        if head == "**":
            yield from self._walk(base, rest)
            for name in names:
                child = base / name
                rel = child.relative_to(self.root).as_posix()
                if child.is_dir() and not child.is_symlink() and not self.excluded(rel) and name != ".git":
                    yield from self._walk(child, parts)
            return
        want = _cf(head)
        for name in names:
            if fnmatch.fnmatchcase(_cf(name), want):
                child = base / name
                if not rest:
                    yield child
                elif child.is_dir():
                    yield from self._walk(child, rest)

    def glob(self, pattern):
        pattern = str(pattern)
        if not pattern.strip() or Path(pattern).is_absolute() or ".." in Path(pattern).parts:
            raise store.StoryGraphError(f"seed pattern {pattern!r} must be relative to the project")
        parts = [p for p in pattern.replace("\\", "/").split("/") if p not in ("", ".")]
        hits = sorted(set(self._walk(self.root, parts)))
        if not hits:
            line = f"pattern matched no files: {pattern}"
            if line not in self.skipped:
                self.skipped.append(line)
        out = []
        for p in hits:
            if p.suffix.lower() not in TEXT_SUFFIXES:
                continue
            try:
                rel = p.relative_to(self.root).as_posix()
            except ValueError:
                continue
            if self.junk(rel) or self.excluded(rel):
                continue
            rparts = Path(rel).parts
            if any(self.root.joinpath(*rparts[:k]).is_symlink() for k in range(1, len(rparts) + 1)):
                self.note(rel, "is a symlink or inside a symlinked folder")
                continue
            if not p.is_file():
                continue
            try:
                p.resolve().relative_to(self.root)
            except ValueError:
                self.note(rel, "resolves outside the project")
                continue
            out.append(rel)
        return out

    def read(self, rel: str):
        """(text, sha256 of the full bytes, bytes) or None; the reason lands in ``skipped``."""
        if rel not in self.cache:
            result, reason = None, None
            path = self.root / rel
            if self.junk(rel):
                reason = ""
            elif self.excluded(rel):
                reason = "is inside the story store or the vizzer folder"
            elif path.suffix.lower() not in TEXT_SUFFIXES:
                reason = "is not a .md or .txt file"
            elif path.is_symlink() or not path.is_file():
                reason = "is not a regular file"
            else:
                try:
                    data = path.read_bytes()
                    result = (data.decode("utf-8-sig"), hashlib.sha256(data).hexdigest(), data)
                except UnicodeDecodeError:
                    reason = "is not UTF-8 text"
                except OSError as exc:
                    reason = f"is unreadable ({exc.strerror or exc})"
            if reason:
                self.note(rel, reason)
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
    """(path, heading, body lines, heading level, offset of body in the page) or None."""
    raw, head = _split_spec(spec)
    path = src.resolve(raw)
    page = src.read(path) if path else None
    if page is None:
        return None
    lines = page[0].splitlines()
    if not head:
        return path, head, lines, 0, 0
    found = _find_section(lines, head)
    if found is None:
        src.note(path, f"heading {head!r} not found")
        return None
    start, end, level = found
    return path, head, lines[start + 1:end], level, start + 1


def _plan_movements(src: _Source, spec):
    got = _section_body(src, spec)
    if got is None:
        return []
    path, head, body, _, offset = got
    page_lines = src.read(path)[0].splitlines()
    header, rows = _table(body)
    state_col = next((i for i, h in enumerate(header)
                      if re.search(r"status|state|development", _plain(h), re.I)), None)
    out, row_of = [], {}
    for idx, line, cells in rows:
        title = _plain(cells[1] if len(cells) > 1 else cells[0]) if cells else ""
        if not title:
            continue
        p = _P("movement", title, key=(path, src.anchor(path, f"{head} > {title}")))
        row_of[offset + idx] = p
        p.links = set(_links(line, path))
        if state_col is not None and state_col < len(cells):
            p.wiki_state = _state_of(cells[state_col])
        p.add("story", "outline.md", line.strip(), path, p.key[1], _h(line))
        out.append(p)
    if out:
        first = rows[0][0] + offset
        table = {first - 2, first - 1} | {offset + idx for idx, _, _ in rows}
        notes, owner = {id(m): [] for m in out}, out[0]
        for i, line in enumerate(page_lines):
            if i in table:
                owner = row_of.get(i, owner)
            else:
                notes[id(owner)].append(line)
        for m in out:
            text = "\n".join(notes[id(m)])
            if text.strip():
                m.add("notes", "outline-notes.md", text, path, m.key[1], _h(text))
    return out


def _copy_with_script(src, p: _P, lines, name, path, anchor, sha, whole=None):
    rest, blocks = _split_script(lines)
    text = "\n".join(rest)
    if whole is not None and not blocks:
        p.add("story", name, text, path, anchor, sha, data=whole)
    elif text.strip():
        p.add("story", name, text, path, anchor, sha)
    for heading, sec in blocks:
        label = f"{anchor} > {heading}" if anchor else heading
        p.add("script", store.slug(heading) + ".md", "\n".join(sec), path,
              src.anchor(path, label), _h(sec))
    return text


def _plan_scenes(src: _Source, patterns, movements):
    out, seen = [], set()
    for pattern in patterns:
        for rel in src.glob(pattern):
            if rel in seen:
                continue
            seen.add(rel)
            page = src.read(rel)
            if page is None:
                continue
            text, sha, data = page
            lines = text.splitlines()
            base = posixpath.basename(rel)
            stem = posixpath.splitext(base)[0]
            index = stem.lower() in ("readme", "index")
            h1 = next((t for _, lv, t in _headings(lines) if lv == 1), "")
            title = h1 or _humanize(posixpath.basename(posixpath.dirname(rel)) if index and
                                    posixpath.dirname(rel) else stem)
            p = _P("scene", title, key=(rel, src.anchor(rel, "")))
            _copy_with_script(src, p, lines, base, rel, p.key[1], sha, whole=data)
            p.ensure_key(base, text, sha)
            p.wiki_state = _marker_state(lines)
            folder = _cf(posixpath.dirname(rel))
            for m in movements:
                if _cf(rel) in m.links or (index and folder in m.links):
                    _link(m, p)
                    break
            out.append(p)
    return out


def _plan_beats(src: _Source, specs, scenes):
    """(beats, placeholder scenes for beats pages that are not scenes, their titles)."""
    out, holders, titles, extra = [], [], [], {}
    for spec in specs:
        got = _section_body(src, spec)
        if got is None:
            continue
        path, head, body, level, _ = got
        scene = next((s for s in scenes if s.key[0] == path), None) or extra.get(path)
        if scene is None:
            text, sha, data = src.read(path)
            lines = text.splitlines()
            base = posixpath.basename(path)
            h1 = next((t for _, lv, t in _headings(lines) if lv == 1), "")
            scene = _P("scene", h1 or _humanize(posixpath.splitext(base)[0]),
                       key=(path, src.anchor(path, "")), placeholder=True, source=path)
            _copy_with_script(src, scene, lines, base, path, scene.key[1], sha, whole=data)
            scene.ensure_key(base, text, sha)
            scene.wiki_state = _marker_state(lines)
            extra[path] = scene
            holders.append(scene)
            titles.append(scene.title)
        for title, lines, _, _ in _beat_units(body, level):
            p = _P("beat", title, key=(path, src.anchor(path, f"{head} > {title}")))
            name = store.slug(title) + ".md"
            _copy_with_script(src, p, lines, name, path, p.key[1], _h(lines))
            p.ensure_key(name, "\n".join(lines), _h(lines))
            p.wiki_state = _marker_state(lines)
            _link(scene, p)
            out.append(p)
    return out, holders, titles


def _plan_shots(src: _Source, patterns, beats):
    files = []
    for pattern in patterns:
        files += [r for r in src.glob(pattern) if r not in files]
    groups = {}          # group key -> [(shot, rest-of-stem)]
    preambles = {}       # package path -> (path, lines)
    alternates = []
    for rel in files:
        page = src.read(rel)
        if page is None:
            continue
        text, sha, data = page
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
                    secs.append((m, t, i, _section_end(heads, k, len(lines))))
            numbered = [s for s in secs if s[0].group(1)]
            lettered = [s for s in secs if s[0].group(2)]
            stated = bool(re.search(r"alternat", text, re.I))
            chosen = numbered or (lettered if len(lettered) >= 2 else [])
            covered = set()
            for m, t, a, b in chosen:
                sec = lines[a:b]
                covered.update(range(a, b))
                p = _P("shot", t, key=(rel, src.anchor(rel, t)))
                anchor, unit = p.key[1], _h(sec)
                blocks, prose = _fenced(sec[1:], first_label=sec[0].lstrip("#").strip())
                p.wiki_state = _marker_state(prose)
                labels = []
                for n, (label, body) in enumerate(blocks, 1):
                    name = (store.slug(_plain(label)) if label.strip() else f"prompt-{n}") + ".txt"
                    made = p.add("images", name, body, rel, anchor, unit)
                    if label.strip() and label.strip() != sec[0].lstrip("#").strip():
                        labels.append(f"{made}: {label.strip()}")
                if labels:
                    p.add("notes", "prompt-labels.md", "\n".join(labels), rel, anchor, unit)
                if not blocks:
                    p.add("images", store.slug(t) + ".md", "\n".join(sec), rel, anchor, unit)
                elif any(l.strip() for l in prose):
                    p.add("story", store.slug(t) + ".md", "\n".join(prose), rel, anchor, unit)
                shots.append(p)
            if shots:
                if not numbered and stated:
                    alternates.append(shots)
                loose = [l for j, l in enumerate(lines) if j not in covered]
                if any(l.strip() for l in loose):
                    preambles[rel] = (rel, loose)
                groups.setdefault(("pkg", rel), []).extend((s, None) for s in shots)
                continue
        p = _P("shot", _humanize(stem), key=(rel, src.anchor(rel, "")))
        if rel.lower().endswith(".md"):
            p.wiki_state = _marker_state(_fenced(text.splitlines())[1])
        p.add("images", base, text, rel, p.key[1], sha, data=data)
        m = _NUMBERED_FILE_RE.match(stem)
        if m:
            groups.setdefault(("num", int(m.group(1))), []).append((p, m.group(3)))
        else:
            groups.setdefault(("file", rel), []).append((p, stem))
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
                if shared is None:
                    shared = _placeholder(NUMBERED_PLACEHOLDER, holders, placeholders)
                beat = shared
            else:
                beat = _placeholder(_humanize(posixpath.splitext(posixpath.basename(name))[0]), holders, placeholders, members[0][0].key[0])
                if kind == "pkg" and name in preambles:
                    rel, loose = preambles[name]
                    scene = beat.parent
                    scene.key = (rel, src.anchor(rel, ""))
                    base = posixpath.basename(rel)
                    _copy_with_script(src, scene, loose, base, rel, scene.key[1], _h(loose))
                    scene.ensure_key(base, "\n".join(loose), _h(loose))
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
    by_rel = {_cf(s.key[0]): s for s in scenes}
    by_dir = {}
    for s in scenes:
        stem = posixpath.splitext(posixpath.basename(s.key[0]))[0].lower()
        if stem in ("readme", "index"):
            by_dir.setdefault(_cf(posixpath.dirname(s.key[0])), s)
    linkers = {}
    queue = [s for m in movements for s in m.children if s.level == "scene"]
    seen = 0
    while seen < len(queue):
        page = queue[seen]
        seen += 1
        read = src.read(page.key[0])
        for target in (_links(read[0], page.key[0]) if read else []):
            linkers.setdefault(target, page)
            cand = by_rel.get(target) or by_dir.get(target)
            if cand is not None and cand.parent is None and cand is not page and cand.level == "scene":
                _link(page.parent, cand)
                queue.append(cand)
    for h in holders:
        if h.source is not None and h.parent is None:
            page = linkers.get(_cf(h.source))
            if page is not None:
                _link(page.parent, h)


def _dfs(roots):
    stack = list(reversed(roots))
    while stack:
        p = stack.pop()
        yield p
        stack.extend(reversed(p.children))


@dataclass
class _Plan:
    roots: list
    alternates: list
    placeholders: list
    first: bool
    existing: list     # planned nodes that already have a node, with .id set
    copymap: dict      # (path, anchor, folder, name) -> _Copy, for every planned copy
    skipped: list


def _plan_units(root, cfg):
    """(roots, alternate groups, placeholder titles, skipped) for every unit in the project."""
    src = _Source(root, cfg)
    opts = cfg.get("story_graph.seed", {}) or {}
    movements = []
    for spec in _as_list(opts.get("movements")):
        movements += _plan_movements(src, spec)
    scenes = _plan_scenes(src, _as_list(opts.get("scenes")), movements)
    beats, beat_holders, beat_titles = _plan_beats(src, _as_list(opts.get("beats")), scenes)
    shot_holders, shot_titles, alternates = _plan_shots(src, _as_list(opts.get("shots")), beats)
    holders, placeholders = beat_holders + shot_holders, beat_titles + shot_titles
    _place_by_links(src, movements, scenes, holders)
    roots = (movements + [s for s in scenes if s.parent is None]
             + [h for h in holders if h.parent is None])
    return roots, alternates, placeholders, src.skipped


def _copymap(roots) -> dict:
    return {(c.path, c.anchor, c.folder, c.name): c for p in _dfs(roots) for c in p.copies}


def _plan(root, cfg) -> tuple:
    roots, alternates, placeholders, skipped = _plan_units(root, cfg)
    copymap = _copymap(roots)
    graph = store.load(root, cfg)
    first = not any(n.origins for n in graph.nodes.values())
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
    return _Plan(roots, alternates, placeholders, first, existing, copymap, skipped), graph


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
        stack = [(p, depth)]
        while stack:
            node, d = stack.pop()
            extra = f"  <{mark[id(node)]}>" if id(node) in mark else ""
            lines.append("  " * d + _label(node) + extra)
            stack.extend((c, d + 1) for c in reversed(node.children))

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
    """Write ``data`` under a free name: temp file, fsync, hard link to the final name."""
    if folder.is_symlink() or not folder.is_dir():
        raise store.StoryGraphError(f"{folder} is not a node folder")
    stem, ext = os.path.splitext(name)
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as stream:
            os.fchmod(stream.fileno(), 0o644)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        n, cand = 1, name
        while True:
            try:
                os.link(tmp, folder / cand)
                return cand
            except FileExistsError:
                n += 1
                cand = f"{stem}-{n}{ext}"
    finally:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass


def _heal_list(root, cfg, graph, copymap, heal_all: bool):
    """([(node id, node, copy)] to restore, ["missing copy (not restored): ..."] lines).

    A node is restored automatically only when its content folders hold no files at all
    (an interrupted seed); otherwise a missing file may be the owner's rename or move, so it
    is only reported. ``heal_all`` restores every missing copy whose unit is unchanged.
    """
    out, missing = [], []
    for node in graph.nodes.values():
        try:
            folder = store.node_dir(root, cfg, node)
        except store.StoryGraphError:
            continue
        present = any(f.is_file() for sub in ("story", "script", "images", "vo+sounds", "notes")
                      if (folder / sub).is_dir() for f in (folder / sub).rglob("*"))
        for o in node.origins:
            if _UPDATED_RE.search(o.file) or os.path.lexists(folder / o.file):
                continue
            sub, _, name = o.file.partition("/")
            c = copymap.get((o.path, o.anchor, sub, name))
            if c is not None and c.sha == o.sha256 and (heal_all or not present):
                out.append((node.id, node, c))
            else:
                line = f"missing copy (not restored): {node.id} {o.file}"
                if line not in missing:
                    missing.append(line)
    return out, missing


def seed(root, cfg, *, dry_run: bool = False, heal: bool = False, story_ids=None) -> SeedReport:
    root = Path(root)
    plan, graph = _plan(root, cfg)
    new = [p for p in _dfs(plan.roots) if p.new]
    healing, missing = _heal_list(root, cfg, graph, plan.copymap, heal)
    report = SeedReport(
        created=len(new),
        copied=sum(len(p.copies) for p in new) + len(healing),
        duplicates_skipped=sum(p.dups for p in new),
        unplaced=sum(1 for p in new if p.parent is None and p.level != "movement"),
        tree=_tree(plan),
        placeholders=list(plan.placeholders),
        skipped=list(plan.skipped),
        missing=missing,
    )
    if dry_run:
        report.changed_originals = _changed_paths(_changed(root, graph, plan.copymap))
        return report
    report.copied = 0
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
    result = graph
    jobs = []            # (node id, node, copy)
    if ops:
        result = store.apply(root, cfg, ops, actor="agent", expected_revision=graph.revision)
        ids = sorted(set(result.nodes) - set(graph.nodes), key=lambda i: int(i[1:]))
        if len(ids) != len(new):
            raise store.StoryGraphError("story graph changed while seeding; run again")
        for p, nid in zip(new, ids):
            jobs += [(nid, result.nodes[nid], c) for c in p.copies]
    jobs += healing
    healed = {(nid, c.folder, c.name) for nid, _, c in healing}
    renamed = []
    for nid, node, c in jobs:
        try:
            written = _write(store.node_dir(root, cfg, node) / c.folder, c.name, c.data)
        except (OSError, store.StoryGraphError) as exc:
            log.warning("seed: could not copy %s: %s", c.path, exc)
            report.copy_errors.append(f"{nid} {c.folder}/{c.name}: {exc}")
            continue
        report.copied += 1
        if (nid, c.folder, c.name) in healed:
            report.restored.append(f"{nid} {c.folder}/{written}")
        if written != c.name:
            renamed.append({"op": "add_origin", "id": nid, "file": f"{c.folder}/{written}",
                            "path": c.path, "anchor": c.anchor, "sha256": c.sha})
    if renamed:
        try:
            result = store.apply(root, cfg, renamed, actor="agent")
        except store.StoryGraphError as exc:
            report.copy_errors.append(f"could not record renamed copies: {exc}")
    report.changed_originals = _changed_paths(_changed(root, result, plan.copymap))
    _suggest(root, cfg, report, story_ids)
    return report


def _suggest(root, cfg, report: SeedReport, story_ids) -> None:
    """Ask where unplaced numbered prompts belong (``story_graph_suggest``); never fails the seed."""
    from . import story_graph_suggest
    try:
        report.suggested, report.suggestion_notes, report.suggestions_written = story_graph_suggest.suggest(
            root, cfg, store.load(root, cfg), story_ids=story_ids)
    except (store.StoryGraphError, OSError, UnicodeError, ValueError) as exc:
        log.warning("seed: placement suggestions skipped: %s", exc)
        report.suggestion_notes = [f"suggestions skipped: {exc}"]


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


def _base(file: str) -> str:
    return _UPDATED_RE.sub("", file)


def _latest_origins(graph):
    """Latest origin per (node, path, anchor, original file name); pulls supersede."""
    latest = {}
    for node in sorted(graph.nodes.values(), key=lambda n: n.id):
        for o in node.origins:
            latest[(node.id, o.path, o.anchor, _base(o.file))] = o
    return latest


def _unit_sha(root_r: Path, copymap: dict, o):
    sub, _, name = _base(o.file).partition("/")
    c = copymap.get((o.path, o.anchor, sub, name))
    return c.sha if c is not None else _current_sha(root_r, o.path)


def _changed(root, graph, copymap) -> list:
    root_r = Path(root).resolve()
    out = []
    for (nid, _, _, _), o in _latest_origins(graph).items():
        if _unit_sha(root_r, copymap, o) != o.sha256:
            out.append({"node": nid, "file": o.file, "path": o.path})
    return out


def changed_originals(root, cfg, graph=None) -> list:
    """[{"node", "file", "path"}] for origins whose unit in the original no longer hashes the same.

    ``graph`` is an already loaded graph the caller guarantees is current (read only).
    """
    copymap = _copymap(_plan_units(root, cfg)[0])
    return _changed(root, store.load(root, cfg) if graph is None else graph, copymap)


def pull_original(root, cfg, node_id: str, file: str):
    """Copy the unit's current text in beside the old copy as ``<stem>.updated-<date><ext>``.

    Returns the new path, or None when the unit has not changed (nothing is copied).
    """
    graph = store.load(root, cfg)
    node = graph.nodes.get(node_id)
    if node is None:
        raise store.StoryGraphError(f"node {node_id!r} does not exist")
    origin = None
    for o in node.origins:
        if _base(o.file) == _base(file) or o.file == file:
            origin = o
    if origin is None:
        raise store.StoryGraphError(f"node {node_id} has no copied file {file!r}")
    folder, _, name = _base(origin.file).partition("/")
    found = _copymap(_plan_units(root, cfg)[0]).get((origin.path, origin.anchor, folder, name))
    if found is None:
        raise store.StoryGraphError(
            f"{origin.path} no longer holds the section copied as {origin.file!r}")
    if found.sha == origin.sha256:
        return None
    stem, ext = os.path.splitext(name)
    date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    target = store.node_dir(root, cfg, node) / folder
    written = _write(target, f"{stem}.updated-{date}{ext}", found.data)
    store.apply(root, cfg, [{"op": "add_origin", "id": node_id, "file": f"{folder}/{written}",
                             "path": found.path, "anchor": found.anchor, "sha256": found.sha}],
                actor="agent")
    return target / written
