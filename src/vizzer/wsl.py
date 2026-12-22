"""Translate Windows paths and find Windows homes when the engine runs under WSL.

The engine needs Unix file locks, so on Windows it runs under WSL while Claude,
Codex and Git run on Windows. Their records then name the same files by drive
path (``G:\\work\\demo``) that this process sees as ``/mnt/g/work/demo``. Outside
WSL every function here returns its input or nothing.
"""
from __future__ import annotations

import ntpath
import os
import platform
import re
import sys
import time
from pathlib import Path

TRANSCRIPT_FOLDERS = (".claude/projects", ".codex/sessions", ".codex/archived_sessions")
# Drives are mounted rarely, and a scan translates thousands of paths.
MOUNTS_TTL = 30.0
_mounts: tuple[float, dict[str, Path]] | None = None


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


def _read_mounts() -> str:
    return Path("/proc/self/mounts").read_text(encoding="utf-8")


def drive_mounts() -> dict[str, Path]:
    global _mounts
    now = time.monotonic()
    if _mounts is None or now - _mounts[0] > MOUNTS_TTL:
        try:
            table = parse_mounts(_read_mounts())
        except (OSError, UnicodeError):
            table = {}
        _mounts = (now, table)
    return dict(_mounts[1])


def local_path(value) -> str:
    """The path this process uses for a recorded path; others come back unchanged.

    Only absolute drive paths (``G:\\...``, ``\\\\?\\G:\\...``) on a mounted drive
    are translated. ``..`` stops at the drive root, as it does on Windows.
    Drive-relative (``G:work``), UNC and unmounted paths come back as given.
    """
    text = str(value)
    match = re.match(r"(?:\\\\\?\\)?([A-Za-z]):(?=[\\/])", text)
    if not match or not active():
        return text
    mount = drive_mounts().get(match[1].lower())
    if mount is None:
        return text
    rest = text[match.end():].replace("/", "\\").lstrip("\\")
    rest = ntpath.normpath("\\" + rest)
    return str(mount.joinpath(*[part for part in rest.split("\\") if part]))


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
        if prefix != "gitdir":
            return None
        record = (folder / local_path(pointer)).resolve(strict=True)
        # Git (worktree.useRelativePaths) may record the way back relative to
        # the record itself.
        registered = record / local_path(
            (record / "gitdir").read_text(encoding="utf-8").strip())
        # The record must name this folder's own `.git`: a link or copy of
        # another worktree's pointer names that worktree's folder instead.
        if registered.name != ".git" or not os.path.samefile(registered.parent, folder):
            return None
        common = local_path((record / "commondir").read_text(encoding="utf-8").strip())
        common_dir = (record / common).resolve(strict=True)
        # And it must be one of that repository's own records, not one the
        # checkout keeps beside itself claiming someone else's repository.
        if not os.path.samefile(record.parent, common_dir / "worktrees"):
            return None
        return common_dir
    except (OSError, UnicodeError):
        return None
