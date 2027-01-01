"""Project-server discovery and lifecycle management for the local hub."""
from __future__ import annotations

from dataclasses import dataclass
import functools
import os
from pathlib import Path
import re
import shlex
import shutil
import socket
import stat
import subprocess
import sys
import threading
import time
from typing import Callable, Dict, Iterable, List, NamedTuple, Optional, Tuple

from .config import Config
from . import hub_engine, local_themes
from .hub_refresh import Refresher, engine_environment, stop_groups


_TOOL_TIMEOUT = 10.0  # these take seconds on a busy Mac
_LOOPBACK_PORT = re.compile(
    r"\bTCP\s+(?:127\.0\.0\.1|localhost|\[::1\]|::1):(\d+)\s+\(LISTEN\)"
)


@dataclass(frozen=True)
class ServerStatus:
    state: str
    url: Optional[str] = None
    port: Optional[int] = None
    started_by_hub: bool = False
    detail: str = ""


@dataclass
class _OwnedProcess:
    """A ready server this Supervisor started, never an adopted process."""

    process: subprocess.Popen
    engine: str = hub_engine.OWN


class _Found(NamedTuple):
    port: int
    engine: str  # "own", "shared", or "older": a snapshot this hub no longer uses


def _tool_output(argv: List[str]) -> Optional[str]:
    """Return a bounded system-tool result, or no proof when it cannot run."""
    try:
        result = subprocess.run(
            argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            timeout=_TOOL_TIMEOUT, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    # lsof exits 1 without a word when nothing matches: that is an answer, "none".
    found_none = (argv[0] == "lsof" and result.returncode == 1
                  and not result.stdout and not result.stderr)
    return result.stdout if result.returncode == 0 or found_none else None


def _listening_ports(pid: Optional[int] = None) -> Optional[Dict[int, set]]:
    """Map process ids to proved loopback TCP listeners from lsof."""
    one = [] if pid is None else ["-a", "-p", str(pid)]
    output = _tool_output(["lsof", "-nPw", *one, "-iTCP", "-sTCP:LISTEN"])
    if output is None:
        return None
    ports: Dict[int, set] = {}
    for line in output.splitlines()[1:]:
        fields = line.split()
        if len(fields) < 2:
            continue
        try:
            pid = int(fields[1])
        except ValueError:
            continue
        match = _LOOPBACK_PORT.search(line)
        if match:
            ports.setdefault(pid, set()).add(int(match.group(1)))
    return ports


def _cwd_for_pid(pid: int) -> Optional[Path]:
    """Read a process cwd only when lsof can prove it."""
    output = _tool_output(
        ["lsof", "-nP", "-a", "-p", str(pid), "-d", "cwd", "-Fn"]
    )
    if output is None:
        return None
    for line in output.splitlines():
        if line.startswith("n"):
            try:
                return Path(line[1:]).resolve()
            except OSError:
                return None
    return None


def _root_option_matches(command: str, root: Path, cwd: Optional[Path]) -> bool:
    """Require an explicit --root to resolve to root, despite ps's lossy argv."""
    if not re.search(r"(?:^|\s)--root(?:=|\s)", command):
        return cwd == root

    root_text = str(root)
    escaped = re.escape(root_text)
    # macOS ps normally renders argv without shell quoting, including spaces.
    if re.search(r"(?:^|\s)--root(?:=|\s+)" + escaped + r"(?=\s|$)", command):
        return True
    # ps also preserves a caller's spelling of a symlinked path (notably /var
    # instead of /private/var).  Its flat command string cannot be shlex-split
    # when that spelling contains spaces, so delimit the value at the next
    # option and resolve the complete captured path ourselves.
    raw = re.search(
        r"(?:^|\s)--root(?:=|\s+)(.*?)(?=\s+--[A-Za-z][A-Za-z0-9_-]*(?:=|\s|$)|$)",
        command,
    )
    if raw is not None:
        candidate = Path(raw.group(1).strip())
        if not candidate.is_absolute() and cwd is not None:
            candidate = cwd / candidate
        try:
            if candidate.resolve() == root:
                return True
        except OSError:
            pass
    try:
        words = shlex.split(command)
    except ValueError:
        return False
    for index, word in enumerate(words):
        value = None
        if word == "--root" and index + 1 < len(words):
            value = words[index + 1]
        elif word.startswith("--root="):
            value = word.split("=", 1)[1]
        if value is None:
            continue
        candidate = Path(value)
        if not candidate.is_absolute():
            if cwd is None:
                continue
            candidate = cwd / candidate
        try:
            if candidate.resolve() == root:
                return True
        except OSError:
            continue
    return False


_INTERPRETER = re.compile(
    r"(?P<path>(?:\S.*/)?[Pp]ython[0-9.]*w?)(?:\s+(?:-[XW]\s*\S+|--check-hash-based-pycs\s+\S+|-[A-Za-z]+))*\s+")


def _is_interpreter(prefix: str) -> bool:
    """Whether everything before the engine path is Python and its flags.

    Without this, any program whose arguments merely mention an engine, such as
    an agent given a prompt about one, would pass for the project's server.
    """
    match = _INTERPRETER.fullmatch(prefix)
    if match is None:
        return False
    path = match.group("path")
    # ps does not quote, so "node x.js /usr/bin/python" looks like one path.
    return not re.search(r"\s", path) or Path(path).is_file()


# Longer than any real server's command. Some programs carry whole documents as
# arguments, and every command is checked every few seconds.
_LONGEST_COMMAND = 8192


def _absolute_engine(command: str, accepted: Callable[[Path], bool]) -> Optional[Path]:
    """The accepted ``.../vizzer/engine`` folder that Python is serving from.

    ``ps`` flattens argv, so an engine path with spaces cannot be split
    reliably. Try each word start as the path's beginning and let realpath
    reject what is not a path.
    """
    ending = "/vizzer/engine"
    for found in re.finditer(re.escape(ending) + r"/? serve(?=\s|$)", command):
        end = found.start() + len(ending)
        for word in re.finditer(r"(?<=\s)\S", command[:end]):
            if not _is_interpreter(command[:word.start()]):
                continue
            try:
                engine = Path(command[word.start():end]).resolve()
                if accepted(engine):
                    return engine
            except OSError:
                continue
    return None


def _relative_engine(command: str) -> bool:
    found = re.search(r"(?<=\s)(?:\./)?vizzer/engine/? serve(?=\s|$)", command)
    return found is not None and _is_interpreter(command[:found.start()])


def _runs_project_engine(command: str, root: Path, cwd: Callable[[], Optional[Path]]) -> bool:
    """Prove both the engine path and the root named by one process.

    ``cwd`` costs an lsof call, so ask only when the command needs it.
    """
    if len(command) > _LONGEST_COMMAND:
        return False
    own = hub_engine.own_engine(root)
    if _absolute_engine(command, lambda engine: engine == own) is not None:
        folder = None if "--root" in command else cwd()
    elif _relative_engine(command):
        folder = cwd()
        if folder != root:
            return False
    else:
        return False
    return _root_option_matches(command, root, folder)


def _snapshot_engine(command: str, root: Path) -> Optional[Path]:
    """The shared Vizzer snapshot that serves this root, if one does."""
    if len(command) > _LONGEST_COMMAND or "--root" not in command:
        return None
    engine = _absolute_engine(command, hub_engine.is_snapshot)
    return engine if engine and _root_option_matches(command, root, None) else None


def discover(projects: Iterable[object],
             shared: Optional[hub_engine.SharedEngine] = None) -> Dict[str, int]:
    """Find proved project servers without making an HTTP request."""
    return {i: found.port for i, found in (_discover(projects, shared) or {}).items()}


def _discover(projects: Iterable[object],
              shared: Optional[hub_engine.SharedEngine] = None) -> Optional[Dict[str, _Found]]:
    """As ``discover``, but None when ``ps`` or ``lsof`` could not answer.

    ``ps`` identifies the executable/root claim and ``lsof`` independently
    identifies its loopback listener.  "Could not look" is not "nothing runs":
    a caller that confused them would start a second server for a project.
    """
    commands = _tool_output(["ps", "-axo", "pid=,command="])
    listeners = _listening_ports()
    if commands is None or listeners is None:
        return None
    by_id: Dict[str, _Found] = {}
    project_rows = [(str(project.id), Path(project.root).resolve(), _engine_of(project))
                    for project in projects]
    for line in commands.splitlines():
        fields = line.strip().split(None, 1)
        if len(fields) != 2:
            continue
        try:
            pid = int(fields[0])
        except ValueError:
            continue
        ports = listeners.get(pid, set())
        if len(ports) != 1:
            continue
        if "vizzer/engine" not in fields[1]:
            continue
        cwd = functools.lru_cache(maxsize=None)(functools.partial(_cwd_for_pid, pid))
        for project_id, root, wanted in project_rows:
            snapshot = _snapshot_engine(fields[1], root)
            if snapshot is not None:
                engine = (hub_engine.SHARED if shared is None or snapshot == shared.path()
                          else "older")
            elif _runs_project_engine(fields[1], root, cwd):
                engine = hub_engine.OWN
            else:
                continue
            # Two servers for one project: show the one the owner chose.
            if project_id not in by_id or engine == wanted:
                by_id[project_id] = _Found(next(iter(ports)), engine)
    return by_id


def _engine_of(project: object) -> str:
    return getattr(project, "engine", hub_engine.OWN)


def _wrong_engine_detail(wanted: str, found: _Found, ours: bool) -> str:
    if ours or found.engine == wanted:
        return ""
    if wanted == hub_engine.SHARED:
        which = "an earlier shared Vizzer" if found.engine == "older" else "its own Vizzer copy"
        return "still run by {}; stop that server to use the shared one".format(which)
    return "still run by the shared Vizzer; stop that server to use its own copy"


def _url(port: int) -> str:
    return "http://127.0.0.1:{}/constellation.html".format(port)


def _port_is_free(port: int) -> bool:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])


def _open_regular(path: Path, flags: int) -> int:
    """Open a private file, refusing a link or anything that is not a file."""
    descriptor = os.open(path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    if not stat.S_ISREG(os.fstat(descriptor).st_mode):
        os.close(descriptor)
        raise OSError("not a regular file")
    return descriptor


def _open_log(path: Path, extra: int = 0):
    descriptor = _open_regular(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | extra)
    os.fchmod(descriptor, 0o600)
    return os.fdopen(descriptor, "ab")


def _last_log_line(path: Path) -> str:
    try:
        with os.fdopen(_open_regular(path, os.O_RDONLY), "rb") as stream:
            stream.seek(0, os.SEEK_END)
            stream.seek(max(0, stream.tell() - 65536))
            lines = stream.read().decode("utf-8", "replace").splitlines()
    except OSError:
        return ""
    return next((line.strip() for line in reversed(lines) if line.strip()), "")


class Supervisor:
    """Start only project engines, and retain enough identity to stop only ours."""

    def __init__(self, projects: Callable[[], List[object]], *, start_timeout: float = 90.0,
                 refresher: Optional[Refresher] = None,
                 shared: Optional[hub_engine.SharedEngine] = None):
        self._projects = projects
        self._shared = shared or hub_engine.SharedEngine()
        self._refresher = refresher or Refresher(self._shared.for_root(projects))
        self._start_timeout = start_timeout
        # Protects everything below as one lifecycle transaction.  In particular
        # it prevents concurrent open() calls from creating two children.
        self._lock = threading.RLock()
        self._status: Dict[str, ServerStatus] = {}
        self._owned: Dict[str, _OwnedProcess] = {}
        self._opening: Dict[str, object] = {}  # id -> token of the open under way
        self._workers: List[threading.Thread] = []
        self._closed = False
        self._scan_lock = threading.Lock()  # one discovery at a time; taken before _lock

    def _remember(self, project: object, status: ServerStatus) -> ServerStatus:
        self._status[str(project.id)] = status
        return status

    def _child_is_alive(self, project_id: str) -> bool:
        owned = self._owned.get(project_id)
        if owned is None:
            return False
        if owned.process.poll() is None:
            return True
        self._owned.pop(project_id, None)
        prior = self._status.get(project_id)
        if prior is not None and prior.state in ("running", "starting"):
            self._status[project_id] = ServerStatus(
                "stopped", detail="server process exited"
            )
        return False

    def status(self, project: object) -> ServerStatus:
        """Return only cached lifecycle state; poll() never waits."""
        project_id = str(project.id)
        with self._lock:
            self._child_is_alive(project_id)
            return self._status.get(project_id, ServerStatus("stopped"))

    def rescan(self) -> bool:
        """Perform one discovery pass, then update cached statuses.

        Returns False, leaving every status as it was, when the process table
        could not be read.  Every caller gets a pass that began after it asked.
        """
        with self._scan_lock:
            return self._rescan()

    def _rescan(self) -> bool:
        projects = list(self._projects())
        self._stop_switched(projects)
        # Never make a snapshot that no project uses.
        uses_snapshot = any(_engine_of(p) == hub_engine.SHARED for p in projects)
        found = _discover(projects, self._shared) if uses_snapshot else _discover(projects)
        if found is None:
            return False
        with self._lock:
            for project in projects:
                project_id = str(project.id)
                root = Path(project.root)
                self._child_is_alive(project_id)
                if not root.is_dir():
                    self._remember(project, ServerStatus("missing", detail="folder not found"))
                elif project_id in found:
                    ours = self._child_is_alive(project_id)
                    server = found[project_id]
                    self._remember(project, ServerStatus(
                        "running", _url(server.port), server.port, ours,
                        _wrong_engine_detail(_engine_of(project), server, ours),
                    ))
                elif project_id in self._opening:
                    self._remember(project, ServerStatus("starting"))
                elif project_id in self._owned:
                    pass  # our live child: this pass began before it was ready
                else:
                    previous = self._status.get(project_id)
                    if previous is None or previous.state != "failed":
                        self._remember(project, ServerStatus("stopped"))
        return True

    def _stop_switched(self, projects: List[object]) -> None:
        """Stop servers of ours that run the engine a project no longer uses."""
        stopping = []
        with self._lock:
            for project in projects:
                project_id = str(project.id)
                owned = self._owned.get(project_id)
                if owned is not None and owned.engine != _engine_of(project):
                    stopping.append(self._owned.pop(project_id).process)
                    self._remember(project, ServerStatus("stopped"))
        stop_groups(stopping)

    def run(self, stop: threading.Event, interval: float = 3.0) -> None:
        while not stop.is_set():
            try:
                self.rescan()
            except Exception as exc:  # an unreadable registry must not end the loop
                print("hub: could not check project servers: {}".format(exc), file=sys.stderr)
            stop.wait(interval)

    def open(self, project: object) -> ServerStatus:
        """Begin a non-blocking, single-flight open for one registered project."""
        project_id = str(project.id)
        with self._lock:
            if self._closed:
                return ServerStatus("stopped", detail="the hub is stopping")
            if project_id in self._opening:
                return self._status.get(project_id, ServerStatus("starting"))
            token = self._opening[project_id] = object()
            status = self._remember(project, ServerStatus("starting"))
            worker = threading.Thread(
                target=self._open_worker, args=(project, token),
                name="vizzer-hub-open-{}".format(project_id), daemon=True)
            self._workers = [w for w in self._workers if w.is_alive()] + [worker]
            worker.start()
        return status

    def _current(self, project_id: str, token: object) -> bool:
        return self._opening.get(project_id) is token

    def _finish(self, project: object, token: object, status: ServerStatus) -> None:
        with self._lock:
            project_id = str(project.id)
            if self._current(project_id, token):
                self._opening.pop(project_id, None)
                self._remember(project, status)

    def _log_path(self, project: object) -> Path:
        return local_themes.home() / "hub-logs" / "{}.log".format(project.id)

    def _prepare_log(self, project: object) -> Path:
        path = self._log_path(project)
        path.parent.mkdir(parents=True, exist_ok=True)
        _open_log(path, os.O_TRUNC).close()
        return path

    def _views_ready(self, root: Path, engine: str) -> bool:
        if hub_engine.page_is_foreign(root, engine, self._shared):
            return False  # another version drew them
        try:
            output = Config.load(root).get("render.output_dir", "vizzer/views")
        except Exception:
            output = "vizzer/views"
        return ((root / "vizzer" / "vizzer-graph.json").is_file()
                and (root / str(output) / "constellation.html").is_file())

    def _start_child(self, root: Path, port: int, log_path: Path,
                     engine: Path) -> Tuple[Optional[subprocess.Popen], str]:
        command = [sys.executable, "-u", str(engine), "serve",
                   "--root", str(root), "--port", str(port)]
        try:
            with _open_log(log_path) as log:
                return subprocess.Popen(
                    command, cwd=str(root), stdin=subprocess.DEVNULL, stdout=log,
                    stderr=subprocess.STDOUT, env=engine_environment(), start_new_session=True,
                ), ""
        except OSError as exc:
            return None, "could not start server: {}".format(exc)

    @staticmethod
    def _bind_clash(detail: str) -> bool:
        lowered = detail.lower()
        return any(term in lowered for term in ("address already in use", "eaddrinuse", "bind"))

    def _ready(self, child: subprocess.Popen, port: int) -> bool:
        """Require both a TCP accept and lsof proof that this child owns it."""
        if child.poll() is not None:
            return False
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.15).close()
        except OSError:
            return False
        listeners = _listening_ports(child.pid)
        return listeners is not None and port in listeners.get(child.pid, set())

    def _open_worker(self, project: object, token: object) -> None:
        project_id = str(project.id)
        root = Path(project.root).resolve()
        if not root.is_dir():
            self._finish(project, token,
                         ServerStatus("missing", detail="folder not found"))
            return

        # This is the required discovery pass before any possible start.
        try:
            checked = self.rescan()
        except Exception:
            checked = False
        if not checked:
            self._finish(project, token, ServerStatus(
                "failed", detail="could not check which servers are running; try again"
                if shutil.which("lsof") else "the hub needs lsof, which is not installed"))
            return
        with self._lock:
            if not self._current(project_id, token):
                return
            discovered = self._status.get(project_id)
            if discovered is not None and discovered.state == "running":
                self._opening.pop(project_id, None)
                return

        try:
            log_path = self._prepare_log(project)
        except OSError as exc:
            self._finish(project, token,
                         ServerStatus("failed", detail="could not open log: {}".format(exc)))
            return
        chosen = _engine_of(project)
        try:
            engine = (self._shared.path() if chosen == hub_engine.SHARED
                      else hub_engine.own_engine(root))
        except Exception as exc:  # no room for the snapshot, for example
            self._finish(project, token, ServerStatus(
                "failed", detail="could not prepare the shared Vizzer: {}".format(exc)))
            return
        if not self._views_ready(root, chosen):
            problem = self._refresher.run(root, join=True, timeout=self._start_timeout)
            if problem:
                self._finish(project, token, ServerStatus("failed", detail=problem))
                return

        try:
            configured = Config.load(root).get("server.port", 0)
        except Exception:
            configured = 0
        port = configured if isinstance(configured, int) and not isinstance(configured, bool) else 0
        if not port or not _port_is_free(port):
            port = _free_port()

        for attempt in range(2):
            with self._lock:
                if not self._current(project_id, token):
                    return
            child, problem = self._start_child(root, port, log_path, engine)
            if child is None:
                self._finish(project, token, ServerStatus("failed", detail=problem))
                return
            # Until it is ready this thread alone waits for and signals the
            # child; then _owned does, under the lock.
            deadline = time.monotonic() + self._start_timeout
            while time.monotonic() < deadline and child.poll() is None:
                ready = self._ready(child, port)
                with self._lock:
                    current = self._current(project_id, token)
                    if current and ready:
                        self._owned[project_id] = _OwnedProcess(child, chosen)
                        self._finish(project, token, ServerStatus("running", _url(port), port, True))
                        return
                if not current:
                    break
                time.sleep(0.25)
            exited_early = child.poll() is not None
            stop_groups([child])
            detail = _last_log_line(log_path) or "server did not become ready"
            if attempt == 0 and exited_early and self._bind_clash(detail):
                port = _free_port()
                continue
            self._finish(project, token, ServerStatus("failed", detail=detail))
            return

    def close(self) -> None:
        """Stop what this Supervisor started, for good; never any other process."""
        with self._lock:
            self._closed = True
            owned = list(self._owned.items())
            self._owned.clear()
            self._opening.clear()
            workers = list(self._workers)
            for project_id, _process in owned:
                self._status[project_id] = ServerStatus("stopped")
        self._refresher.close(wait=False)
        stop_groups(process.process for _project_id, process in owned)
        self._refresher.close()
        deadline = time.monotonic() + 15
        for worker in workers:  # each stops a server it was still starting
            worker.join(max(0.0, deadline - time.monotonic()))
