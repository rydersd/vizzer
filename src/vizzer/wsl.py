"""Translate Windows paths and find Windows homes when the engine runs under WSL.

The engine needs Unix file locks, so on Windows it runs under WSL while Claude,
Codex and Git run on Windows. Their records then name the same files by drive
path (``G:\\work\\demo``) that this process sees as ``/mnt/g/work/demo``. Outside
WSL every function here returns its input or nothing.
"""
from __future__ import annotations

import os
import platform
import re
import sys
from pathlib import Path

TRANSCRIPT_FOLDERS = (".claude/projects", ".codex/sessions")


def active() -> bool:
    return sys.platform == "linux" and "microsoft" in platform.release().lower()


def parse_mounts(text: str) -> dict[str, Path]:
    """Map drive letters to mount points from the text of ``/proc/self/mounts``."""
    def plain(field: str) -> str:
        return re.sub(r"\\([0-7]{3})", lambda match: chr(int(match[1], 8)), field)

    drives = {}
    for line in text.splitlines():
        fields = line.split()
        if len(fields) < 3 or fields[2] not in {"9p", "drvfs"}:
            continue
        source = re.fullmatch(r"([A-Za-z]):[\\/]?", plain(fields[0]))
        if source:
            drives.setdefault(source[1].lower(), Path(plain(fields[1])))
    return drives


def drive_mounts() -> dict[str, Path]:
    try:
        return parse_mounts(Path("/proc/self/mounts").read_text(encoding="utf-8"))
    except (OSError, UnicodeError):
        return {}


def local_path(value) -> str:
    """The path this process uses for a recorded path; others come back unchanged."""
    text = str(value)
    match = re.match(r"(?:\\\\\?\\)?([A-Za-z]):(?:[\\/]+|$)", text)
    if not match or not active():
        return text
    mount = drive_mounts().get(match[1].lower())
    if mount is None:
        return text
    return str(mount.joinpath(*re.split(r"[\\/]+", text[match.end():])))


def windows_homes() -> list[Path]:
    """Windows profiles on drive C that hold Claude or Codex transcripts."""
    if not active():
        return []
    system = drive_mounts().get("c")
    if system is None:
        return []
    try:
        profiles = sorted((system / "Users").iterdir())
    except OSError:
        return []
    return [
        profile for profile in profiles
        if any(os.access(profile / folder, os.R_OK | os.X_OK)
               for folder in TRANSCRIPT_FOLDERS)
    ]


def same_path(first: Path, second: Path) -> bool:
    """Equality that also accepts Windows' case-insensitive spelling of one folder."""
    if first == second:
        return True
    if not active():
        return False
    try:
        return os.path.samefile(first, second)
    except OSError:
        pass
    if first.exists() or second.exists():
        return False
    return str(first).casefold() == str(second).casefold() and any(
        mount in first.parents for mount in drive_mounts().values()
    )


def worktree_common_dir(checkout: Path) -> Path | None:
    """Common Git directory of a linked worktree that Git for Windows created.

    Its ``.git`` file points at ``G:/...``, which Git under WSL cannot follow.
    The pointer counts only if that repository's own worktree record points
    back at this same ``.git`` file.
    """
    if not active():
        return None
    try:
        for folder in (checkout, *checkout.parents):
            marker = folder / ".git"
            if marker.is_file():
                break
            if marker.exists():
                return None
        else:
            return None
        prefix, _, pointer = marker.read_text(encoding="utf-8").strip().partition(": ")
        target = local_path(pointer)
        if prefix != "gitdir" or target == pointer:
            return None
        record = Path(target).resolve(strict=True)
        registered = local_path((record / "gitdir").read_text(encoding="utf-8").strip())
        if not os.path.samefile(registered, marker):
            return None
        common = local_path((record / "commondir").read_text(encoding="utf-8").strip())
        return (record / common).resolve(strict=True)
    except (OSError, UnicodeError):
        return None
