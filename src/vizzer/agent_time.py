"""Local, incremental accounting of agent work. Conversation data is transient."""
from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timezone
import fnmatch
from functools import lru_cache
from itertools import groupby
import hashlib
from heapq import merge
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
CLAUDE_PLACE, CODEX_PLACE, CREATED_PLACE, LIVE_PLACE = range(1, 5)
BEFORE_RECORDS = -1e30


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


def _repository(address):
    if not isinstance(address, str):
        return ""
    address = address.rstrip("/")
    match = re.fullmatch(r"(?:(?:https?|ssh)://(?:[^/@]+@)?([^/]+)/|(?:[^/@:]+@)?([^/:]+):)"
                         r"((?:[A-Za-z0-9_.-]+/)+[A-Za-z0-9_.-]+)", address, re.I)
    if match:
        host, path = (match[1] or match[2]).casefold(), match[3].casefold().removesuffix(".git")
        if all(part not in ("", ".", "..") for part in path.split("/")):
            return host + "/" + path
    # Local clones can have an absolute filesystem origin as well.
    if address.startswith("file:///"):
        address = address[7:]
    return os.path.normpath(address) if address.startswith("/") else ""


def _branch(value):
    value = name(value)
    if (not value or value in ("HEAD", "@") or SHA.fullmatch(value) or ":" in value
            or ".." in value or value.startswith("-") or value.endswith(".")
            or any(not part or part.startswith(".") or part.endswith(".lock") for part in value.split("/"))):
        return ""
    return value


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
                CREATE TABLE places (project TEXT, tree TEXT, at REAL, kind INTEGER, branch TEXT, day INTEGER,
                    PRIMARY KEY (project, tree, at, kind, branch)) WITHOUT ROWID;
                CREATE INDEX places_kind ON places (project, kind, tree);
                CREATE TABLE place_branches (project TEXT, branch TEXT, PRIMARY KEY (project, branch));
                CREATE TABLE links (project TEXT, source TEXT, target TEXT, at REAL, branch TEXT, ref INTEGER, day INTEGER,
                    PRIMARY KEY (project, at, target, source, branch, ref)) WITHOUT ROWID;
                CREATE TABLE dirty_places (project TEXT PRIMARY KEY);
                CREATE TABLE locations (project TEXT, place TEXT, chains TEXT, known INTEGER NOT NULL,
                    PRIMARY KEY (project, place)) WITHOUT ROWID;
                CREATE INDEX locations_known ON locations (project, known, place);
                CREATE TABLE cursors (project TEXT, file TEXT, device INTEGER, inode INTEGER,
                    size INTEGER, offset INTEGER, state TEXT, PRIMARY KEY (project, file));
                -- Claude replay: about 16 bytes per occupied leaf entry today
                -- (8-byte ID, 2-byte UTC day, ~6 bytes SQLite cell overhead).
                -- No second index.
                CREATE TABLE seen (event INTEGER PRIMARY KEY, day INTEGER NOT NULL) WITHOUT ROWID;
                CREATE TABLE work (project TEXT, agent TEXT, branch TEXT, model TEXT,
                    start REAL, end REAL, place TEXT NOT NULL DEFAULT '', day INTEGER NOT NULL DEFAULT 0,
                    tree TEXT NOT NULL DEFAULT '', PRIMARY KEY (project, agent, branch, model, start, place, tree));
                CREATE INDEX work_end ON work (project, agent, end);
                CREATE INDEX work_by_place ON work (project, place, day) WHERE place<>'';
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
            tree = Path(rows[0][len("worktree "):]).resolve()
            if any(line.startswith("prunable") for line in rows) and tree.exists():
                continue
            yield tree, name(branch)


def _matches_glob(path, pattern):
    if not pattern:
        return not path
    if pattern[0] == "**":
        return _matches_glob(path, pattern[1:]) or bool(path and _matches_glob(path[1:], pattern))
    return bool(path and fnmatch.fnmatchcase(path[0], pattern[0]) and _matches_glob(path[1:], pattern[1:]))


def _checkout(root, run_git, salt, cache, wanted=None):
    if root not in cache:
        address = run_git(root, "remote", "get-url", "origin") or ""
        repository = _repository(address)
        identity = _digest(salt, repository) if repository else ""
        cache[root] = (identity, address, None)
    identity, address, rows = cache[root]
    if rows is None and (wanted is None or (identity and identity == wanted)):
        rows = list(_worktree_rows(run_git(root, "worktree", "list", "--porcelain")))
        info = (identity, address, rows)
        cache[root] = info
        for tree, _ in rows:
            cache[tree] = info
    return cache[root]


def _deferred(chains, foreign=""):
    return json.dumps([foreign, chains], separators=(",", ":"))


@lru_cache(maxsize=4096)
def _chains(tree):
    return json.loads(tree)[1] if tree.startswith("[") else [[tree]]


class Project:
    def __init__(self, root, db, salt, run_git, cfg, hub_name="", *, checkouts=None, home=None):
        self.root = root.resolve()
        self.cfg = cfg
        self.hub_name = hub_name
        self.git = run_git
        self.salt = salt
        self.db = db
        self.home = Path.home() if home is None else home
        self.id = self.hash(str(self.root))
        self.checkouts = {} if checkouts is None else checkouts
        self.repository, self.remote, rows = _checkout(self.root, run_git, salt, self.checkouts)
        self.live = {}
        self.foreign = set()
        self.known = {row[0] for row in db.execute("SELECT tree FROM trees WHERE project=?", (self.id,))}
        self.dirty = bool(db.execute("SELECT 1 FROM dirty_places WHERE project=?", (self.id,)).fetchone())
        self.branch_names = set()
        self.resolved = lru_cache(maxsize=4096)(self._resolved)
        self.canonical_chain = lru_cache(maxsize=4096)(self._canonical_chain)
        self.path_chain = lru_cache(maxsize=4096)(self._path_chain)
        self.tree = lru_cache(maxsize=4096)(self._tree)
        self.location = lru_cache(maxsize=4096)(self._location)
        self.missing = lru_cache(maxsize=4096)(lambda path: not Path(path).exists())
        self._register_trees(rows)
        self._read_branch_names(self.root)
        remote = run_git(self.root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD") or ""
        self.main = {"main", "master", cfg.get("autosync.branch", "main"), remote.removeprefix("origin/")}

    def _changed_places(self):
        if not self.dirty:
            self.db.execute("INSERT OR IGNORE INTO dirty_places VALUES (?)", (self.id,))
            self.dirty = True

    def learn(self, tree, at, branch, kind, day=0):
        if self.db.execute("INSERT OR IGNORE INTO places VALUES (?,?,?,?,?,?)",
                           (self.id, tree, at, kind, _branch(branch), day)).rowcount:
            self._changed_places()

    def link(self, source, target, at, branch, ref, day):
        if source and self.db.execute("INSERT OR IGNORE INTO links VALUES (?,?,?,?,?,?,?)",
                                      (self.id, source, target, at, branch, ref, day)).rowcount:
            self._changed_places()

    def _location(self, chains):
        key = self.hash(chains)
        if self.db.execute("INSERT OR IGNORE INTO locations VALUES (?,?,?,0)", (self.id, key, chains)).rowcount:
            self._changed_places()
        return key

    def _register_trees(self, rows):
        for tree, branch in rows:
            key = self.path_chain(str(tree))[0]
            if key in self.live:
                continue
            history = []
            created = None
            output = self.git(tree, "reflog", "show", "--date=iso-strict", "--format=%gD%x00%gs", "HEAD")
            for line in (output or "").splitlines():
                match = re.search(r"@\{([^}]+)\}\x00checkout: moving from (\S+) to (\S+)$", line)
                if match and stamp(match[1]) is not None:
                    history.append((stamp(match[1]), name(match[2]), name(match[3])))
                birth = re.search(r"@\{([^}]+)\}\x00(?:clone: |commit \(initial\): |reset: moving to HEAD$)", line)
                if birth and stamp(birth[1]) is not None:
                    created = stamp(birth[1])
            # Git emits newest first, including checkouts sharing a timestamp.
            history = sorted(reversed(history), key=lambda entry: entry[0])
            self.live[key] = (tree, branch, history)
            self.branch_names.update([branch] + [ref for _, before, after in history for ref in (before, after)])
            self.known.add(key)
            self.db.execute("INSERT OR IGNORE INTO trees VALUES (?,?)", (self.id, key))
            self.learn(key, BEFORE_RECORDS, history[0][1] if history else branch, LIVE_PLACE)
            if created is not None:
                self.learn(key, created, history[0][1] if history else branch, LIVE_PLACE)
            # The last checkout in a single Git timestamp is authoritative.
            for at, selected in {when: after for when, _, after in history}.items():
                self.learn(key, at, selected, LIVE_PLACE)

    def _read_branch_names(self, root):
        refs = self.git(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin") or ""
        for ref in refs.splitlines():
            branch = ref.removeprefix("refs/heads/").removeprefix("refs/remotes/origin/")
            if _branch(branch):
                self.branch_names.add(branch)
                if self.db.execute("INSERT OR IGNORE INTO branches VALUES (?,?,?,0)", (self.id, branch, "[]")).rowcount:
                    self._changed_places()

    def hash(self, value):
        return _digest(self.salt, value)

    @staticmethod
    def _resolved(path):
        if not isinstance(path, str) or not path or not Path(path).is_absolute():
            return None
        try:
            return Path(path).resolve()
        except (OSError, RuntimeError, ValueError):
            return None

    def _path_chain(self, path):
        candidate = self.resolved(path)
        if candidate is None:
            return ()
        return self.canonical_chain(candidate)

    def _canonical_chain(self, path):
        if path == path.parent:
            return (self.hash("path:" + path.anchor),)
        parent = self.canonical_chain(path.parent)
        return (self.hash("path:" + parent[0] + "/" + path.name), *parent)

    def relative_chain(self, path, base):
        # Parent-derived hashes also let a resumed cursor name a relative path
        # without recovering its private working directory.
        chain = list(base)
        path = Path(path)
        for part in path.parts:
            if part == path.anchor:
                chain = [self.hash("path:" + part)]
            elif part == "..":
                if len(chain) > 1:
                    chain.pop(0)
            elif part != "." and chain:
                chain.insert(0, self.hash("path:" + chain[0] + "/" + part))
        return tuple(chain)

    def tree_from_chain(self, chain, excluded=""):
        for index, key in enumerate(chain):
            if key in self.live:
                return key
            if key == excluded or key in self.foreign:
                return ""
            if key in self.known:
                return _deferred([chain[:index + 1]])
        return _deferred([chain]) if chain else ""

    def _tree(self, path, folder=False):
        candidate = self.resolved(path)
        if candidate is None:
            return ""
        chain = self.path_chain(path)
        def live_tree(index, key):
            if index and folder and self.missing(str(candidate)):
                return _deferred([chain[:index]])
            if index and not folder and self.missing(str(candidate.parent)):
                return _deferred([chain[:index + 1]])
            return key
        for index, (parent, key) in enumerate(zip((candidate, *candidate.parents), chain)):
            if key in self.live:
                return live_tree(index, key)
            if (parent / ".git").exists():
                repository, _, rows = _checkout(parent, self.git, self.salt, self.checkouts, self.repository)
                if repository and repository == self.repository:
                    self._register_trees(rows)
                    if key in self.live:
                        self._read_branch_names(parent)
                        return live_tree(index, key)
                self.foreign.add(key)
                return ""
            # A known, deleted nested tree still identifies its own location.
            if key in self.known:
                return _deferred([chain[:index + 1]])
        return _deferred([chain])

    def branch(self, tree, at, fallback, *, recorded=False):
        if tree not in self.live:
            return _branch(fallback)
        _, current, history = self.live[tree]
        if history:
            index = bisect_right(history, (at, "\U0010ffff"))
            selected = history[index - 1][2] if index else (_branch(fallback) if recorded else "") or history[0][1]
            return _branch(selected) or _branch(fallback)
        return (_branch(fallback) if recorded else current) or current or _branch(fallback)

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


class Places:
    """Resolve hashed ancestry against observations at the time work happened."""

    def __init__(self, db, project):
        self.db, self.project = db, project
        self.history = lru_cache(maxsize=1024)(self._history)
        self.decode = lru_cache(maxsize=4096)(json.loads)
        self.overrides = lru_cache(maxsize=1024)(self._overrides)

    def _observations(self, tree, minimum, condition="", arguments=(), *, tail=""):
        query = """SELECT at,CASE WHEN min(branch)=max(branch) THEN min(branch) ELSE '' END
            FROM places WHERE project=? AND tree=? AND kind>=? AND
            (kind<>? OR branch IN (SELECT branch FROM place_branches WHERE project=?))"""
        return self.db.execute(query + condition + " GROUP BY at ORDER BY at " + tail,
                               (self.project, tree, minimum, CLAUDE_PLACE, self.project, *arguments))

    def _history(self, tree, minimum):
        # Large histories are streamed from SQLite instead of growing with a log file.
        history = [tuple(row) for row in self._observations(tree, minimum, tail="LIMIT 257")]
        return history if len(history) <= 256 else None

    def _keys(self, place):
        foreign, chains = self.decode(place)
        return [[(tree, CREATED_PLACE if foreign in chain else CLAUDE_PLACE) for tree in chain]
                for chain in chains]

    def _latest(self, key, at):
        history = self.history(*key)
        if history is None:
            row = self._observations(*key, " AND at<=?", (at,), tail="DESC LIMIT 1").fetchone()
            return tuple(row) if row is not None else None
        index = bisect_right(history, (at, "\U0010ffff"))
        return history[index - 1] if index else None

    def _changes(self, key, start, end):
        history = self.history(*key)
        if history is None:
            rows = self._observations(*key, " AND at>? AND at<?", (start, end))
        else:
            rows = history[bisect_right(history, (start, "\U0010ffff")):bisect_left(history, (end,))]
        for at, branch in rows:
            yield at, key, branch

    @staticmethod
    def _at(chains, latest):
        destinations = set()
        for chain in chains:
            observations = []
            for key in chain:
                if latest[key] is not None:
                    when, branch = latest[key]
                    observations.append((when, key[0], branch))
            if not observations:
                return None
            newest = max(when for when, _, _ in observations)
            choices = [(tree, branch) for when, tree, branch in observations if when == newest]
            branches = {branch for _, branch in choices}
            destinations.add((choices[0][0], next(iter(branches)) if len(branches) == 1 else ""))
        if len(destinations) == 1:
            return next(iter(destinations))
        branches = {branch for _, branch in destinations}
        return ("", next(iter(branches)) if len(branches) == 1 else "") if destinations else None

    def at(self, place, at):
        if not place.startswith("["):
            return (place, "") if place else None
        chains = self._keys(place)
        return self._at(chains, {key: self._latest(key, at) for chain in chains for key in chain})

    def known(self, place):
        return all(any(self.history(*key) != [] for key in chain) for chain in self._keys(place))

    def intervals(self, place, start, end):
        chains = self._keys(place)
        keys = {key for chain in chains for key in chain}
        latest = {key: self._latest(key, start) for key in keys}
        destination = self._at(chains, latest)
        branch = destination[1] if destination is not None else None
        changes = merge(*(self._changes(key, start, end) for key in keys), key=lambda row: row[0])
        for at, group in groupby(changes, key=lambda row: row[0]):
            for _, key, selected in group:
                latest[key] = (at, selected)
            destination = self._at(chains, latest)
            selected = destination[1] if destination is not None else None
            if selected != branch:
                yield branch, start, at
                start, branch = at, selected
        yield branch, start, end

    def _overrides(self, tree):
        # A live tree may have been created at the same path as an older tree.
        # A known checkout in its reflog returns control to the live branch.
        rows = self.db.execute("""SELECT at,min(kind),max(kind),min(branch),max(branch) FROM places
            WHERE project=? AND tree=? AND kind>=? GROUP BY at ORDER BY at""", (self.project, tree, CREATED_PLACE))
        times, branches = [], []
        for at, low, high, first, last in rows:
            times.append(at)
            branches.append(None if low == LIVE_PLACE else "" if first != last else first if high == CREATED_PLACE else None)
        return times, branches

    def live_intervals(self, tree, branch, start, end):
        times, branches = self.overrides(tree)
        index = bisect_right(times, start)
        selected = branches[index - 1] if index else None
        for cut, override in zip(times[index:bisect_left(times, end)], branches[index:]):
            yield branch if selected is None else selected, start, cut
            start, selected = cut, override
        yield branch if selected is None else selected, start, end


def _guard(tree, foreign):
    if tree.startswith("[") and foreign:
        return _deferred(_chains(tree), foreign)
    return tree


def _resolve_links(db, project, day, stop):
    if not project.dirty:
        places = Places(db, project.id)
        for row in db.execute("SELECT * FROM links WHERE project=? AND day<?", (project.id, day - REPLAY_DAYS)):
            if stop.is_set():
                return False
            if places.at(row["source"], row["at"]) is None:
                _delete_link(db, row)
        return True
    db.execute("DELETE FROM places WHERE project=? AND kind=?", (project.id, CREATED_PLACE))
    places = Places(db, project.id)
    rows = db.execute("SELECT * FROM links WHERE project=? ORDER BY at", (project.id,))
    for at, group in groupby(rows, key=lambda row: row["at"]):
        if stop.is_set():
            return False
        pending = list(group)
        # A command can create a tree and immediately run another command there.
        while pending:
            remaining = []
            for row in pending:
                if places.at(row["source"], at) is None:
                    remaining.append(row)
                    continue
                branch = row["branch"]
                if row["ref"] and branch not in project.branch_names:
                    branch = ""
                if db.execute("INSERT OR IGNORE INTO places VALUES (?,?,?,?,?,?)",
                              (project.id, row["target"], at, CREATED_PLACE, branch, row["day"])).rowcount:
                    places.history.cache_clear()
            if len(remaining) == len(pending):
                for row in remaining:
                    if row["day"] < day - REPLAY_DAYS:
                        _delete_link(db, row)
                break
            pending = remaining
    for key, chains, known in db.execute("SELECT place,chains,known FROM locations WHERE project=?", (project.id,)):
        if stop.is_set():
            return False
        recognized = places.known(chains)
        if recognized != bool(known):
            db.execute("UPDATE locations SET known=? WHERE project=? AND place=?", (recognized, project.id, key))
    db.execute("DELETE FROM dirty_places WHERE project=?", (project.id,))
    project.dirty = False
    return True


def _delete_link(db, row):
    db.execute("DELETE FROM links WHERE project=? AND at=? AND target=? AND source=? AND branch=? AND ref=?",
               (row["project"], row["at"], row["target"], row["source"], row["branch"], row["ref"]))


def _located_rows(db, project, agent=None):
    query = """SELECT agent,branch,model,start,end,chains FROM locations JOIN work USING (project,place)
        WHERE locations.project=? AND locations.known=1 AND work.place<>''"""
    args = (project,)
    if agent is not None:
        query += " AND agent=?"
        args += (agent,)
    return db.execute(query, args)


def _work_rows(db, project, agent=None, *, direct_only=False):
    query = "SELECT agent,branch,model,start,end,tree FROM work WHERE project=? AND place=''"
    args = (project,)
    if agent is not None:
        query += " AND agent=?"
        args += (agent,)
    places = Places(db, project)
    created = {row[0] for row in db.execute("SELECT DISTINCT tree FROM places WHERE project=? AND kind=?", (project, CREATED_PLACE))}
    for agent_id, branch, model, start, end, tree in db.execute(query, args):
        if tree in created:
            for selected, left, right in places.live_intervals(tree, branch, start, end):
                yield agent_id, selected, model, left, right
        else:
            yield agent_id, branch, model, start, end
    if direct_only:
        return
    for agent, _, model, start, end, chains in _located_rows(db, project, agent):
        for resolved, left, right in places.intervals(chains, start, end):
            if resolved is not None:
                yield agent, resolved, model, left, right


def _expire_unknown_work(db, project, day, stop):
    cutoff = day - REPLAY_DAYS
    db.execute("""DELETE FROM work WHERE project=? AND place<>'' AND day<? AND place IN
        (SELECT place FROM locations WHERE project=? AND known=0)""", (project, cutoff, project))
    places = Places(db, project)
    after = 0
    while not stop.is_set():
        rows = db.execute("""SELECT work.rowid AS id,start,end,chains FROM work JOIN locations USING (project,place)
            WHERE work.project=? AND work.place<>'' AND work.day<? AND locations.known=1 AND work.rowid>?
            ORDER BY work.rowid LIMIT 256""", (project, cutoff, after)).fetchall()
        if not rows:
            break
        after = rows[-1]["id"]
        for row in rows:
            # Membership can start partway through an interval, but it cannot
            # disappear from the observations after it has been established.
            first = next((left for branch, left, _ in places.intervals(row["chains"], row["start"], row["end"])
                          if branch is not None), None)
            if first is None:
                db.execute("DELETE FROM work WHERE rowid=?", (row["id"],))
            elif first > row["start"]:
                db.execute("UPDATE work SET start=? WHERE rowid=?", (first, row["id"]))
    if stop.is_set():
        return False
    db.execute("""DELETE FROM locations WHERE project=? AND NOT EXISTS
        (SELECT 1 FROM work WHERE work.project=locations.project AND work.place=locations.place AND work.place<>'')""", (project,))
    return True


def _fresh_state():
    return {"at": None, "start": None, "cwd": "", "cwd_tree": "", "record_branch": "",
            "cwd_depth": 0, "cwd_chain": [], "cwd_excluded": "", "tree": "", "branch": "", "model": "", "commands": {}}


def _place(project, state, cwd, branch, at, paths):
    # A file edit overrides a session's launch directory until a new place is
    # observed. Persist only hashes and branch/model names, never file paths.
    if isinstance(cwd, str) and cwd:
        state["_cwd_path"] = cwd  # memory only, stripped before the cursor write
        key = project.hash(cwd)
        observed = project.tree(cwd, True)
        chain = project.path_chain(cwd)
        state["cwd_excluded"] = next((key for key in chain if key in project.foreign), "") if not observed else ""
        if (key != state["cwd"] or observed != state["cwd_tree"]
                or (branch and branch != state["record_branch"])):
            if key != state["cwd"]:
                state["record_branch"] = ""
            state["cwd"] = key
            state["cwd_tree"] = observed
            state["cwd_chain"] = chain
            if isinstance(branch, str) and branch:
                state["record_branch"] = _branch(branch)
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
                elif state["cwd_chain"]:
                    trees.add(project.tree_from_chain(project.relative_chain(path, state["cwd_chain"]), state["cwd_excluded"]))
                    continue
                else:
                    continue
            trees.add(project.tree(path))
        if trees:
            if len(trees) == 1:
                state["tree"] = next(iter(trees))
            elif "" in trees:
                state["tree"] = ""
            else:
                state["tree"] = _deferred([chain for tree in sorted(trees) for chain in _chains(tree)])
            state["branch"] = project.branch(state["tree"], at, state["record_branch"], recorded=state["tree"] == state["cwd_tree"])
    elif state["tree"]:
        recorded = state["tree"] == state["cwd_tree"]
        fallback = state["record_branch"] if recorded else state["branch"]
        state["branch"] = project.branch(state["tree"], at, fallback or state["branch"], recorded=recorded)


def _leading_cd(command):
    if isinstance(command, str):
        match = re.match(r"""^\s*cd[ \t]+((?:'[^']*'|"[^"]*"|\\[^\n]|[^\s;&|'"\\])+)[ \t]*(?:&&|;|\n)""", command)
        if match and not any(char in match[1] for char in "$`*?[]{}"):
            try:
                directory, = shlex.split(match[1])
                return directory
            except ValueError:
                pass


def _command_dir(command, workdir=None):
    directory = _leading_cd(command)
    if directory and "~" not in directory and Path(directory).is_absolute():
        return directory
    return workdir if isinstance(workdir, str) and Path(workdir).is_absolute() else None


SHELL_WORD = re.compile(r"""#[^\n]*|(?:'[^']*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\\[^\n]|[^\s;&|()'"`\\])+|&&|[;&|()\n]|[^\S\n]+""")


def _command_words(command):
    # Keep quoted separators inside their words; no shell is invoked.
    if not isinstance(command, str) or "<<" in command:
        return
    words, position, allowed, depth = [], 0, True, 0
    for match in SHELL_WORD.finditer(command):
        if match.start() != position:
            return
        position = match.end()
        token = match[0]
        if token == "(":
            depth += 1
            allowed, words = False, []
        elif token == ")":
            depth = max(0, depth - 1)
        if depth or token in ("(", ")"):
            continue
        if token in ("&&", ";", "\n", "|", "&", "(", ")"):
            if allowed and token in ("&&", ";", "\n") and words:
                yield words
            allowed, words = token in ("&&", ";", "\n"), []
        elif not token.isspace() and not token.startswith("#"):
            try:
                words.extend(shlex.split(token))
            except ValueError:
                return
    if allowed and position == len(command) and words:
        yield words


def _literal(value, *, home=None):
    if not value or any(char in value for char in "$`*?[]{}\n\r"):
        return None
    if value.startswith("~/") and home is not None:
        value = str(home / value[2:])
    return value if "~" not in value else None


def _absolute(value, base, home):
    value = _literal(value, home=home)
    if value is None or (not Path(value).is_absolute() and base is None):
        return None
    return str(Path(base or "/") / value)


def _literal_location(project, value, base, chain):
    value = _literal(value, home=project.home)
    if value is None:
        return None, ()
    path = _absolute(value, base, project.home)
    if path is not None:
        return path, project.path_chain(path)
    return None, project.relative_chain(value, chain)


def _worktree_add(words):
    branch, detached, paths = None, False, []
    index = 0
    while index < len(words):
        word = words[index]
        index += 1
        if word == "--":
            paths.extend(words[index:])
            break
        if word in ("-b", "-B", "--reason"):
            if index == len(words):
                return None
            if word != "--reason":
                branch = _literal(words[index])
                if not _branch(branch):
                    return None
            index += 1
        elif word == "--detach":
            detached = True
        elif word in ("-f", "--force", "-q", "--quiet", "--checkout", "--no-checkout", "--lock",
                      "--guess-remote", "--no-guess-remote", "--track", "--no-track"):
            continue
        elif word.startswith("-"):
            return None
        else:
            paths.append(word)
    if not 1 <= len(paths) <= 2 or _literal(paths[0], home=Path("/")) is None:
        return None
    if len(paths) == 2 and _literal(paths[1]) is None:
        return None
    inferred = False
    if branch is None and len(paths) == 2:
        ref = paths[1]
        branch = ref.removeprefix("refs/heads/")
        inferred = not ref.startswith("refs/heads/")
    return paths[0], "" if detached else _branch(branch), inferred and not detached


def _learn_worktrees(project, command, workdir, state, at, day):
    if not isinstance(command, str) or "worktree" not in command or "add" not in command:
        return
    base = workdir or state.get("_cwd_path")
    if base is None and state["cwd_tree"] in project.live and state["cwd_depth"] == 0:
        base = str(project.live[state["cwd_tree"]][0])
    chain = project.path_chain(base) if base else state["cwd_chain"]
    source = project.tree(base, True) if base else state["cwd_tree"]
    for words in _command_words(command):
        if len(words) == 2 and words[0] == "cd":
            base, chain = _literal_location(project, words[1], base, chain)
            source = project.tree(base, True) if base else project.tree_from_chain(chain, state["cwd_excluded"])
            continue
        if words[0] != "git":
            continue
        directory, from_chain, from_tree = base, chain, source
        words = words[1:]
        if len(words) >= 2 and words[0] == "-C":
            directory, from_chain = _literal_location(project, words[1], base, chain)
            from_tree = project.tree(directory, True) if directory else project.tree_from_chain(from_chain, state["cwd_excluded"])
            words = words[2:]
        if words[:2] != ["worktree", "add"] or not from_tree:
            continue
        added = _worktree_add(words[2:])
        if added is None:
            continue
        path, branch, inferred = added
        _, target = _literal_location(project, path, directory, from_chain)
        if target:
            project.link(_guard(from_tree, state.get("foreign_tree", "")), target[0], at, branch, inferred, day)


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
                executable = item.get("name") not in ("Agent", "Task")
                running = executable and not _delegates(command)
                workdir = args.get("workdir")
                starts.append((item.get("id"), running, command, workdir, executable))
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
            executable = tool not in ("request_user_input", "request_user_input_async", "wait", "wait_agent",
                                      "spawn_agent", "await_agent")
            running = executable and not _delegates(command)
            starts.append((payload.get("call_id"), running, command,
                           args.get("workdir") if isinstance(args, dict) else None, executable))
        elif action in ("custom_tool_call_output", "function_call_output"):
            ends.append(payload.get("call_id"))
        elif action == "message" and payload.get("role") == "user":
            person = True
    return None, None, None, paths, starts, ends, person


def _add_work(db, project, agent, branch, model, start, end, *, place="", day=0, tree=""):
    if end <= start:
        return
    # If a replaced file introduces different metadata for already-accounted
    # time, preserve the recorded attribution and count only new time.
    conflicts = list(db.execute("SELECT start,end FROM work INDEXED BY work_end WHERE project=? AND agent=? AND (branch<>? OR model<>? OR place<>? OR day<>? OR tree<>?) AND end>? AND start<? ORDER BY start",
                                (project, agent, branch, model, place, day, tree, start, end)))
    cursor = start
    for left, right in conflicts:
        if cursor < left:
            _merge_work(db, project, agent, branch, model, cursor, min(left, end), place, day, tree)
        cursor = max(cursor, right)
    if cursor < end:
        _merge_work(db, project, agent, branch, model, cursor, end, place, day, tree)


def _merge_work(db, project, agent, branch, model, start, end, place, day, tree):
    args = (project, agent, branch, model, place, day, tree)
    touching = db.execute("SELECT min(start), max(end) FROM work INDEXED BY work_end WHERE project=? AND agent=? AND branch=? AND model=? AND place=? AND day=? AND tree=? AND end>=? AND start<=?",
                          (*args, start, end)).fetchone()
    if touching[0] is not None:
        db.execute("DELETE FROM work INDEXED BY work_end WHERE project=? AND agent=? AND branch=? AND model=? AND place=? AND day=? AND tree=? AND end>=? AND start<=?", (*args, start, end))
        start, end = min(start, touching[0]), max(end, touching[1])
    db.execute("INSERT INTO work VALUES (?,?,?,?,?,?,?,?,?)", (project, agent, branch, model, start, end, place, day, tree))


def _flush_located(db, project, agent, state):
    pending = state.pop("_pending", None)
    if pending is not None:
        place, model, start, end, day = pending
        _add_work(db, project.id, agent, "", model, start, end, place=place, day=day)


def _defer_work(db, project, agent, state, place, model, start, end, day):
    place = project.location(place)
    pending = state.get("_pending")
    if pending is not None and pending[:2] == (place, model) and pending[3:] == (start, day):
        state["_pending"] = (place, model, pending[2], end, day)
    else:
        _flush_located(db, project, agent, state)
        state["_pending"] = (place, model, start, end, day)


def _event(db, project, agent, provider, row, state, day):
    at = stamp(row.get("timestamp"))
    if at is None:
        return
    previous = state["at"]
    metadata = provider == "codex" and state["start"] is None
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
    repository = ""
    has_address = False
    if metadata:
        payload = row.get("payload")
        info = payload.get("git") if isinstance(payload, dict) else None
        raw_address = info.get("repository_url") if isinstance(info, dict) else None
        has_address = isinstance(raw_address, str) and bool(raw_address.strip())
        address = _repository(raw_address)
        repository = project.hash(address) if address else ""
        if has_address and (not repository or repository != project.repository):
            branch = None
    _place(project, state, cwd, branch, at, paths)
    cwd_tree = state["cwd_tree"]
    if metadata and cwd_tree.startswith("["):
        key = _chains(cwd_tree)[0][0]
        if repository and repository == project.repository:
            project.learn(key, at, branch, CODEX_PLACE)
        elif has_address:
            state["foreign_tree"] = key
    elif provider == "claude" and cwd_tree.startswith("[") and isinstance(cwd, str) and cwd:
        if _branch(branch) and branch not in project.main and project.missing(cwd):
            project.learn(_chains(cwd_tree)[0][0], at, branch, CLAUDE_PLACE, day)
    if name(model):
        state["model"] = model
    # The edit identifies the place of this piece of work, even if the agent
    # started elsewhere. Otherwise use the location at the start of the gap.
    edits = any(isinstance(path, str) and path for path in paths)
    opened = {}
    for call, running, command, workdir, executable in starts:
        workdir = workdir if isinstance(workdir, str) and Path(workdir).is_absolute() else None
        if executable:
            _learn_worktrees(project, command, workdir, state, at, day)
        leading = _leading_cd(command)
        tree = None
        if leading:
            base = workdir or state.get("_cwd_path")
            chain = project.path_chain(base) if base else state["cwd_chain"]
            raw, chain = _literal_location(project, leading, base, chain)
            if chain:
                tree = project.tree(raw, True) if raw else project.tree_from_chain(chain, state["cwd_excluded"])
        if tree is None and workdir:
            tree = project.tree(workdir, True)
        if not isinstance(call, str) or not (running or tree is not None):
            continue
        place = None
        if tree is not None:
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
        model = prior["model"] or state["model"]
        if location["tree"] not in project.live:
            tree = location["tree"]
            place = _guard(tree if tree.startswith("[") else _deferred([[tree]]), state.get("foreign_tree", ""))
            _defer_work(db, project, agent, state, place, model, previous, end, day)
        else:
            _flush_located(db, project, agent, state)
            for interval_branch, left, right in project.branch_intervals(location, previous, end):
                _add_work(db, project.id, agent, interval_branch, model, left, right, tree=location["tree"])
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
                if provider == "codex" and isinstance(payload.get("cwd"), str) and project.hash(payload["cwd"]) == state["cwd"]:
                    state["_cwd_path"] = payload["cwd"]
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
                _flush_located(db, project, agent, state)
                state["partial"] = partial and offset < stat.st_size
                saved = {key: value for key, value in state.items() if key != "_cwd_path"}
                db.execute("INSERT OR REPLACE INTO cursors VALUES (?,?,?,?,?,?,?)",
                           (project.id, agent, stat.st_dev, stat.st_ino, stat.st_size, offset, json.dumps(saved)))
                _keep_sizes(db, project, clock(), agent=agent, attribution=attributions[project.id], direct_only=True)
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
        if previous is None or previous["branch"] != branch:
            project._changed_places()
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
    last_work = dict(db.execute("""SELECT branch,max(end) FROM work WHERE project=? AND place='' AND tree NOT IN
        (SELECT tree FROM places WHERE project=? AND kind=?) GROUP BY branch""", (project.id, project.id, CREATED_PLACE)))
    places = Places(db, project.id)
    for tree, branch, start, end in db.execute("""SELECT tree,branch,start,end FROM work WHERE project=? AND place='' AND tree IN
        (SELECT tree FROM places WHERE project=? AND kind=?)""", (project.id, project.id, CREATED_PLACE)):
        for selected, _, right in places.live_intervals(tree, branch, start, end):
            last_work[selected] = max(last_work.get(selected, right), right)
    for _, _, _, start, end, chains in _located_rows(db, project.id):
        for branch, _, right in places.intervals(chains, start, end):
            if branch is not None:
                last_work[branch] = max(last_work.get(branch, right), right)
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
        roots = dict.fromkeys([project.root] + [tree for tree, current, _ in project.live.values() if current == branch])
        for root in roots:
            for main in sorted(project.main - {""}):
                for head in ("refs/heads/" + branch, "refs/remotes/origin/" + branch):
                    fork = project.git(root, "merge-base", "refs/heads/" + main, head)
                    if fork:
                        output = project.git(root, "diff", "--name-only", fork, head, "--")
                        if output is not None:
                            stories = project.stories(output.splitlines())
                            for tree, current, _ in project.live.values():
                                if current == branch:
                                    dirty = project.git(tree, "diff", "--name-only", fork, "--") or ""
                                    untracked = project.git(tree, "ls-files", "--others", "--exclude-standard") or ""
                                    stories = sorted(set(stories) | set(project.stories(dirty.splitlines() + untracked.splitlines())))
                            db.execute("INSERT OR REPLACE INTO branches VALUES (?,?,?,0)", (project.id, branch, json.dumps(stories)))
                            found = True
                        break
                if found:
                    break
            if found:
                break
        if ends and not found:
            # A past PR cannot establish a current branch's changed files.
            db.execute("DELETE FROM branches WHERE project=? AND branch=?", (project.id, branch))
    # Save the configured main branch(s) as empty mappings, including custom names.
    for branch in project.main - {""}:
        db.execute("INSERT OR REPLACE INTO branches VALUES (?,?,?,1)", (project.id, branch, "[]"))


def _place_branches(db, projects, day):
    owners, eligible = defaultdict(set), {}
    for project in projects:
        branches = {row[0] for row in db.execute("SELECT branch FROM prs WHERE project=? UNION SELECT branch FROM branches WHERE project=?",
                                                (project.id, project.id))}
        eligible[project.id] = branches - project.main
        project.branch_names.update(branches)
        for branch in project.branch_names:
            owners[branch].add(project.id)
    for project in projects:
        unique = {branch for branch in eligible[project.id] if owners[branch] == {project.id}}
        previous = {row[0] for row in db.execute("SELECT branch FROM place_branches WHERE project=?", (project.id,))}
        if unique != previous:
            db.execute("DELETE FROM place_branches WHERE project=?", (project.id,))
            db.executemany("INSERT INTO place_branches VALUES (?,?)", ((project.id, branch) for branch in unique))
            project._changed_places()
        db.execute("DELETE FROM places WHERE project=? AND kind=? AND day<? AND branch NOT IN (SELECT branch FROM place_branches WHERE project=?)",
                   (project.id, CLAUDE_PLACE, day - REPLAY_DAYS, project.id))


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


def _keep_sizes(db, project, now, *, agent=None, attribution=None, direct_only=False):
    attribution = attribution if attribution is not None else Attribution(db, project.id)
    first = {}
    for _, branch, _, start, end in _work_rows(db, project.id, agent, direct_only=direct_only):
        for story, left, _ in attribution.pieces(branch, start, end):
            if story:
                first[story] = min(first.get(story, left), left)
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
        remote = project.remote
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
                    checkouts = {}
                    projects = [Project(root, db, salt, run_git, cfg, hub_name, checkouts=checkouts, home=home)
                                for root, cfg, hub_name in configs]
                for project in projects:
                    if stop.is_set():
                        return False
                    with db:
                        _refresh_prs(db, project, gh, stop)
                        if stop.is_set():
                            return False
                        _refresh_branches(db, project, stop)
                        _keep_sizes(db, project, clock(), direct_only=True)
                with db:
                    _place_branches(db, projects, day)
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
                with db:
                    _place_branches(db, projects, day)
                for project in projects:
                    cpu = time.thread_time() if throttle else 0
                    with db:
                        if not _resolve_links(db, project, day, stop) or not _expire_unknown_work(db, project.id, day, stop):
                            db.rollback()
                            return False
                    if throttle and stop.wait(max(.001, time.thread_time() - cpu)):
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
        for agent, branch, model, start, end in _work_rows(db, project):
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
