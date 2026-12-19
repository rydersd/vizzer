"""Keep a served checkout current with its upstream branch, or say why not.

One run fetches, and merges only when nothing local is at risk. It never
stashes, resets, forces or pushes, and the merge is the only commit it makes.
A host scheduler decides how often it runs.
"""
from __future__ import annotations

import contextlib
import os
import re
import subprocess
import sys
from pathlib import Path

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None

_FETCHED = "refs/vizzer/autosync"
_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_./-]*\Z")
_IN_PROGRESS = ("MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD",
                "BISECT_LOG", "rebase-merge", "rebase-apply", "sequencer", "index.lock")


class Blocked(Exception):
    """This run stopped before changing the checkout, or undid what it began."""


class Misconfigured(Exception):
    """A setting is wrong; no amount of merging by hand would help."""


class _Checkout:
    def __init__(self, root: Path):
        self.root = root

    def run(self, *args: str, timeout: int = 60) -> subprocess.CompletedProcess:
        # Nothing may wait for a person while the lock is held.
        environment = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_EDITOR": "true",
                       "GIT_SSH_COMMAND": os.environ.get("GIT_SSH_COMMAND", "ssh")
                       + " -o ConnectTimeout=20 -o BatchMode=yes"}
        try:
            return subprocess.run(["git", "-C", str(self.root), *args], timeout=timeout,
                                  stdin=subprocess.DEVNULL, capture_output=True, env=environment)
        except subprocess.TimeoutExpired:
            raise Blocked(f"git {args[0]} did not finish in {timeout} seconds") from None
        except OSError as exc:
            raise Blocked(f"git could not run: {exc}") from None

    def read(self, *args: str) -> bytes:
        result = self.run(*args)
        if result.returncode:
            raise Blocked(f"git {args[0]} failed: {_reason(result)}")
        return result.stdout

    def line(self, *args: str) -> str:
        return os.fsdecode(self.read(*args)).rstrip("\n")

    def git_path(self, name: str) -> Path:
        return self.root / self.line("rev-parse", "--git-path", name)


def _reason(result: subprocess.CompletedProcess) -> str:
    text = (result.stderr or result.stdout).decode("utf-8", "replace").strip()
    return " ".join(text.split())[:500] or "no diagnostics"


def _paths(raw: bytes) -> set[bytes]:
    return {path.rstrip(b"/") for path in raw.split(b"\0") if path}


def _local_paths(git: _Checkout) -> set[bytes]:
    """Everything here that is not exactly what the current commit holds.

    Ignored files count: Git overwrites them in a merge without a word. So do
    tracked files Git was told not to look at, whose edits no diff reports.
    """
    unwatched = {entry[2:] for entry in git.read("ls-files", "-v", "-z").split(b"\0")
                 if entry[:1] == b"S" or entry[:1].islower()}
    return (_paths(git.read("diff", "-z", "--no-renames", "--name-only", "HEAD"))
            | _paths(git.read("ls-files", "-z", "--others", "--exclude-standard"))
            | _paths(git.read("ls-files", "-z", "--others", "--ignored", "--exclude-standard"))
            | unwatched)


def _overlap(local: set[bytes], incoming: set[bytes], fold: bool) -> list[str]:
    """Local paths the merge would write, including a file where it needs a folder."""
    def key(path: bytes) -> bytes:
        return os.fsencode(os.fsdecode(path).casefold()) if fold else path

    def folders(paths: set[bytes]) -> set[bytes]:
        return {path[:index] for path in paths
                for index, character in enumerate(path) if character == 0x2F}

    wanted = {key(path) for path in incoming}
    mine = {key(path): path for path in local}
    hits = {path for name, path in mine.items()
            if name in wanted or name in folders(wanted)
            or any(name[:index] in wanted for index, c in enumerate(name) if c == 0x2F)}
    return sorted(path.decode("utf-8", "replace") for path in hits)


def _settings(cfg) -> tuple[str, str, str]:
    values = tuple(cfg.get(f"autosync.{name}", "") for name in ("remote", "branch", "checkout_branch"))
    for name, value in zip(("remote", "branch", "checkout_branch"), values):
        if not isinstance(value, str) or not _NAME.match(value):
            raise Misconfigured(f"autosync.{name} must name a Git {'remote' if name == 'remote' else 'branch'}")
    return values


def _merge(git: _Checkout, remote: str, branch: str, target: str, old: str, expected: str) -> None:
    # A configured autostash would move local edits aside, so it is refused here.
    # Hooks are skipped: one that runs Vizzer would wait for the lock held now.
    # Git honours --no-overwrite-ignore only when it fast-forwards.
    try:
        failure = None
        result = git.run("-c", "merge.autoStash=false", "-c", f"core.hooksPath={os.devnull}",
                         "merge", "--no-edit", "--no-overwrite-ignore",
                         "-m", f"Merge {remote}/{branch}", target, timeout=300)
        if result.returncode:
            failure = _reason(result)
    except Blocked as exc:
        failure = str(exc)
    if failure is None:
        # Git cannot be told which branch to merge into, and another program may
        # switch branches at any moment. Say so rather than report success.
        current = _branch(git)
        if current != expected:
            raise Blocked(f"the checkout switched to {current or 'a detached HEAD'} during the merge, "
                          f"so {target[:12]} may have been merged there and not into {expected}; "
                          f"if it was, undo it there with: git reset --keep {old[:12]}")
        return
    if git.git_path("MERGE_HEAD").exists():
        git.run("merge", "--abort")
    if git.git_path("MERGE_HEAD").exists() or git.line("rev-parse", "HEAD") != old:
        raise Blocked(f"merge failed and could not be undone; finish it by hand: {failure}")
    raise Blocked(f"merge failed and was undone: {failure}{_by_hand(target)}")


def _refresh(root: Path) -> None:
    """Rebuild in a new process: the merge may have replaced this engine."""
    try:
        result = subprocess.run(
            [sys.executable, str(root / "vizzer/engine"), "refresh", "--root", str(root)],
            stdin=subprocess.DEVNULL, capture_output=True, timeout=900)
    except (subprocess.TimeoutExpired, OSError) as exc:
        raise Blocked(f"merged, but the views were not rebuilt: {exc}") from None
    if result.returncode:
        raise Blocked(f"merged, but the views were not rebuilt: {_reason(result)}")


def _branch(git: _Checkout) -> str:
    """The branch checked out now; empty on a detached HEAD."""
    return os.fsdecode(git.run("symbolic-ref", "--short", "-q", "HEAD").stdout).strip()


def _check_idle(git: _Checkout, expected: str) -> None:
    current = _branch(git)
    if current != expected:
        raise Blocked(f"the checkout is on {current or 'a detached HEAD'}, not {expected}")
    for marker in _IN_PROGRESS:
        if git.git_path(marker).exists():
            raise Blocked(f"a Git operation is in progress ({marker})")


def _by_hand(target: str) -> str:
    return f"; to settle it by hand: git merge {target[:12]}"


def _synchronize(git: _Checkout, settings: tuple[str, str, str], root: Path, guard,
                 refresh_owed: Path, dry_run: bool) -> str:
    remote, branch, expected = settings
    _check_idle(git, expected)
    fetched = git.run("-c", "http.lowSpeedLimit=1000", "-c", "http.lowSpeedTime=60",
                      "fetch", "-q", "--no-tags", remote,
                      f"+refs/heads/{branch}:{_FETCHED}", timeout=300)
    if fetched.returncode:
        raise Blocked(f"fetch of {remote}/{branch} failed: {_reason(fetched)}")
    # One commit for every check below and the merge itself.
    target = git.line("rev-parse", _FETCHED)
    # No answer or edit can be saved by Vizzer between the checks and the merge.
    with guard():
        _check_idle(git, expected)  # Again: the fetch can take minutes.
        old = git.line("rev-parse", "HEAD")
        current = git.run("merge-base", "--is-ancestor", target, old).returncode == 0
        if not current:
            _check_local_work(git, old, target)
            if dry_run:
                return f"would merge {remote}/{branch} {target[:9]} into {expected} at {old[:9]}"
            # Written first: a run killed after the merge still leaves the rebuild owed.
            already_owed = refresh_owed.exists()
            refresh_owed.touch()
            try:
                _merge(git, remote, branch, target, old, expected)
            except Blocked:
                if not already_owed:
                    refresh_owed.unlink()
                raise
    if current and (dry_run or not refresh_owed.exists()):
        return f"up to date at {old[:9]}"
    _refresh(root)  # Takes the guard itself while it writes to a story.
    refresh_owed.unlink()
    if current:
        return f"up to date at {old[:9]}; views rebuilt"
    return f"merged {remote}/{branch}: {old[:9]} to {git.line('rev-parse', 'HEAD')[:9]}"


def _check_local_work(git: _Checkout, old: str, target: str) -> None:
    if git.read("diff", "--cached", "--name-only", "-z"):
        raise Blocked("the index has staged changes" + _by_hand(target))
    incoming = _paths(git.read("diff", "-z", "--no-renames", "--name-only", f"{old}...{target}"))
    fold = os.fsdecode(git.run("config", "--type=bool", "core.ignorecase").stdout).strip() == "true"
    overlap = _overlap(_local_paths(git), incoming, fold)
    if overlap:
        more = f" and {len(overlap) - 10} more" if len(overlap) > 10 else ""
        raise Blocked("these local files also changed upstream: " + ", ".join(overlap[:10]) + more
                      + _by_hand(target))


@contextlib.contextmanager
def _exclusive(path: Path):
    """The kernel drops this lock with the process, so it cannot go stale."""
    with open(path, "a", encoding="utf-8") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
            return
        yield True


def autosync(cfg, root: Path, guard, *, dry_run: bool = False) -> tuple[int, str]:
    """Run once. Returns an exit status and one line saying what happened.

    ``guard()`` is the lock every Vizzer writer of this project holds.
    Status 1 means a person is needed. The reason stays in
    ``vizzer-autosync.blocked`` in the Git directory until a run succeeds.
    """
    enabled = cfg.get("autosync.enabled", False)
    if not isinstance(enabled, bool):
        return 2, "autosync.enabled must be true or false"
    if not enabled:
        return 2, "off; set autosync.enabled in vizzer/vizzer.toml"
    if fcntl is None:
        return 2, "needs a platform with Unix file locks"
    try:
        settings = _settings(cfg)
    except Misconfigured as exc:
        return 2, str(exc)
    root = root.resolve()
    try:
        # Git lists some paths from the top of the work tree and others from
        # where it runs, so it always runs at the top.
        git = _Checkout(Path(_Checkout(root).line("rev-parse", "--show-toplevel")))
        blocked = git.git_path("vizzer-autosync.blocked")
        owed = git.git_path("vizzer-autosync.refresh")
        lock = git.git_path("vizzer-autosync.lock")
    except Blocked as exc:
        return 1, f"blocked: {exc}"
    with _exclusive(lock) as held:
        if not held:
            return 0, "skipped: another run is in progress"
        try:
            message = _synchronize(git, settings, root, guard, owed, dry_run)
        except Blocked as exc:
            if not dry_run:
                blocked.write_text(f"{exc}\n", encoding="utf-8")
            return 1, f"blocked: {exc}"
        if not dry_run:
            with contextlib.suppress(FileNotFoundError):
                blocked.unlink()
        return 0, message
