"""Deterministic, source-backed material for product help pages."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import tempfile

from .activity import load_active_work
from .adapters import spec_tree
from .config import Config
from .copy_inventory import read_interface_copy
from .feedback import confirmed_theme_labels
from .model import Graph, Item


_METADATA_KEY = b"vizzer-help-sources: "


def _configured_path(root: Path, cfg: Config, name: str) -> Path:
    """Return a configured help directory only when it resolves inside root."""
    try:
        project = root.resolve()
        configured = (project / cfg.get(f"help_briefs.{name}")).resolve()
    except (OSError, RuntimeError, TypeError, ValueError) as exc:
        raise ValueError(f"help_briefs.{name} cannot be resolved inside the project") from exc
    if not configured.is_relative_to(project):
        raise ValueError(f"help_briefs.{name} resolves outside the project")
    return configured


def _scan(root: Path, cfg: Config) -> list[Item]:
    """Read current configured Story sources; generated graphs are never authority."""
    return spec_tree.scan(cfg, root).items


def _shipped_by_capability(items: list[Item], cfg: Config) -> dict[str, list[Item]]:
    result: dict[str, list[Item]] = {}
    done = cfg.done_statuses()
    for item in items:
        if item.status not in done or not item.id.startswith("story:"):
            continue
        for capability in item.facets.get("capability", []):
            result.setdefault(capability, []).append(item)
    return {
        capability: sorted(stories, key=lambda story: story.id)
        for capability, stories in sorted(result.items())
    }


def _source_path(root: Path, story: Item) -> Path:
    value = story.source.get("path") if isinstance(story.source, dict) else None
    if not isinstance(value, str):
        raise ValueError(f"{story.id} has no readable Story source")
    path = root / value
    if not path.is_file() or path.is_symlink():
        raise ValueError(f"{story.id} has no readable Story source")
    return path


def _acceptance(path: Path) -> list[str]:
    """Extract only bullets in a Story's Acceptance section, in source order."""
    text = path.read_text(encoding="utf-8")
    marker = "## Acceptance"
    if marker not in text:
        return []
    section = text.split(marker, 1)[1]
    section = section.split("\n## ", 1)[0]
    return [line[2:].strip() for line in section.splitlines()
            if line.startswith("- ") and line[2:].strip()]


def _copy_record(entry: dict) -> dict:
    record = {field: entry[field] for field in (
        "key", "text", "kind", "category", "owner", "rule",
    )}
    if "variants" in entry:
        record["variants"] = entry["variants"]
    return record


def _copy_sha256(entry: dict) -> str:
    canonical = json.dumps(
        _copy_record(entry), sort_keys=True, separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _owned_copy(root: Path, story_ids: set[str]) -> list[dict]:
    inventory = read_interface_copy(root)
    if not inventory["available"]:
        return []
    return [entry for entry in inventory["entries"] if entry["owner"] in story_ids]


def _open_questions(root: Path, cfg: Config, items: list[Item], story_ids: set[str]) -> list[str]:
    graph = Graph(items=items)
    load_active_work(graph, cfg, root)
    return sorted(
        question.prompt for question in graph.owner_questions
        if question.story_id in story_ids
    )


def _capability_slug(capability: str) -> str:
    slug = capability.split(":", 1)[-1]
    if not slug or Path(slug).name != slug or slug in {".", ".."}:
        raise ValueError(f"unsupported capability id {capability!r}")
    return slug


def _capability_title(capability: str) -> str:
    return _capability_slug(capability).replace("-", " ").title()


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        try:
            temporary.unlink()
        except FileNotFoundError:
            pass
        raise


def _brief(capability: str, stories: list[Item], copy: list[dict], questions: list[str],
           themes: list[str], root: Path) -> str:
    lines = [f"# Help source brief: {_capability_title(capability)}", "", "## Shipped Stories", ""]
    for story in stories:
        lines.extend([f"### {story.title} ({story.id})", ""])
        acceptance = _acceptance(_source_path(root, story))
        lines.extend([f"- {bullet}" for bullet in acceptance] or ["- No acceptance bullets authored."])
        lines.append("")
    lines.extend(["## Owned Interface Copy", ""])
    for entry in copy:
        lines.extend([f"- `{entry['key']}`: {entry['text']}", f"  - Rule: {entry['rule']}"])
    if not copy:
        lines.append("- None.")
    lines.extend(["", "## Open Owner Questions", ""])
    lines.extend([f"- {question}" for question in questions] or ["- None."])
    lines.extend(["", "## Confirmed Feedback Themes", ""])
    lines.extend([f"- {theme}" for theme in themes] or ["- None.", ""])
    return "\n".join(lines) + "\n"


def _sources(root: Path, cfg: Config, capability: str, stories: list[Item]) -> dict:
    story_ids = {story.id for story in stories}
    copy = _owned_copy(root, story_ids)
    return {
        "capability": capability,
        "copy": {entry["key"]: _copy_sha256(entry) for entry in copy},
        "schema": 1,
        "stories": {
            story.id: hashlib.sha256(_source_path(root, story).read_bytes()).hexdigest()
            for story in stories
        },
    }


def write_briefs(root: Path) -> list[Path]:
    """Write one deterministic source brief for every configured shipped capability."""
    root = Path(root).resolve()
    cfg = Config.load(root)
    items = _scan(root, cfg)
    output = _configured_path(root, cfg, "output_dir")
    paths = []
    for capability, stories in _shipped_by_capability(items, cfg).items():
        story_ids = {story.id for story in stories}
        copy = _owned_copy(root, story_ids)
        content = _brief(
            capability, stories, copy, _open_questions(root, cfg, items, story_ids),
            confirmed_theme_labels(cfg, root, capability), root,
        )
        path = output / f"{_capability_slug(capability)}.md"
        _atomic_write(path, content.encode("utf-8"))
        paths.append(path)
    return paths


def _metadata_line(sources: dict) -> bytes:
    return _METADATA_KEY + json.dumps(
        sources, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")


def _with_sources(page: bytes, sources: dict) -> bytes:
    line = _metadata_line(sources)
    front_matter = _front_matter(page)
    if front_matter is None:
        newline = b"\r\n" if b"\r\n" in page else b"\n"
        return b"---" + newline + line + newline + b"---" + newline + page
    header, body, newline = front_matter
    header = header.splitlines()
    header = [value for value in header if not value.startswith(_METADATA_KEY)]
    return b"---" + newline + newline.join([line, *header]) + newline + b"---" + newline + body


def _front_matter(page: bytes) -> tuple[bytes, bytes, bytes] | None:
    """Return front-matter header, body, and original newline style when valid."""
    for newline in (b"\r\n", b"\n"):
        opening = b"---" + newline
        if not page.startswith(opening):
            continue
        close_marker = newline + b"---" + newline
        close = page.find(close_marker, len(opening) - len(newline))
        if close != -1:
            return page[len(opening):close], page[close + len(close_marker):], newline
    return None


def record_page_sources(root: Path, page: Path, capability: str) -> Path:
    """Atomically replace a page's single provenance entry without changing its body."""
    root = Path(root).resolve()
    cfg = Config.load(root)
    grouped = _shipped_by_capability(_scan(root, cfg), cfg)
    if capability not in grouped:
        raise ValueError(f"no shipped Stories for {capability!r}")
    page = Path(page)
    _atomic_write(page, _with_sources(page.read_bytes(), _sources(root, cfg, capability, grouped[capability])))
    return page


def _recorded_sources(page: Path) -> dict | None:
    data = page.read_bytes()
    front_matter = _front_matter(data)
    if front_matter is None:
        return None
    header, _body, _newline = front_matter
    for line in header.splitlines():
        if line.startswith(_METADATA_KEY):
            try:
                value = json.loads(line[len(_METADATA_KEY):].decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return {}
            return value if isinstance(value, dict) else {}
    return None


def _is_current(recorded: dict, current: dict) -> bool:
    if recorded.get("schema") != 1 or recorded.get("capability") != current["capability"]:
        return False
    for key in ("stories", "copy"):
        recorded_values = recorded.get(key)
        if not isinstance(recorded_values, dict) or recorded_values != current[key]:
            return False
    return True


def stale_pages(root: Path) -> list[Path]:
    """Return configured wiki pages whose recorded help sources are no longer current."""
    root = Path(root).resolve()
    cfg = Config.load(root)
    wiki = _configured_path(root, cfg, "wiki_dir")
    grouped = _shipped_by_capability(_scan(root, cfg), cfg)
    stale = []
    if not wiki.is_dir():
        return stale
    for page in sorted(wiki.rglob("*.md"), key=lambda value: value.relative_to(root).as_posix()):
        if page.is_symlink():
            continue
        recorded = _recorded_sources(page)
        if recorded is None:
            continue
        capability = recorded.get("capability") if isinstance(recorded, dict) else None
        current = _sources(root, cfg, capability, grouped[capability]) \
            if isinstance(capability, str) and capability in grouped else None
        if current is None or not _is_current(recorded, current):
            stale.append(page)
    return stale
