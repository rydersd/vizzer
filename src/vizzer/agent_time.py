"""Local, incremental accounting of agent work. Conversation data is transient."""
from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timezone
import fnmatch
import hashlib
import hmac
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import sqlite3
import subprocess
import threading
import time

from . import checks, hub_registry, question_answers, question_aging, story_sizes
from .config import Config, ConfigError
from .file_lock import exclusive_file_lock

SCHEMA = 1
PAUSE = 600
COMMAND_LIMIT = 7200
READ_BATCH = 32 * 1024 * 1024
REPLAY_DAYS = 90
MAX_LINE = 64 * 1024 * 1024
NAME = re.compile(r"[A-Za-z0-9_./@+:-]{1,512}\Z")
SHA = re.compile(r"[0-9a-fA-F]{7,64}\Z")
PATCH = re.compile(r"^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$", re.M)


def _delegates(command):
    """Recognize executable names, not mentions such as `echo codex`."""
    if not isinstance(command, str):
        return False
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|\n")
        lexer.whitespace_split = True
        lexer.whitespace = " \t\r"
        tokens = list(lexer)
    except ValueError:
        return False
    beginning = True
    for token in tokens:
        if token and all(char in ";&|\n" for char in token):
            beginning = True
        elif beginning:
            if (re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", token)
                    or token in ("env", "exec", "command", "nohup")):
                continue
            if Path(token).name in ("codex", "claude"):
                return True
            beginning = False
    return False


def stamp(value):
    if not isinstance(value, str):
        return None
    try:
        # Older supported Python versions accept a narrower ISO 8601 spelling
        # than recent ones. Normalize the zone and fractional seconds first.
        value = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", value.replace("Z", "+00:00"))
        value = re.sub(r"\.(\d+)(?=[+-]\d{2}:\d{2}$)", lambda m: "." + m[1][:6].ljust(6, "0"), value)
        parsed = datetime.fromisoformat(value)
        return parsed.timestamp() if parsed.tzinfo else None
    except (ValueError, OverflowError, OSError):
        return None


def iso(value):
    return datetime.fromtimestamp(value, timezone.utc).isoformat().replace("+00:00", "Z") if value is not None else None


def name(value):
    return value if isinstance(value, str) and NAME.fullmatch(value) else ""


def git(root, *args):
    try:
        result = subprocess.run(["git", "-C", str(root), *args], capture_output=True,
                                text=True, errors="replace", timeout=10)
        return result.stdout.strip() if result.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        return None


def _digest(salt, value):
    return hmac.new(salt, value.encode("utf-8", errors="surrogatepass"), hashlib.sha256).hexdigest()


@contextmanager
def store(folder, *, write=False):
    """Check the version before any schema or journal changes."""
    path = folder / "work.sqlite3"
    if not write and not path.exists():
        yield None
        return
    if write and not path.exists():
        descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(descriptor)
    db = sqlite3.connect(str(path) if write else path.resolve().as_uri() + "?mode=ro",
                         uri=not write, timeout=5)
    db.row_factory = sqlite3.Row
    try:
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version != SCHEMA:
            if version != 0 or not write:
                raise ValueError("unsupported agent-time schema")
            db.executescript("""
                BEGIN;
                CREATE TABLE secret (salt BLOB NOT NULL);
                CREATE TABLE trees (project TEXT, tree TEXT,
                    PRIMARY KEY (project, tree));
                CREATE TABLE cursors (project TEXT, file TEXT, device INTEGER, inode INTEGER,
                    size INTEGER, offset INTEGER, state TEXT, PRIMARY KEY (project, file));
                -- Claude replay: about 16 bytes per occupied leaf entry today
                -- (8-byte ID, 2-byte UTC day, ~6 bytes SQLite cell overhead).
                -- No second index.
                CREATE TABLE seen (event INTEGER PRIMARY KEY, day INTEGER NOT NULL) WITHOUT ROWID;
                CREATE TABLE work (project TEXT, agent TEXT, branch TEXT, model TEXT,
                    start REAL, end REAL, PRIMARY KEY (project, agent, branch, model, start));
                CREATE INDEX work_end ON work (project, agent, end);
                CREATE TABLE pr_rounds (project TEXT PRIMARY KEY);
                CREATE TABLE prs (project TEXT, number INTEGER, branch TEXT, opened REAL,
                    merged REAL, closed REAL, stories TEXT, commits TEXT, files TEXT,
                    complete INTEGER NOT NULL, PRIMARY KEY (project, number));
                CREATE TABLE branches (project TEXT, branch TEXT, stories TEXT,
                    is_main INTEGER, PRIMARY KEY (project, branch));
                CREATE TABLE sizes (project TEXT, story TEXT, kept REAL, snapshot TEXT,
                    PRIMARY KEY (project, story));
                CREATE TABLE runs (project TEXT, event TEXT, date REAL, commit_id TEXT,
                    build REAL, test REAL, failed INTEGER, reason TEXT,
                    PRIMARY KEY (project, event));
                CREATE TABLE questions (project TEXT, story TEXT, asked REAL, answered REAL,
                    PRIMARY KEY (project, story, asked, answered));
                INSERT INTO secret VALUES (randomblob(32));
                PRAGMA user_version = 1;
                COMMIT;
            """)
        if write:
            os.chmod(path, 0o600)
            os.chmod(folder, 0o700)
            db.execute("PRAGMA journal_mode=WAL")
        else:
            db.execute("BEGIN")
        yield db
    finally:
        db.close()


def _folder(registry):
    return Path(registry).parent / "agent-time"


def _paths(home):
    for provider, folder, patterns in (("claude", home / ".claude" / "projects", ("*/*.jsonl", "*/*/subagents/**/*.jsonl")),
                                       ("codex", home / ".codex" / "sessions", ("*/*/*/*.jsonl",))):
        for path in sorted(path for pattern in patterns for path in folder.glob(pattern)):
            if not path.is_symlink() and path.is_file():
                yield provider, path


def _lines(stream, offset, stop, limit):
    """Yield complete lines and byte-budget checkpoints within the open snapshot."""
    stream.seek(offset)
    position = complete = offset
    checkpoint = offset + READ_BATCH
    line = bytearray()
    oversized = False
    while position < limit and not stop.is_set():
        chunk = stream.readline(min(limit - position, checkpoint - position,
                                    1024 * 1024 if oversized else MAX_LINE + 1 - len(line)))
        if not chunk:
            break
        position += len(chunk)
        if not oversized:
            line.extend(chunk)
            if len(line) > MAX_LINE:
                oversized = True
                line.clear()
        if chunk.endswith(b"\n"):
            complete = position
            yield complete, b"" if oversized else bytes(line)
            line.clear()
            oversized = False
        if position == checkpoint:
            yield complete, None
            checkpoint += READ_BATCH


def _record(line, provider):
    # Most Claude lines and Codex bookkeeping have no bearing on time or place.
    if b'"timestamp"' not in line:
        return None
    if provider == "claude" and not (b'"assistant"' in line or b'"user"' in line):
        return None
    try:
        row = json.loads(line)
    except (ValueError, UnicodeError, RecursionError):
        return None
    return row if isinstance(row, dict) else None


def _worktree_rows(output):
    for block in (output or "").split("\n\n"):
        rows = block.splitlines()
        if rows and rows[0].startswith("worktree "):
            branch = next((line[len("branch refs/heads/"):] for line in rows if line.startswith("branch refs/heads/")), "")
            yield Path(rows[0][len("worktree "):]).resolve(), name(branch)


def _matches_glob(path, pattern):
    if not pattern:
        return not path
    if pattern[0] == "**":
        return _matches_glob(path, pattern[1:]) or bool(path and _matches_glob(path[1:], pattern))
    return bool(path and fnmatch.fnmatchcase(path[0], pattern[0]) and _matches_glob(path[1:], pattern[1:]))


class Project:
    def __init__(self, root, db, salt, run_git, cfg, hub_name=""):
        self.root = root.resolve()
        self.cfg = cfg
        self.hub_name = hub_name
        self.git = run_git
        self.salt = salt
        self.id = self.hash(str(self.root))
        self.common = run_git(self.root, "rev-parse", "--path-format=absolute", "--git-common-dir")
        self.live = {}
        self.known = {row[0] for row in db.execute("SELECT tree FROM trees WHERE project=?", (self.id,))}
        for tree, branch in _worktree_rows(run_git(self.root, "worktree", "list", "--porcelain")):
            key = self.hash(str(tree))
            history = []
            output = run_git(tree, "reflog", "show", "--date=iso-strict", "--format=%gD%x00%gs", "HEAD")
            for line in (output or "").splitlines():
                match = re.search(r"@\{([^}]+)\}\x00checkout: moving from (\S+) to (\S+)$", line)
                if match and stamp(match[1]) is not None:
                    history.append((stamp(match[1]), name(match[2]), name(match[3])))
            # Git emits newest first, including checkouts sharing a timestamp.
            self.live[key] = (tree, branch, sorted(reversed(history), key=lambda entry: entry[0]))
            self.known.add(key)
            db.execute("INSERT OR IGNORE INTO trees VALUES (?,?)", (self.id, key))
        remote = run_git(self.root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD") or ""
        self.main = {"main", "master", cfg.get("autosync.branch", "main"), remote.removeprefix("origin/")}

    def hash(self, value):
        return _digest(self.salt, value)

    def tree(self, path):
        if not isinstance(path, str) or not path or not Path(path).is_absolute():
            return ""
        try:
            candidate = Path(path).resolve()
        except (OSError, RuntimeError):
            return ""
        for parent in (candidate, *candidate.parents):
            key = self.hash(str(parent))
            if key in self.live:
                return key
            # A former checkout is recognized by its exact hashed location, never
            # by a same-named directory elsewhere. A reused foreign path is excluded.
            if key in self.known:
                common = self.git(parent, "rev-parse", "--path-format=absolute", "--git-common-dir") if parent.exists() else None
                return key if common is None or common == self.common else ""
            if (parent / ".git").exists():
                # Nested repositories belong to their own project. Git owns the
                # interpretation of the marker; it is never opened here.
                return ""
        return ""

    def branch(self, tree, at, fallback, *, recorded=False):
        if tree not in self.live:
            return name(fallback)
        _, current, history = self.live[tree]
        if history:
            index = bisect_right(history, (at, "\U0010ffff"))
            selected = history[index - 1][2] if index else (name(fallback) if recorded else "") or history[0][1]
            return selected if selected and selected != "HEAD" and not SHA.fullmatch(selected) else name(fallback)
        return (name(fallback) if recorded else current) or current or name(fallback)

    def branch_intervals(self, location, start, end):
        tree = location["tree"]
        history = self.live[tree][2] if tree in self.live else []
        begin = bisect_right(history, (start, "\U0010ffff"))
        finish = bisect_left(history, (end,))
        cuts = [start] + sorted({when for when, _, _ in history[begin:finish]}) + [end]
        for left, right in zip(cuts, cuts[1:]):
            recorded = tree == location["cwd_tree"]
            fallback = location["record_branch"] if recorded else location["branch"]
            if not history and not fallback:
                fallback = location["branch"]
            yield self.branch(tree, left, fallback, recorded=recorded), left, right

    def stories(self, paths):
        if self.cfg.get("sources.spec_tree.item_kind", "story") != "story":
            return []
        pattern = self.cfg.get("sources.spec_tree.glob", "") or "product-spec/stories/*.md"
        return sorted({"story:" + PurePosixPath(path).stem for path in paths
                       if isinstance(path, str) and path.endswith(".md")
                       and not Path(path).is_absolute() and ".." not in PurePosixPath(path).parts
                       and _matches_glob(PurePosixPath(path).parts, PurePosixPath(pattern).parts)
                       and name(PurePosixPath(path).stem)})

    def changed(self, base, head):
        output = self.git(self.root, "diff", "--name-only", base, head, "--")
        return None if output is None else self.stories(output.splitlines())

    def commits(self, base, head):
        output = self.git(self.root, "rev-list", f"{base}..{head}")
        return None if output is None else [line.lower() for line in output.splitlines() if SHA.fullmatch(line)]


def _fresh_state():
    return {"at": None, "start": None, "cwd": "", "cwd_tree": "", "record_branch": "",
            "cwd_depth": 0, "tree": "", "branch": "", "model": "", "commands": {}}


def _place(project, state, cwd, branch, at, paths):
    # A file edit overrides a session's launch directory until a new place is
    # observed. Persist only hashes and branch/model names, never file paths.
    if isinstance(cwd, str) and cwd:
        state["_cwd_path"] = cwd  # memory only, stripped before the cursor write
        key = project.hash(cwd)
        if key != state["cwd"] or (branch and branch != state["record_branch"]):
            if key != state["cwd"]:
                state["record_branch"] = ""
            state["cwd"] = key
            state["cwd_tree"] = project.tree(cwd)
            state["record_branch"] = name(branch) or state["record_branch"]
            state["cwd_depth"] = (len(Path(cwd).resolve().relative_to(project.live[state["cwd_tree"]][0]).parts)
                                  if state["cwd_tree"] in project.live else 0)
            state["tree"] = state["cwd_tree"]
            state["branch"] = project.branch(state["tree"], at, branch, recorded=True)
    if paths:
        trees = set()
        for path in paths:
            if not isinstance(path, str) or not path:
                continue
            if not Path(path).is_absolute():
                if state.get("_cwd_path"):
                    path = str(Path(state["_cwd_path"]) / path)
                elif state["cwd_tree"] in project.live and state["cwd_depth"] == 0:
                    path = str(project.live[state["cwd_tree"]][0] / path)
                elif state["cwd_tree"] and sum(part == ".." for part in Path(os.path.normpath(path)).parts) <= state["cwd_depth"]:
                    # After resuming a cursor, the exact subdirectory is private.
                    # Relative paths that stay inside its tree still identify it.
                    trees.add(state["cwd_tree"])
                    continue
                else:
                    continue
            trees.add(project.tree(path))
        if trees:
            state["tree"] = next(iter(trees)) if len(trees) == 1 else ""
            state["branch"] = project.branch(state["tree"], at, state["record_branch"], recorded=state["tree"] == state["cwd_tree"])
    elif state["tree"]:
        recorded = state["tree"] == state["cwd_tree"]
        fallback = state["record_branch"] if recorded else state["branch"]
        state["branch"] = project.branch(state["tree"], at, fallback or state["branch"], recorded=recorded)


def _command_dir(command, workdir=None):
    if isinstance(command, str):
        # Recognize only a literal, leading cd, without evaluating shell syntax.
        match = re.match(r"""^\s*cd[ \t]+((?:'[^']*'|"[^"]*"|\\[^\n]|[^\s;&|'"\\])+)[ \t]*(?:&&|;|\n)""", command)
        if match and not any(char in match[1] for char in "$`"):
            try:
                directory, = shlex.split(match[1])
                if Path(directory).is_absolute():
                    return directory
            except ValueError:
                pass
    return workdir if isinstance(workdir, str) and Path(workdir).is_absolute() else None


def _claude(row):
    if row.get("type") not in ("assistant", "user"):
        return None
    msg = row.get("message")
    if not isinstance(msg, dict):
        return None
    paths, starts, ends = [], [], []
    content = msg.get("content")
    for item in content if isinstance(content, list) else []:
        if not isinstance(item, dict):
            continue
        if item.get("type") == "tool_use":
            args = item.get("input")
            args = args if isinstance(args, dict) else {}
            if item.get("name") in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
                paths.extend([args.get("file_path"), args.get("notebook_path")])
            command = args.get("command")
            if isinstance(command, str):
                running = item.get("name") not in ("Agent", "Task") and not _delegates(command)
                starts.append((item.get("id"), running, _command_dir(command)))
        elif item.get("type") == "tool_result":
            ends.append(item.get("tool_use_id"))
    return row.get("cwd"), row.get("gitBranch"), msg.get("model"), paths, starts, ends, row["type"] == "user" and not ends


def _codex(row, state, at):
    payload = row.get("payload")
    if not isinstance(payload, dict):
        payload = {}
    kind = row.get("type")
    if state["start"] is None:
        # The metadata line is the session's own start, not the parent's replay.
        state["start"] = at
        info = payload.get("git")
        return payload.get("cwd"), info.get("branch") if isinstance(info, dict) else None, None, [], [], [], False
    if at < state["start"]:
        return None
    if kind == "turn_context":
        return payload.get("cwd"), None, payload.get("model"), [], [], [], False
    paths, starts, ends = [], [], []
    person = kind == "event_msg" and payload.get("type") == "user_message"
    if kind == "response_item":
        action = payload.get("type")
        if action in ("custom_tool_call", "function_call"):
            raw = payload.get("input")
            paths = PATCH.findall(raw) if isinstance(raw, str) else []
            command = raw if isinstance(raw, str) and not paths else ""
            args = payload.get("arguments", raw if not paths else None)
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except (ValueError, RecursionError):
                    args = {}
            if isinstance(args, dict):
                command = args.get("cmd", args.get("command", command))
            tool = payload.get("name") or ""
            running = tool not in ("request_user_input", "request_user_input_async", "wait", "wait_agent",
                                   "spawn_agent", "await_agent") and not _delegates(command)
            directory = _command_dir(command, args.get("workdir") if isinstance(args, dict) else None)
            starts.append((payload.get("call_id"), running, directory))
        elif action in ("custom_tool_call_output", "function_call_output"):
            ends.append(payload.get("call_id"))
        elif action == "message" and payload.get("role") == "user":
            person = True
    return None, None, None, paths, starts, ends, person


def _add_work(db, project, agent, branch, model, start, end):
    if end <= start:
        return
    # If a replaced file introduces different metadata for already-accounted
    # time, preserve the recorded attribution and count only new time.
    conflicts = list(db.execute("SELECT start,end FROM work INDEXED BY work_end WHERE project=? AND agent=? AND (branch<>? OR model<>?) AND end>? AND start<? ORDER BY start",
                                (project, agent, branch, model, start, end)))
    cursor = start
    for left, right in conflicts:
        if cursor < left:
            _merge_work(db, project, agent, branch, model, cursor, min(left, end))
        cursor = max(cursor, right)
    if cursor < end:
        _merge_work(db, project, agent, branch, model, cursor, end)


def _merge_work(db, project, agent, branch, model, start, end):
    args = (project, agent, branch, model)
    touching = db.execute("SELECT min(start), max(end) FROM work INDEXED BY work_end WHERE project=? AND agent=? AND branch=? AND model=? AND end>=? AND start<=?",
                          (*args, start, end)).fetchone()
    if touching[0] is not None:
        db.execute("DELETE FROM work INDEXED BY work_end WHERE project=? AND agent=? AND branch=? AND model=? AND end>=? AND start<=?", (*args, start, end))
        start, end = min(start, touching[0]), max(end, touching[1])
    db.execute("INSERT INTO work VALUES (?,?,?,?,?,?)", (*args, start, end))


def _event(db, project, agent, provider, row, state, day):
    at = stamp(row.get("timestamp"))
    if at is None:
        return
    previous = state["at"]
    if provider == "codex":
        event = _codex(row, state, at)
    else:
        event = _claude(row)
    if event is None:
        return
    cwd, branch, model, paths, starts, ends, person = event
    commands = state["commands"]
    ended = {project.hash(call) for call in ends if isinstance(call, str)}
    matched = [commands[key] for key in ended if key in commands]
    if previous is not None and at < previous:
        # A backwards clock step cannot add time. Still close a completed
        # command so that subsequent pauses are not mistaken for running work.
        state["commands"] = {} if person else {key: value for key, value in commands.items() if key not in ended}
        return
    prior = state.copy()
    _place(project, state, cwd, branch, at, paths)
    if name(model):
        state["model"] = model
    # The edit identifies the place of this piece of work, even if the agent
    # started elsewhere. Otherwise use the location at the start of the gap.
    edits = any(isinstance(path, str) and path for path in paths)
    opened = {}
    for call, running, directory in starts:
        if not isinstance(call, str) or not (running or directory):
            continue
        place = None
        if directory:
            tree = project.tree(directory)
            recorded = tree == state["cwd_tree"]
            fallback = state["record_branch"] if recorded else ""
            place = {"tree": tree, "branch": project.branch(tree, at, fallback, recorded=recorded),
                     "cwd_tree": state["cwd_tree"], "record_branch": state["record_branch"]}
        opened[project.hash(call)] = (running, place)
    locations = [place for _, place in (matched or list(opened.values()) or list(commands.values())) if place is not None]
    location = state if edits else prior
    if not edits and locations:
        # Different simultaneous command destinations provide no unique place.
        location = locations[0] if all(place == locations[0] for place in locations) else {"tree": ""}
    uuid = row.get("uuid") if provider == "claude" else None
    fresh = True
    # Only Claude repeats UUIDs across files. Replaying the same file keeps
    # its agent identity, so _add_work already accounts for overlapping time.
    if location["tree"] and isinstance(uuid, str) and uuid:
        key = (project.id + ":" + uuid).encode("utf-8", errors="surrogatepass")
        identity = int.from_bytes(hashlib.blake2b(key, key=project.salt, digest_size=8).digest(),
                                  "big", signed=True)
        fresh = db.execute("INSERT OR IGNORE INTO seen VALUES (?,?)", (identity, day)).rowcount
    if fresh and previous is not None and location["tree"] and at > previous:
        limit = COMMAND_LIMIT if any(running for running, _ in matched) else PAUSE
        end = min(at, previous + limit)
        for interval_branch, left, right in project.branch_intervals(location, previous, end):
            _add_work(db, project.id, agent, interval_branch, prior["model"] or state["model"], left, right)
    commands = {} if person else {key: value for key, value in commands.items() if key not in ended}
    commands.update(opened)
    if not edits and any(place is not None for _, place in (prior["commands"].values() if person else matched)):
        state["tree"] = state["cwd_tree"]
        state["branch"] = project.branch(state["tree"], at, state["record_branch"], recorded=True)
    # Reader working state is constant per cursor: one location, one event and
    # at most 256 outstanding command hashes (normal agents close calls promptly).
    # Claude cross-file replay protection outlives source deletion for 90 days.
    state["commands"] = dict(sorted(commands.items())[:256])
    state["at"] = at


def _read_session(db, projects, path, provider, salt, stop, clock, day, attributions, throttle):
    try:
        stream = path.open("rb")
    except FileNotFoundError:
        return
    with stream:
        stat = os.fstat(stream.fileno())
        if provider == "codex":
            first = stream.readline(min(stat.st_size, MAX_LINE + 1))
            if not first.endswith(b"\n") or len(first) > MAX_LINE:
                return
            try:
                meta = json.loads(first)
            except (ValueError, RecursionError):
                return
            payload = meta.get("payload") if isinstance(meta, dict) and meta.get("type") == "session_meta" else None
            identity = payload.get("id") if isinstance(payload, dict) else None
            if not isinstance(identity, str) or not identity:
                return
        else:
            identity = str(path)
        agent = _digest(salt, provider + ":" + identity)
        cursors = []
        for project in projects:
            row = db.execute("SELECT * FROM cursors WHERE project=? AND file=?", (project.id, agent)).fetchone()
            offset, state = 0, _fresh_state()
            same = row and (row["device"], row["inode"]) == (stat.st_dev, stat.st_ino) and stat.st_size >= row["size"]
            if same:
                offset, state = row["offset"], json.loads(row["state"])
                if stat.st_size == row["size"] and state.get("partial"):
                    continue
            if offset < stat.st_size or not same:
                cursors.append([project, offset, state])
        if not cursors:
            return agent
        # Projects at the same checkpoint share the physical read and decode.
        cpu = time.thread_time()
        def checkpoint(partial=False):
            for project, offset, state in cursors:
                state["partial"] = partial and offset < stat.st_size
                saved = {key: value for key, value in state.items() if key != "_cwd_path"}
                db.execute("INSERT OR REPLACE INTO cursors VALUES (?,?,?,?,?,?,?)",
                           (project.id, agent, stat.st_dev, stat.st_ino, stat.st_size, offset, json.dumps(saved)))
                _keep_sizes(db, project, clock(), agent=agent, attribution=attributions[project.id])
            db.commit()

        with db:
            for index, (end, line) in enumerate(_lines(stream, min(cursor[1] for cursor in cursors), stop, stat.st_size)):
                if line is None:
                    checkpoint()
                    continue
                row = _record(line, provider)
                for cursor in cursors:
                    project, offset, state = cursor
                    if end <= offset:
                        continue
                    if row is not None:
                        _event(db, project, agent, provider, row, state, day)
                    cursor[1] = end
                if throttle and index % 64 == 0:
                    spent = time.thread_time() - cpu
                    if spent >= .05:
                        # Long files yield as well as short files, so a single
                        # initial ingest does not monopolize a core for minutes.
                        checkpoint()
                        stop.wait(spent)
                        cpu = time.thread_time()
            checkpoint(partial=not stop.is_set())
        if throttle:
            stop.wait(max(.001, time.thread_time() - cpu))
        return agent


def _refresh_prs(db, project, gh, stop):
    """One small GitHub list; derive the expensive commit/file sets from local Git."""
    limit = 200 if db.execute("SELECT 1 FROM pr_rounds WHERE project=?", (project.id,)).fetchone() else 1000
    for count in (limit, limit // 4):
        if stop.is_set():
            return
        try:
            rows = gh(project.root, ["pr", "list", "--state", "all", "--limit", str(count), "--json",
                                    "number,headRefName,headRefOid,baseRefName,createdAt,mergedAt,closedAt,body,mergeCommit"],
                      time.monotonic() + checks.GH_TIMEOUT)
            break
        except checks.GithubProblem as exc:
            # The shared client uses "unreadable" for its bounded pipes.
            if str(exc) not in ("GitHub answer unreadable", "GitHub timed out"):
                return
        except subprocess.TimeoutExpired:
            pass
        except (OSError, subprocess.SubprocessError):
            return
    else:
        return
    if not isinstance(rows, list):
        return
    for index, row in enumerate(rows):
        if stop.is_set():
            break
        if index and index % 50 == 0:
            db.commit()
        if not isinstance(row, dict):
            continue
        number, branch, opened = row.get("number"), name(row.get("headRefName")), stamp(row.get("createdAt"))
        if type(number) is not int or not branch or opened is None:
            continue
        merged, closed = stamp(row.get("mergedAt")), stamp(row.get("closedAt"))
        previous = db.execute("SELECT * FROM prs WHERE project=? AND number=?", (project.id, number)).fetchone()
        head = name(row.get("headRefOid")).lower()
        merge = row.get("mergeCommit")
        merge = name(merge.get("oid")).lower() if isinstance(merge, dict) else ""
        base_branch = name(row.get("baseRefName"))
        spec = project.stories(checks._spec_paths(row.get("body")))
        commits = set(json.loads(previous["commits"])) if previous else set()
        cached = json.loads(previous["files"]) if previous else None
        files = None
        complete = bool(previous and merged is not None and previous["merged"] == merged and previous["complete"])
        if complete:
            files = cached
        elif SHA.fullmatch(merge):
            commits.add(merge)
            parent = project.git(project.root, "rev-parse", merge + "^1")
            if parent:
                files = project.changed(parent, merge)
                complete = merged is not None and files is not None
                second = project.git(project.root, "rev-parse", merge + "^2")
                if second:
                    history = project.commits(parent, second)
                    complete = complete and history is not None
                    commits.update(history or [])
                if SHA.fullmatch(head) and head not in (merge, second):
                    fork = project.git(project.root, "merge-base", parent, head)
                    history = project.commits(fork, head) if fork else None
                    complete = complete and history is not None
                    commits.update(history or [])
        elif SHA.fullmatch(head) and base_branch:
            for base in ("refs/remotes/origin/" + base_branch, "refs/heads/" + base_branch):
                fork = project.git(project.root, "merge-base", base, head)
                if fork:
                    files = project.changed(fork, head)
                    commits.update(project.commits(fork, head) or [])
                    break
        if SHA.fullmatch(head):
            commits.add(head)
        if files is None:
            files = cached
        stories = spec or files or []
        db.execute("INSERT OR REPLACE INTO prs VALUES (?,?,?,?,?,?,?,?,?,?)",
                   (project.id, number, branch, opened, merged, closed, json.dumps(stories),
                    json.dumps(sorted(commits)), json.dumps(files), int(complete)))
    if not stop.is_set():
        db.execute("INSERT OR IGNORE INTO pr_rounds VALUES (?)", (project.id,))
    db.commit()


def _refresh_branches(db, project, stop):
    last_work = dict(db.execute("SELECT branch,max(end) FROM work WHERE project=? GROUP BY branch", (project.id,)))
    branches = set(last_work)
    branches.update(branch for _, branch, _ in project.live.values())
    pr_ends = defaultdict(list)
    for branch, ended in db.execute("SELECT branch,coalesce(merged,closed) FROM prs WHERE project=?", (project.id,)):
        pr_ends[branch].append(ended)
    for branch in branches - project.main - {""}:
        if stop.is_set():
            return
        ends = pr_ends[branch]
        if ends and (None in ends or last_work.get(branch, 0) <= max(ends)):
            continue
        found = False
        for main in sorted(project.main - {""}):
            for head in ("refs/heads/" + branch, "refs/remotes/origin/" + branch):
                fork = project.git(project.root, "merge-base", "refs/heads/" + main, head)
                if fork:
                    stories = project.changed(fork, head)
                    if stories is not None:
                        for tree, current, _ in project.live.values():
                            if current == branch:
                                dirty = project.git(tree, "diff", "--name-only", fork, "--") or ""
                                untracked = project.git(tree, "ls-files", "--others", "--exclude-standard") or ""
                                stories = sorted(set(stories) | set(project.stories(dirty.splitlines() + untracked.splitlines())))
                        db.execute("INSERT OR REPLACE INTO branches VALUES (?,?,?,0)", (project.id, branch, json.dumps(stories)))
                        found = True
                    break
            else:
                continue
            break
        if ends and not found:
            # A past PR cannot establish a current branch's changed files.
            db.execute("DELETE FROM branches WHERE project=? AND branch=?", (project.id, branch))
    # Save the configured main branch(s) as empty mappings, including custom names.
    for branch in project.main - {""}:
        db.execute("INSERT OR REPLACE INTO branches VALUES (?,?,?,1)", (project.id, branch, "[]"))


def _pr_end(pr):
    return pr["merged"] if pr["merged"] is not None else pr["closed"]


class Attribution:
    def __init__(self, db, project):
        self.prs = [dict(row) for row in db.execute("SELECT * FROM prs WHERE project=? ORDER BY opened, number", (project,))]
        branches = list(db.execute("SELECT branch,stories,is_main FROM branches WHERE project=?", (project,)))
        self.branches = {row[0]: json.loads(row[1]) for row in branches}
        self.main = {"main", "master", ""} | {row[0] for row in branches if row[2]}
        self.by_branch = defaultdict(list)
        self.by_commit = defaultdict(list)
        for pr in self.prs:
            pr["stories"] = json.loads(pr["stories"])
            pr["commits"] = json.loads(pr["commits"])
            self.by_branch[pr["branch"]].append(pr)
            for commit in pr["commits"]:
                self.by_commit[commit.lower()].append(pr)
        self.commit_ids = sorted(self.by_commit)
        self.commit_lengths = {len(commit) for commit in self.commit_ids}

    def story(self, branch, at):
        if branch in self.main:
            return None
        remaining = [pr for pr in self.by_branch[branch] if _pr_end(pr) is None or at < _pr_end(pr)]
        if remaining:
            active = [pr for pr in remaining if pr["opened"] <= at]
            # Before the next PR opens, its story can claim the preceding work.
            candidates = active or [pr for pr in remaining if pr["opened"] == remaining[0]["opened"]]
            stories = {pr["stories"][0] if len(pr["stories"]) == 1 else None for pr in candidates}
            return next(iter(stories)) if len(stories) == 1 else None
        stories = self.branches.get(branch, [])
        return stories[0] if len(stories) == 1 else None

    def pieces(self, branch, start, end):
        boundaries = (point for pr in self.by_branch[branch] for point in (pr["opened"], _pr_end(pr)))
        cuts = [start] + sorted({point for point in boundaries if point is not None and start < point < end}) + [end]
        for left, right in zip(cuts, cuts[1:]):
            yield self.story(branch, left), left, right

    def matching_commits(self, prefix):
        prefix = prefix.lower()
        # All commit IDs are hexadecimal; "g" sorts after any extension.
        left = bisect_left(self.commit_ids, prefix)
        right = bisect_right(self.commit_ids, prefix + "g")
        return self.commit_ids[left:right] + [prefix[:length] for length in self.commit_lengths
                                               if length < len(prefix) and prefix[:length] in self.by_commit]

    def commit(self, prefix):
        if not SHA.fullmatch(prefix):
            return None
        matches = self.matching_commits(prefix)
        # Several pull requests can contain a shared commit; neither that nor
        # an ambiguous short prefix is evidence of a unique destination.
        if len(matches) != 1 or len(self.by_commit[matches[0]]) != 1:
            return None
        pr = self.by_commit[matches[0]][0]
        return pr["stories"][0] if pr["branch"] not in self.main and len(pr["stories"]) == 1 else None


def _keep_sizes(db, project, now, *, agent=None, attribution=None):
    attribution = attribution if attribution is not None else Attribution(db, project.id)
    first = {}
    query = "SELECT branch,start,end FROM work WHERE project=?"
    args = (project.id,)
    if agent is not None:
        query += " AND agent=?"
        args += (agent,)
    for branch, start, end in db.execute(query + " ORDER BY start", args):
        for story, left, _ in attribution.pieces(branch, start, end):
            if story:
                first.setdefault(story, left)
    known = {row[0] for row in db.execute("SELECT story FROM sizes WHERE project=?", (project.id,))}
    if not first.keys() - known:
        return
    try:
        entries = story_sizes.load(project.cfg, project.root)["items"]
    except story_sizes.SizeError:
        entries = {}
    for story in first.keys() - known:
        snapshot = None
        entry = entries.get(story)
        if entry and 0 <= now - first[story] <= 86400 and entry["date"] <= iso(first[story])[:10]:
            snapshot = {field: entry[field] for field in ("effort", "complexity", "risk", "sha256", "date")}
            snapshot["size"] = story_sizes.graph_entry(entry, False)["size"]
        db.execute("INSERT INTO sizes VALUES (?,?,?,?)", (project.id, story, now, json.dumps(snapshot)))


def _read_runs(db, project, home, stop, attribution):
    configured = project.cfg.get("agent_time.test_log", "~/.claude/test-run-log.jsonl")
    path = home / configured[2:] if configured.startswith("~/") else project.root / configured
    if not path.is_file():
        return
    key = project.hash("test-log:" + str(path))
    try:
        stream = path.open("rb")
    except FileNotFoundError:
        return
    with stream, db:
        remote = project.git(project.root, "remote", "get-url", "origin") or ""
        # Handles both slash-separated URLs/paths and scp-style Git remotes.
        repository = re.split(r"[/\\:]", remote.rstrip("/\\"))[-1].casefold().removesuffix(".git")
        aliases = {alias.casefold() for alias in (project.root.name, str(project.root),
                   project.cfg.get("project.name"), project.hub_name, repository) if isinstance(alias, str) and alias}
        # A newly discovered PR or alias can identify previously skipped runs.
        # Replay just this log on changed evidence; the event key deduplicates it.
        match_key = project.hash(json.dumps([sorted(aliases), attribution.commit_ids]))
        resolved = {}
        stat = os.fstat(stream.fileno())
        row = db.execute("SELECT * FROM cursors WHERE project=? AND file=?", (project.id, key)).fetchone()
        same = (row and (row["device"], row["inode"]) == (stat.st_dev, stat.st_ino)
                and stat.st_size >= row["size"] and json.loads(row["state"]).get("matches") == match_key)
        offset = row["offset"] if same else 0
        def checkpoint():
            db.execute("INSERT OR REPLACE INTO cursors VALUES (?,?,?,?,?,?,?)",
                       (project.id, key, stat.st_dev, stat.st_ino, stat.st_size, offset, json.dumps({"matches": match_key})))
            db.commit()

        for offset, line in _lines(stream, offset, stop, stat.st_size):
            if line is None:
                checkpoint()
                continue
            try:
                row = json.loads(line)
            except (ValueError, RecursionError):
                continue
            if not isinstance(row, dict):
                continue
            date, commit = stamp(row.get("date")), row.get("commit")
            if date is None or not isinstance(commit, str) or not SHA.fullmatch(commit):
                continue
            commit = commit.lower()
            label = row.get("project")
            if not (isinstance(label, str) and label.casefold() in aliases) and not attribution.matching_commits(commit):
                continue
            build, test = (row.get(field, 0) for field in ("build_s", "test_s"))
            if not all(type(n) in (int, float) and 0 <= n < float("inf") for n in (build, test)):
                continue
            cause = row.get("void_cause")
            cause = cause.casefold().strip() if isinstance(cause, str) else ""
            if re.search(r"\bdevice\b", cause.replace("_", " ")):
                reason = "device"
            elif cause == "lock" or "queue" in cause:
                reason = "build queue"
            else:
                reason = None
            failed = int(row.get("outcome") in ("fail", "failed", "failure", "compile-error"))
            # The local log is appended after the run. Its duration gives the
            # earliest start supported by the record (queue time is unknown).
            date -= build + test
            if commit not in resolved:
                candidates = project.git(project.root, "rev-parse", "--disambiguate=" + commit)
                matches = [candidate.lower() for candidate in (candidates or "").splitlines() if SHA.fullmatch(candidate)]
                resolved[commit] = None if len(matches) > 1 else matches[0] if matches else commit
            commit = resolved[commit]
            if commit is None:
                continue
            digest = hmac.new(project.salt, line, hashlib.sha256).hexdigest()
            db.execute("INSERT OR IGNORE INTO runs VALUES (?,?,?,?,?,?,?,?)",
                       (project.id, digest, date, commit, build, test, failed, reason))
        checkpoint()


def _read_questions(db, project):
    # The answer ledger has answeredAt, but the question model does not require
    # raisedAt. Use the recorded timestamp, rather than assuming a Git commit
    # date was the time a question was asked.
    ledger, _ = question_answers.read_answers(project.cfg, project.root, strict=False)
    if not ledger:
        return
    asked = question_aging.raised_at_overrides(project.cfg, project.root)
    first_answers = {}
    for answer in ledger["answers"]:
        identity = (answer["questionId"], answer.get("fingerprint"))
        first_answers.setdefault(identity, answer)
    for answer in first_answers.values():
        question = answer["question"]
        start, end = stamp(asked.get(answer["questionId"])), stamp(answer.get("answeredAt"))
        if start is not None and end is not None and start < end:
            db.execute("INSERT OR IGNORE INTO questions VALUES (?,?,?,?)", (project.id, question["story_id"], start, end))


def collect(roots, *, home=None, registry=None, run_git=git, gh=checks._gh, clock=time.time, stop=None, throttle=False,
            on_config_error=None):
    """Collect selected registered roots in a single physical pass over the logs."""
    home = Path.home() if home is None else Path(home)
    registry = hub_registry.registry_path() if registry is None else Path(registry)
    stop = stop if stop is not None else threading.Event()
    hub_names = {project.root.resolve(): project.name for project in hub_registry._read_projects(registry)}
    configs = []
    for root in dict.fromkeys(Path(root).resolve() for root in roots):
        if stop.is_set():
            return False
        hub_name = hub_names.get(root, root.name)
        try:
            cfg = Config.load(root)
        except Exception as exc:
            # Incompatible versions and malformed config are local to this root.
            if on_config_error is not None:
                on_config_error(hub_name, exc)
            continue
        if cfg.get("agent_time.enabled", True):
            configs.append((root, cfg, hub_name))
    if not configs or stop.is_set():
        return False
    folder = _folder(registry)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    lock = folder / "collect.lock"
    fd = os.open(lock, os.O_CREAT | os.O_WRONLY, 0o600)
    try:
        os.chmod(lock, 0o600)
    finally:
        os.close(fd)
    try:
        with exclusive_file_lock(lock, wait=False):
            with store(folder, write=True) as db:
                salt = bytes(db.execute("SELECT salt FROM secret").fetchone()[0])
                day = int(clock() // 86400)
                with db:
                    db.execute("DELETE FROM seen WHERE day<?", (day - REPLAY_DAYS,))
                    projects = [Project(root, db, salt, run_git, cfg, hub_name) for root, cfg, hub_name in configs]
                for project in projects:
                    if stop.is_set():
                        return False
                    with db:
                        _refresh_prs(db, project, gh, stop)
                        if stop.is_set():
                            return False
                        _refresh_branches(db, project, stop)
                        _keep_sizes(db, project, clock())
                attributions = {project.id: Attribution(db, project.id) for project in projects}
                active_files = set()
                for provider, path in _paths(home):
                    if stop.is_set():
                        return False
                    agent = _read_session(db, projects, path, provider, salt, stop, clock, day, attributions, throttle)
                    if agent:
                        active_files.add(agent)
                    if throttle and stop.wait(.001):
                        return False
                for project in projects:
                    if stop.is_set():
                        return False
                    with db:
                        _refresh_branches(db, project, stop)
                        _keep_sizes(db, project, clock())
                        _read_questions(db, project)
                        # Cursors and open call state are needed only for files
                        # that still exist. Historical work survives source
                        # deletion; Claude replay IDs have their own retention.
                        db.executemany("DELETE FROM cursors WHERE project=? AND file=?", (
                            (project.id, row["file"]) for row in db.execute("SELECT file,state FROM cursors WHERE project=?", (project.id,)).fetchall()
                            if row["file"] not in active_files and "at" in json.loads(row["state"])))
                    _read_runs(db, project, home, stop, attributions[project.id])
                return not stop.is_set()
    except BlockingIOError:
        return False


def _union(intervals):
    result = []
    for start, end in sorted(intervals):
        if result and start <= result[-1][1]:
            result[-1] = (result[-1][0], max(end, result[-1][1]))
        else:
            result.append((start, end))
    return result


def _metrics(rows):
    agents, models = defaultdict(list), defaultdict(float)
    for agent, model, start, end in rows:
        agents[agent].append((start, end))
        models[model or "unknown"] += end - start
    edges = []
    for intervals in agents.values():
        for start, end in _union(intervals):
            edges.extend([(start, 1), (end, -1)])
    total = wall = peak = active = 0
    previous = None
    for at, change in sorted(edges):
        if previous is not None:
            total += (at - previous) * active
            if active:
                wall += at - previous
        active += change
        peak = max(peak, active)
        previous = at
    return {"first_work": iso(min((row[2] for row in rows), default=None)), "agent_minutes": total / 60,
            "work_minutes": wall / 60, "peak_agents": peak, "models": {model: seconds / 60 for model, seconds in sorted(models.items())}}


def _waiting(rows, prs, runs, questions):
    result = dict.fromkeys(("question", "device", "build queue", "review", "unknown"), 0.0)
    reviews = [(pr["opened"], _pr_end(pr)) for pr in prs]
    endings = [ended for _, ended in reviews if ended is not None]
    if not rows or not endings:
        return result
    first, last = min(row[2] for row in rows), max(endings)
    if last <= first:
        return result
    cursor = first
    gaps = []
    for start, end in _union((max(first, row[2]), min(last, row[3])) for row in rows if row[2] < last and row[3] > first):
        if start > cursor:
            gaps.append((cursor, start))
        cursor = max(cursor, end)
    if cursor < last:
        gaps.append((cursor, last))
    spans = [(left, right, "question") for left, right in questions]
    spans.extend((opened, ended if ended is not None else last, "review") for opened, ended in reviews)
    for start, end in gaps:
        # A void run labels the gap containing its start. Questions and review
        # windows are split at their actual boundaries within that gap.
        voids = sorted((run["date"], run["reason"]) for run in runs if run["reason"] and start <= run["date"] < end)
        cuts = {start, end}
        for left, right, _ in spans:
            cuts.update(point for point in (left, right) if start < point < end)
        cuts = sorted(cuts)
        for left, right in zip(cuts, cuts[1:]):
            reasons = {reason for a, b, reason in spans if a <= left < b}
            reason = "question" if "question" in reasons else voids[0][1] if voids else "review" if "review" in reasons else "unknown"
            result[reason] += (right - left) / 60
    return result


def show(root, *, registry=None):
    registry = hub_registry.registry_path() if registry is None else Path(registry)
    result = {"stories": {}, "not_tied": {"share": 0.0, "branches": {}, **_metrics([])}}
    with store(_folder(registry)) as db:
        if db is None:
            return result
        salt = bytes(db.execute("SELECT salt FROM secret").fetchone()[0])
        project = _digest(salt, str(Path(root).resolve()))
        attribution = Attribution(db, project)
        stories, untied, prs, runs, questions = (defaultdict(list) for _ in range(5))
        for agent, branch, model, start, end in db.execute("SELECT agent,branch,model,start,end FROM work WHERE project=?", (project,)):
            for story, left, right in attribution.pieces(branch, start, end):
                (stories[story] if story else untied[branch]).append((agent, model, left, right))
        for pr in attribution.prs:
            if pr["branch"] not in attribution.main and len(pr["stories"]) == 1:
                prs[pr["stories"][0]].append(pr)
        for run in db.execute("SELECT * FROM runs WHERE project=?", (project,)):
            story = attribution.commit(run["commit_id"])
            if story:
                runs[story].append(run)
        for story, asked, answered in db.execute("SELECT story,asked,answered FROM questions WHERE project=?", (project,)):
            questions[story].append((asked, answered))
        snapshots = {row["story"]: row for row in db.execute("SELECT * FROM sizes WHERE project=?", (project,))}
        for story in sorted(stories.keys() | prs.keys() | runs.keys()):
            rows = stories[story]
            metrics = _metrics(rows)
            snapshot = snapshots.get(story)
            size = json.loads(snapshot["snapshot"]) if snapshot else None
            if size is not None:
                rated = size.pop("date")
                if rows:
                    first = min(row[2] for row in rows)
                    if snapshot["kept"] - first > 86400 or rated > iso(first)[:10]:
                        size = None
            result["stories"][story] = {**metrics, "size_at_start": size, "size_kept_at": iso(snapshot["kept"]) if snapshot else None,
                "pull_requests": [{"number": pr["number"], "opened": iso(pr["opened"]),
                                   "merged": iso(pr["merged"]), "closed": iso(pr["closed"])} for pr in prs[story]],
                "build_minutes": sum(run["build"] for run in runs[story]) / 60,
                "test_minutes": sum(run["test"] for run in runs[story]) / 60,
                "test_runs": len(runs[story]), "failed_runs": sum(run["failed"] for run in runs[story]),
                "waiting_minutes": _waiting(rows, prs[story], runs[story], questions[story])}
        metrics = _metrics([row for rows in untied.values() for row in rows])
        total = metrics["agent_minutes"] + sum(row["agent_minutes"] for row in result["stories"].values())
        result["not_tied"] = {**metrics, "share": metrics["agent_minutes"] / total if total else 0.0,
                              "branches": {branch: _metrics(rows) for branch, rows in sorted(untied.items())}}
    return result


def command(args):
    try:
        registered = hub_registry.load()
        root = Path(args.root or ".").resolve()
        if not getattr(args, "all", False):
            match = next((project for project in registered if root == project.root.resolve()), None)
            if match is None:
                checkout = git(root, "rev-parse", "--show-toplevel")
                if checkout:
                    root = Path(checkout).resolve()
                match = next((project for project in registered if any(root == tree for tree, _ in
                    _worktree_rows(git(project.root, "worktree", "list", "--porcelain")))), None)
            if match is not None:
                root = match.root.resolve()
            elif args.agent_time_action == "collect":
                raise ValueError("register the project with the hub before collecting")
        if args.agent_time_action == "collect":
            collect([project.root for project in registered] if args.all else [root],
                    on_config_error=lambda name, exc: print(f"agent-time: skipping {name}: {exc}"))
        else:
            report = show(root)
            if args.json:
                print(json.dumps(report, indent=2))
            else:
                for story, row in report["stories"].items():
                    print(f"{story}: {row['agent_minutes']:.1f} agent min, {row['work_minutes']:.1f} work min, {row['peak_agents']} at once")
                    print(json.dumps({key: value for key, value in row.items() if key not in ('agent_minutes', 'work_minutes', 'peak_agents')}, indent=2))
                row = report["not_tied"]
                print(f"not tied to a story: {row['agent_minutes']:.1f} agent min ({row['share']:.1%})")
                for branch, metrics in row["branches"].items():
                    print(f"  {branch or '(unknown branch)'}: {metrics['agent_minutes']:.1f} agent min")
        return 0
    except (OSError, ValueError, ConfigError, sqlite3.Error, hub_registry.HubError) as exc:
        print(f"agent-time: {exc}")
        return 1
