"""The user's local registry of projects served by the Vizzer hub."""
from __future__ import annotations

from dataclasses import dataclass, replace
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from . import local_themes
from .config import parse_toml_subset
from .file_lock import exclusive_file_lock


class HubError(ValueError):
    """An owner-facing hub registry error."""


@dataclass(frozen=True)
class Project:
    id: str
    name: str
    root: Path
    watch: bool = True
    engine: str = "own"  # or "shared": the hub's Vizzer
    family: str = ""  # projects shown together
    hidden: bool = False  # kept, but folded away on the hub
    place: int | None = None


def registry_path() -> Path:
    return local_themes.home() / "hub.json"


def _project_id(root: Path) -> str:
    return hashlib.sha256(str(root).encode("utf-8")).hexdigest()[:12]


def _document(path: Path) -> dict:
    if not path.exists():
        return {"schema": 1, "projects": []}
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(document, dict) or document.get("schema") != 1:
            raise ValueError("unsupported schema")
        return document
    except (OSError, UnicodeError, ValueError) as exc:
        raise HubError(f"could not read hub registry: {exc}") from exc


def _read_projects(path: Path, document=None) -> list[Project]:
    if document is None:
        document = _document(path)
    try:
        entries = document.get("projects")
        if not isinstance(entries, list):
            raise ValueError("projects must be a list")
        projects = []
        for entry in entries:
            if not isinstance(entry, dict):
                raise ValueError("project entry must be an object")
            project_id = entry["id"]
            name = entry["name"]
            root = entry["root"]
            watch = entry.get("watch", True)
            engine = entry.get("engine", "own")
            family = entry.get("family", "")
            hidden = entry.get("hidden", False)
            place = entry.get("place")
            if (not isinstance(project_id, str) or not project_id
                    or not isinstance(name, str) or not name
                    or not isinstance(root, str) or not root
                    or not isinstance(watch, bool) or engine not in ("own", "shared")
                    or not isinstance(family, str) or not isinstance(hidden, bool)
                    or (place is not None and (type(place) is not int or place < 0))):
                raise ValueError("invalid project entry")
            projects.append(Project(project_id, name, Path(root), watch, engine, family, hidden, place))
        return projects
    except (OSError, UnicodeError, ValueError, TypeError, KeyError) as exc:
        raise HubError(f"could not read hub registry: {exc}") from exc


def load() -> list[Project]:
    return _read_projects(registry_path())


def atomic_write(path: Path, data: bytes, *, mode: int | None = None) -> None:
    """Atomically replace one local file, preserving its mode by default."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if mode is None:
        try:
            mode = path.stat().st_mode & 0o777
        except FileNotFoundError:
            mode = 0o600
    descriptor, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def _write_projects(path: Path, projects: list[Project], document: dict) -> None:
    old = {entry["id"]: entry for entry in document["projects"]}
    document["projects"] = [
        {**old.get(project.id, {}), "id": project.id, "name": project.name, "root": str(project.root),
         "watch": project.watch, "engine": project.engine,
         "family": project.family, "hidden": project.hidden, "place": project.place}
        for project in projects
    ]
    data = (json.dumps(document, indent=2) + "\n").encode("utf-8")
    atomic_write(path, data, mode=0o600)


def _update(mutator, *, with_document=False):
    path = registry_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with exclusive_file_lock(path.with_name(".hub.lock")):
        document = _document(path)
        projects = _read_projects(path, document)
        result, updated = mutator(projects, document) if with_document else mutator(projects)
        if updated:
            _write_projects(path, projects, document)
        return result


def computer_settings(document=None) -> dict:
    """Additive schema-1 fields; older registries need no migration."""
    if document is None:
        document = _document(registry_path())
    share = document.get("share")
    gather = document.get("gather", [])
    preferences = document.get("remoteProjects", {})
    if (share is not None and (not isinstance(share, str) or not share)
            or not isinstance(gather, list) or not all(isinstance(n, str) and n for n in gather)
            or not isinstance(preferences, dict)
            or any(not isinstance(key, str) or not key.startswith("remote:")
                   or not isinstance(value, dict)
                   or type(value.get("hidden", False)) is not bool
                   or (value.get("place") is not None and
                       (type(value["place"]) is not int or value["place"] < 0))
                   for key, value in preferences.items())):
        raise HubError("invalid hub computer settings")
    return {"share": share, "gather": list(dict.fromkeys(gather)), "remoteProjects": preferences}


def configure_computer(action: str, name: str | None, off: bool) -> None:
    def mutate(projects, document):
        settings = computer_settings(document)
        if action == "share":
            document["share"] = None if off else name
        else:
            names = settings["gather"]
            if off:
                matches = [n for n in names if n == name or n.split(".")[0] == name]
                if len(matches) != 1:
                    raise HubError("unknown or ambiguous gathered computer; configured: " + ", ".join(names))
                names.remove(matches[0])
            elif name not in names:
                names.append(name)
            document["gather"] = names
        return None, True
    _update(mutate, with_document=True)


def set_remote_hidden(project_id: str, hidden: bool) -> None:
    def mutate(projects, document):
        preferences = computer_settings(document)["remoteProjects"]
        preferences.setdefault(project_id, {})["hidden"] = hidden
        document["remoteProjects"] = preferences
        return None, True
    _update(mutate, with_document=True)


def _configured_name(root: Path) -> str:
    try:
        config = parse_toml_subset((root / "vizzer" / "vizzer.toml").read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError) as exc:
        raise HubError(f"could not read project configuration: {exc}") from exc
    project = config.get("project", {})
    name = project.get("name") if isinstance(project, dict) else None
    return name.strip() if isinstance(name, str) and name.strip() else root.name


def is_linked_worktree(root: Path) -> bool:
    try:
        git_dir = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--git-dir"],
            check=True, capture_output=True, text=True, timeout=5,
        ).stdout.strip()
        common_dir = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--git-common-dir"],
            check=True, capture_output=True, text=True, timeout=5,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return False
    return (root / git_dir).resolve() != (root / common_dir).resolve()


def add(folder, *, name=None, allow_worktree=False) -> Project:
    root = Path(folder).expanduser().resolve()
    if not root.is_dir():
        raise HubError(f"not a folder: {root}")
    if not (root / "vizzer" / "vizzer.toml").is_file():
        raise HubError(f"not a Vizzer project: {root} (missing vizzer/vizzer.toml)")
    if not allow_worktree and is_linked_worktree(root):
        raise HubError(f"refusing linked Git worktree: {root}; pass --worktree")
    project_name = name.strip() if isinstance(name, str) and name.strip() else _configured_name(root)
    if not project_name:
        raise HubError("project name cannot be empty")
    # Without a copy of its own a project runs the hub's Vizzer.
    engine = "own" if (root / "vizzer" / "engine").is_dir() else "shared"
    project = Project(_project_id(root), project_name, root, engine=engine)

    def mutate(projects):
        if any(existing.root == root for existing in projects):
            raise HubError(f"project is already registered: {root}")
        if any(existing.name == project.name for existing in projects):
            raise HubError(f"project name is taken; use --name: {project.name}")
        projects.append(project)
        return project, True

    return _update(mutate)


def _find(projects: list[Project], name_or_id: str) -> Project:
    # An id names one project for good, so another project's name never stands in for it.
    for field in ("id", "name"):
        for project in projects:
            if getattr(project, field) == name_or_id:
                return project
    raise HubError(f"unknown project: {name_or_id}")


def remove(name_or_id) -> Project:
    def mutate(projects):
        project = _find(projects, name_or_id)
        projects.remove(project)
        return project, True

    return _update(mutate)


def _set(name_or_id, **fields) -> Project:
    def mutate(projects):
        project = _find(projects, name_or_id)
        updated = replace(project, **fields)
        projects[projects.index(project)] = updated
        return updated, updated != project

    return _update(mutate)


def set_watch(name_or_id, on: bool) -> Project:
    if not isinstance(on, bool):
        raise HubError("watch must be on or off")
    return _set(name_or_id, watch=on)


def set_family(name_or_id, family: str) -> Project:
    """Show a project under a family heading; an empty family takes it out."""
    return _set(name_or_id, family=family.strip())


def set_hidden(name_or_id, hidden: bool) -> Project:
    return _set(name_or_id, hidden=hidden)


def set_engine(name_or_id, engine: str, *, drop_local_changes: bool = False) -> Project:
    """Choose which Vizzer the hub runs for a project. Changes no project file."""
    from .hub_engine import losses

    if engine not in ("own", "shared"):
        raise HubError("engine must be own or shared")
    checked = _find(load(), name_or_id)
    root = checked.root
    copy = root / "vizzer" / "engine"
    if engine == "own" and not copy.is_dir():
        raise HubError(f"{root} has no Vizzer copy of its own")
    if engine == "shared" and copy.is_dir() and not drop_local_changes:
        if not (copy / "vizzer").is_dir():
            raise HubError(f"{root} runs Vizzer from its own source")
        lost = losses(root)
        if lost.only_here or lost.edited:
            lines = ["switching would lose what only this project's copy has:"]
            lines += [f"  not in the shared Vizzer: {name}" for name in lost.only_here]
            lines += [f"  {'edited here' if lost.history_known else 'differs, maybe edited here'}: {name}"
                      for name in lost.edited]
            lines.append("nothing changed; pass --drop-local-changes to switch anyway")
            raise HubError("\n".join(lines))

    def mutate(projects):
        project = _find(projects, checked.id)
        if project.root != root:
            raise HubError(f"{name_or_id} changed meanwhile; try again")
        updated = replace(project, engine=engine)
        projects[projects.index(project)] = updated
        return updated, updated != project

    return _update(mutate)


def move_project(project_id: str, after: str | None, shown: list[str],
                 remote_ids=()) -> list[str]:
    """Put one project right after another, or first, and return the whole order.

    ``shown`` is the order without the owner's own places. A move that names its neighbour
    keeps every other move, also one from a second page or around a hidden project.
    """
    def mutate(projects, document):
        preferences = computer_settings(document)["remoteProjects"]
        places = {project.id: project.place for project in projects}
        places.update({key: preferences.get(key, {}).get("place") for key in remote_ids})
        known = set(places)
        if (not isinstance(project_id, str) or project_id not in known or after == project_id
                or after is not None and (not isinstance(after, str) or after not in known)):
            raise ValueError("unknown project id")
        placed = sorted((key for key in places if places[key] is not None), key=places.get)
        order = list(dict.fromkeys(
            placed + [item for item in shown if item in known] + list(places)))
        order.remove(project_id)
        order.insert(0 if after is None else order.index(after) + 1, project_id)
        # Only the moved project and those before the last placed one get a place.
        last = max(order.index(item) for item in [*placed, project_id])
        ranks = {item: index for index, item in enumerate(order[:last + 1])}
        for index, project in enumerate(projects):
            projects[index] = replace(project, place=ranks.get(project.id))
        for key in remote_ids:
            preferences.setdefault(key, {})["place"] = ranks.get(key)
        if remote_ids:
            document["remoteProjects"] = preferences
        return order, True

    return _update(mutate, with_document=True)
