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
import hmac
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import sqlite3
import stat
import subprocess
import threading
import time

from . import checks, hub_registry, question_answers, question_aging, story_sizes
from .config import Config, ConfigError
from .file_lock import exclusive_file_lock

SCHEMA = 2
PAUSE = 600
COMMAND_LIMIT = 7200
READ_BATCH = 32 * 1024 * 1024
REPLAY_DAYS = 90
MAX_LINE = 64 * 1024 * 1024
NAME = re.compile(r"[A-Za-z0-9_./@+:-]{1,512}\Z")
MODEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,79}(?:\[\w{1,8}\])?\Z")
SHA = re.compile(r"[0-9a-fA-F]{7,64}\Z")
PATCH = re.compile(r"^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$", re.M)
CLAUDE_PLACE, CODEX_PLACE, CREATED_PLACE, LIVE_PLACE = range(1, 5)
BIRTH_PLACE = 5
BEFORE_RECORDS = -1e30
TAIL = 512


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
                CREATE TABLE repositories (project TEXT, repository TEXT, PRIMARY KEY (project, repository)) WITHOUT ROWID;
                CREATE TABLE checkouts (tree TEXT PRIMARY KEY, repository TEXT);
                CREATE TABLE places (tree TEXT, at REAL, kind INTEGER, branch TEXT, owner TEXT, day INTEGER,
                    PRIMARY KEY (tree, at, kind, branch, owner)) WITHOUT ROWID;
                CREATE TABLE place_branches (project TEXT, branch TEXT, PRIMARY KEY (project, branch));
                CREATE TABLE links (source INTEGER, cwd INTEGER, repository TEXT, target TEXT,
                    at REAL, branch TEXT, ref INTEGER, day INTEGER,
                    PRIMARY KEY (at, target, source, cwd, repository, branch, ref)) WITHOUT ROWID;
                CREATE TABLE locations (place INTEGER PRIMARY KEY, chains TEXT UNIQUE);
                CREATE TABLE cursors (file TEXT PRIMARY KEY, path TEXT, device INTEGER, inode INTEGER,
                    size INTEGER, offset INTEGER, state TEXT);
                CREATE INDEX cursor_path ON cursors (path);
                CREATE TABLE run_cursors (project TEXT, file TEXT, device INTEGER, inode INTEGER,
                    size INTEGER, offset INTEGER, state TEXT, PRIMARY KEY (project, file));
                -- Claude replay: about 16 bytes per occupied leaf entry today
                -- (8-byte ID, 2-byte UTC day, ~6 bytes SQLite cell overhead).
                -- No second index.
                CREATE TABLE seen (event INTEGER PRIMARY KEY, day INTEGER NOT NULL) WITHOUT ROWID;
                CREATE TABLE work (agent TEXT, place INTEGER, cwd INTEGER, branch TEXT, repository TEXT,
                    model TEXT, start REAL, end REAL, day INTEGER, retained INTEGER DEFAULT 0);
                CREATE INDEX work_end ON work (agent, end);
                CREATE TABLE pr_rounds (project TEXT PRIMARY KEY);
                CREATE TABLE prs (project TEXT, number INTEGER, branch TEXT, opened REAL,
                    merged REAL, closed REAL, stories TEXT, commits TEXT, files TEXT,
                    complete INTEGER NOT NULL, PRIMARY KEY (project, number));
                CREATE TABLE branches (project TEXT, branch TEXT, stories TEXT,
                    is_main INTEGER, head TEXT DEFAULT '', PRIMARY KEY (project, branch));
                CREATE TABLE sizes (project TEXT, story TEXT, kept REAL, snapshot TEXT,
                    PRIMARY KEY (project, story));
                CREATE TABLE runs (project TEXT, event TEXT, date REAL, commit_id TEXT,
                    build REAL, test REAL, failed INTEGER, reason TEXT,
                    PRIMARY KEY (project, event));
                CREATE TABLE questions (project TEXT, story TEXT, asked REAL, answered REAL,
                    PRIMARY KEY (project, story, asked, answered));
                INSERT INTO secret VALUES (randomblob(32));
                PRAGMA user_version = 2;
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


def _open_record(path):
    """Open a regular file. Anything else, such as a pipe put in its place, would wait for a writer."""
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0))
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        return None
    return os.fdopen(fd, "rb")


def _tail(stream, offset):
    """What stands right before a cursor; a file rewritten in place has something else there."""
    position = stream.tell()
    stream.seek(max(0, offset - TAIL))
    found = hashlib.blake2b(stream.read(min(offset, TAIL)), digest_size=8).hexdigest()
    stream.seek(position)
    return found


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


def _checkout(root, run_git, salt, cache):
    if root not in cache:
        address = run_git(root, "remote", "get-url", "origin") or ""
        repository = _repository(address)
        identity = _digest(salt, repository) if repository else ""
        cache[root] = (identity, address, None)
    identity, address, rows = cache[root]
    if rows is None:
        rows = list(_worktree_rows(run_git(root, "worktree", "list", "--porcelain")))
        info = (identity, address, rows)
        cache[root] = info
        for tree, _ in rows:
            cache[tree] = info
    return cache[root]


class Locations:
    """Collect path and Git evidence once, independent of registered projects."""

    def __init__(self, db, salt, run_git, home, now):
        self.db, self.salt, self.git, self.home = db, salt, run_git, home
        self.now = now
        self.checkouts = {}
        self.live = {}
        self.generation = 0
        self.path_chain = lru_cache(maxsize=4096)(self._path_chain)
        self.canonical_chain = lru_cache(maxsize=4096)(self._canonical_chain)
        self.discover = lru_cache(maxsize=4096)(self._discover)
        self.location = lru_cache(maxsize=8192)(self._location)
        self.chains = lru_cache(maxsize=8192)(self._chains)
        self.missing = lru_cache(maxsize=4096)(lambda path: not Path(path).exists())

    def hash(self, value):
        return _digest(self.salt, value)

    def learn(self, tree, at, branch, kind, owner="", day=0):
        self.db.execute("INSERT OR IGNORE INTO places VALUES (?,?,?,?,?,?)",
                        (tree, at, kind, _branch(branch), owner, day))

    def register(self, root, project=None):
        repository, address, rows = _checkout(root, self.git, self.salt, self.checkouts)
        if project is not None:
            self.db.execute("INSERT OR IGNORE INTO repositories VALUES (?,?)", (project, repository))
        for tree, branch in rows or [(root, "")]:
            key = self.canonical_chain(tree)[0]
            if project is not None:
                self.db.execute("INSERT OR IGNORE INTO trees VALUES (?,?)", (project, key))
            if key in self.live:
                continue
            history, created = [], None
            output = self.git(tree, "reflog", "show", "--date=iso-strict", "--format=%gD%x00%gs", "HEAD")
            for line in (output or "").splitlines():
                match = re.search(r"@\{([^}]+)\}\x00checkout: moving from (\S+) to (\S+)$", line)
                if match and stamp(match[1]) is not None:
                    history.append((stamp(match[1]), name(match[2]), name(match[3])))
                birth = re.search(r"@\{([^}]+)\}\x00(?:clone: |commit \(initial\): |reset: moving to HEAD$)", line)
                if birth and stamp(birth[1]) is not None:
                    created = stamp(birth[1])
            history = sorted(reversed(history), key=lambda entry: entry[0])
            self.live[key] = (tree, branch, history, repository)
            self.generation += 1
            previous = self.db.execute("SELECT repository FROM checkouts WHERE tree=?", (key,)).fetchone()
            self.db.execute("INSERT OR REPLACE INTO checkouts VALUES (?,?)", (key, repository))
            # Preserve the oldest observed baseline when a checkout is revisited.
            if not self.db.execute("SELECT 1 FROM places WHERE tree=? AND at=? AND kind=?",
                                   (key, BEFORE_RECORDS, LIVE_PLACE)).fetchone():
                self.learn(key, BEFORE_RECORDS, history[0][1] if history else branch, LIVE_PLACE, repository)
            if created is not None:
                self.learn(key, created, history[0][1] if history else branch, BIRTH_PLACE, repository)
            elif previous is not None and previous[0] != repository:
                self.learn(key, self.now, branch, LIVE_PLACE, repository)
            for at, selected in {when: after for when, _, after in history}.items():
                self.learn(key, at, selected, LIVE_PLACE, repository)
        return repository, address, rows

    def _canonical_chain(self, path):
        if path == path.parent:
            return (self.hash("path:" + path.anchor),)
        parent = self.canonical_chain(path.parent)
        return (self.hash("path:" + parent[0] + "/" + path.name), *parent)

    def _discover(self, path):
        if self.canonical_chain(path)[0] in self.live:
            return
        if (path / ".git").exists():
            self.register(path)
        elif path != path.parent:
            self.discover(path.parent)

    def _path_chain(self, path):
        if not isinstance(path, str) or not path or not Path(path).is_absolute():
            return ()
        try:
            candidate = Path(path).resolve()
        except (OSError, RuntimeError, ValueError):
            return ()
        self.discover(candidate)
        return self.canonical_chain(candidate)

    def relative_chain(self, path, base):
        # Parent-derived hashes name relative paths even after a cursor resumes.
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

    def _location(self, chains):
        if not chains:
            return 0
        encoded = json.dumps(chains, separators=(",", ":"))
        self.db.execute("INSERT OR IGNORE INTO locations(chains) VALUES (?)", (encoded,))
        return self.db.execute("SELECT place FROM locations WHERE chains=?", (encoded,)).fetchone()[0]

    def _chains(self, place):
        if not place:
            return ()
        row = self.db.execute("SELECT chains FROM locations WHERE place=?", (place,)).fetchone()
        return tuple(tuple(chain) for chain in json.loads(row[0])) if row else ()

    def folder(self, path, state):
        if Path(path).is_absolute():
            chain = self.path_chain(str(path))
        elif state.get("_cwd_path"):
            chain = self.path_chain(str(Path(state["_cwd_path"]) / path))
        else:
            chains = self.chains(state["cwd"])
            chain = self.relative_chain(path, chains[0]) if chains else ()
        return self.location((chain,)) if chain else 0

    def command_folder(self, chain, path):
        # A missing subfolder may have been a separate worktree. Do not
        # infer its repository from a still-live outer checkout.
        if path and self.missing(str(path)):
            index = next((i for i, key in enumerate(chain) if key in self.live), len(chain))
            if index:
                chain = chain[:index]
        return self.location((chain,)) if chain else 0

    def combine(self, places):
        places = tuple(places)
        if not all(places):
            return 0
        chains = {chain for place in places for chain in self.chains(place)}
        return self.location(tuple(sorted(chains)))


class Project:
    def __init__(self, root, db, locations, cfg, hub_name=""):
        self.root = root.resolve()
        self.cfg, self.hub_name = cfg, hub_name
        self.git, self.salt, self.db = locations.git, locations.salt, db
        self.locations = locations
        self.id = self.hash(str(self.root))
        self.repository, self.remote, rows = locations.register(self.root, self.id)
        self.live = {}
        self.branch_names = set()
        self.refresh_live()
        self._read_branch_names(self.root)
        remote = self.git(self.root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD") or ""
        self.main = {"main", "master", cfg.get("autosync.branch", "main"), remote.removeprefix("origin/")}

    def refresh_live(self):
        explicit = {row[0] for row in self.db.execute("SELECT tree FROM trees WHERE project=?", (self.id,))}
        for key, (tree, branch, history, repository) in self.locations.live.items():
            if key in self.live or not (key in explicit or repository and repository == self.repository):
                continue
            self.live[key] = (tree, branch, history)
            self.branch_names.update([branch] + [ref for _, before, after in history for ref in (before, after)])
            if tree != self.root:
                self._read_branch_names(tree)

    def _read_branch_names(self, root):
        refs = self.git(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin") or ""
        for ref in refs.splitlines():
            branch = ref.removeprefix("refs/heads/").removeprefix("refs/remotes/origin/")
            if _branch(branch):
                self.branch_names.add(branch)
                self.db.execute("INSERT OR IGNORE INTO branches VALUES (?,?,?,0,'')", (self.id, branch, "[]"))

    def hash(self, value):
        return _digest(self.salt, value)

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
    """Resolve each distinct place and its recorded evidence against stored history."""

    def __init__(self, db, *, chain_lookup=None):
        if chain_lookup is None:
            chains = {key: json.loads(value) for key, value in db.execute("SELECT place,chains FROM locations")}
            self.chains = lambda place: chains.get(place, ())
        else:
            self.chains = chain_lookup
        self.repositories = defaultdict(set)
        for project, repository in db.execute("SELECT project,repository FROM repositories"):
            if repository:
                self.repositories[repository].add(project)
        self.owners = defaultdict(set)
        for project, tree in db.execute("SELECT project,tree FROM trees"):
            self.owners[tree].add(project)
        self.branches = defaultdict(set)
        for project, branch in db.execute("SELECT project,branch FROM place_branches"):
            self.branches[branch].add(project)
        self.eligible = set(map(tuple, db.execute("SELECT project,branch FROM prs UNION SELECT project,branch FROM branches")))
        self.main = {(project, branch) for project, branch in db.execute("SELECT project,branch FROM branches WHERE is_main=1")}
        self.observations = defaultdict(list)
        query = "SELECT tree,at,kind,branch,owner FROM places"
        if chain_lookup is not None:
            # Checkpoint sizes only against live checkouts. Inferred places can
            # change when another session is read later in the round.
            query += " WHERE kind IN (?,?) OR (kind=? AND tree IN (SELECT tree FROM checkouts))"
            args = (LIVE_PLACE, BIRTH_PLACE, CREATED_PLACE)
        else:
            args = ()
        for tree, at, kind, branch, owner in db.execute(query + " ORDER BY tree,at", args):
            self.observations[tree].append((at, kind, branch, owner))
        self.tree_cache = {}
        self.timeline = lru_cache(maxsize=4096 if chain_lookup is not None else None)(self._timeline)

    @staticmethod
    def _unique(values):
        return next(iter(values)) if len(values) == 1 else None

    def _live_owners(self, tree, repository):
        if not repository:
            return self.owners[tree]
        projects = self.repositories[repository]
        return (self.owners[tree] & projects) or projects

    def _tree_history(self, tree, address):
        if tree not in self.observations:
            return (), ()
        cache = self.tree_cache.setdefault(tree, {})
        if address in cache:
            return cache[address]
        times, values = [], []
        strong = codex = claude = None
        for at, group in groupby(self.observations.get(tree, ()), key=lambda row: row[0]):
            rows = list(group)
            live = [(branch, self._live_owners(tree, owner)) for _, kind, branch, owner in rows if kind in (LIVE_PLACE, BIRTH_PLACE)]
            created = [(branch, {owner}) for _, kind, branch, owner in rows if kind == CREATED_PLACE]
            if live or created:
                candidates = live + created
                owners = set().union(*(owner for _, owner in candidates))
                baseline = at == BEFORE_RECORDS or not any(kind == LIVE_PLACE for _, kind, _, _ in rows)
                strong = (at, self._unique(owners), self._unique({branch for branch, _ in candidates}) or "",
                          bool(live) and not created and baseline)
            recorded = [(branch, owner) for _, kind, branch, owner in rows
                        if kind == CODEX_PLACE and (not address or owner == address)]
            if recorded:
                owners = set().union(*(self.repositories[owner] for _, owner in recorded))
                codex = (at, self._unique(owners), self._unique({branch for branch, owner in recorded}) or "", False)
            weak = [(branch, self._unique(self.branches[branch])) for _, kind, branch, _ in rows
                    if kind == CLAUDE_PLACE and branch not in ("main", "master")]
            weak = [(branch, owner) for branch, owner in weak
                    if owner and (owner, branch) in self.eligible and (owner, branch) not in self.main
                    and (not address or owner in self.repositories[address])]
            if weak:
                claude = (at, self._unique({owner for _, owner in weak}), self._unique({branch for branch, _ in weak}) or "", False)
            selected = strong or codex or claude
            if selected is None:
                continue
            project = selected[1]
            compatible = [entry for entry in (strong, codex, claude) if entry and entry[1] == project]
            latest = max(entry[0] for entry in compatible)
            latest_entries = [entry for entry in compatible if entry[0] == latest]
            value = (project, self._unique({entry[2] for entry in latest_entries}) or "", all(entry[3] for entry in latest_entries))
            if not values or value != values[-1]:
                times.append(at)
                values.append(value)
        cache[address] = times, values
        return times, values

    def _destination(self, place, cwd, repository, at):
        destinations = []
        own = next(iter(self.chains(cwd)), ())
        for chain in self.chains(place):
            address = repository if own and own[0] in chain else ""
            for tree in chain:
                times, values = self._tree_history(tree, address)
                index = bisect_right(times, at) - 1
                if index >= 0:
                    project, branch, baseline = values[index]
                    if project is None:
                        return None
                    destinations.append((project, tree, branch, baseline))
                    break
                if times:
                    # A more specific, recorded checkout cannot claim work
                    # before its first observation through an outer repository.
                    return None
            else:
                return None
        if not destinations:
            return None
        project = self._unique({item[0] for item in destinations})
        if project is None:
            return None
        tree = self._unique({item[1] for item in destinations})
        branch = self._unique({item[2] for item in destinations}) or ""
        return project, tree, branch, all(item[3] for item in destinations)

    def at(self, place, cwd, branch, repository, at):
        destination = self._destination(place, cwd, repository, at)
        if destination is None:
            return None
        project, tree, selected, baseline = destination
        if branch and baseline and tree and (not repository or project in self.repositories[repository]):
            own = self._destination(cwd, cwd, repository, at)
            if own and own[1] == tree:
                selected = branch
        return project, selected

    def _timeline(self, place, cwd, branch, repository):
        own = next(iter(self.chains(cwd)), ())
        cuts = {BEFORE_RECORDS}
        for location in (place, cwd):
            for chain in self.chains(location):
                address = repository if own and own[0] in chain else ""
                for tree in chain:
                    cuts.update(self._tree_history(tree, address)[0])
        times, values = [], []
        for at in sorted(cuts):
            value = self.at(place, cwd, branch, repository, at)
            if not values or value != values[-1]:
                times.append(at)
                values.append(value)
        return times, values

    def intervals(self, place, cwd, branch, repository, start, end):
        times, values = self.timeline(place, cwd, branch, repository)
        index = bisect_right(times, start) - 1
        for next_index in range(index + 1, bisect_left(times, end)):
            yield values[index], start, times[next_index]
            index, start = next_index, times[next_index]
        yield values[index], start, end

    def created(self, tree, at, branch, project):
        self.observations[tree].append((at, CREATED_PLACE, branch, project))
        self.observations[tree].sort()
        self.tree_cache.pop(tree, None)


def _resolve_links(db, day, stop):
    db.execute("DELETE FROM places WHERE kind=?", (CREATED_PLACE,))
    places = Places(db)
    rows = db.execute("SELECT * FROM links ORDER BY at")
    for at, group in groupby(rows, key=lambda row: row["at"]):
        pending = list(group)
        while pending:
            if stop.is_set():
                return False
            remaining = []
            for row in pending:
                source = places.at(row["source"], row["cwd"], "", row["repository"], at)
                if source is None:
                    remaining.append(row)
                    continue
                project, _ = source
                branch = row["branch"]
                if row["ref"] and project not in places.branches[branch]:
                    branch = ""
                db.execute("INSERT OR IGNORE INTO places VALUES (?,?,?,?,?,?)",
                           (row["target"], at, CREATED_PLACE, branch, project, row["day"]))
                places.created(row["target"], at, branch, project)
            if len(remaining) == len(pending):
                for row in remaining:
                    if row["day"] < day - REPLAY_DAYS:
                        db.execute("DELETE FROM links WHERE at=? AND target=? AND source=? AND cwd=? AND repository=? AND branch=? AND ref=?",
                                   (at, row["target"], row["source"], row["cwd"], row["repository"], row["branch"], row["ref"]))
                break
            pending = remaining
    return True


def _work_rows(db, project=None, *, places=None, agent=None):
    places = places if places is not None else Places(db)
    query = "SELECT agent,place,cwd,branch,repository,model,start,end FROM work"
    rows = db.execute(query) if agent is None else db.execute(query + " WHERE agent=?", (agent,))
    for agent_id, place, cwd, branch, repository, model, start, end in rows:
        for destination, left, right in places.intervals(place, cwd, branch, repository, start, end):
            if destination is not None and (project is None or destination[0] == project):
                yield destination[0], agent_id, destination[1], model, left, right


def _expire_unknown_work(db, places, day, stop):
    # The retention bit records that membership was established, independently
    # of whether later evidence changes the attribution.
    last = db.execute("SELECT max(rowid) FROM work").fetchone()[0] or 0
    after = 0
    while after < last:
        rows = db.execute("SELECT rowid,* FROM work WHERE retained=0 AND rowid>? AND rowid<=? ORDER BY rowid LIMIT 256",
                          (after, last)).fetchall()
        if not rows:
            break
        after = rows[-1]["rowid"]
        for row in rows:
            if stop.is_set():
                return False
            spans = list(places.intervals(row["place"], row["cwd"], row["branch"], row["repository"], row["start"], row["end"]))
            known = _union((left, right) for destination, left, right in spans if destination is not None)
            unknown = _union((left, right) for destination, left, right in spans if destination is None)
            if not known and row["day"] >= day - REPLAY_DAYS:
                continue
            db.execute("DELETE FROM work WHERE rowid=?", (row["rowid"],))
            evidence = tuple(row[field] for field in ("place", "cwd", "branch", "repository", "model", "day"))
            for left, right in known:
                _merge_work(db, row["agent"], evidence, left, right, retained=1)
            if row["day"] >= day - REPLAY_DAYS:
                db.executemany("INSERT INTO work VALUES (?,?,?,?,?,?,?,?,?,0)",
                               ((row["agent"], *evidence[:5], left, right, row["day"]) for left, right in unknown))
    db.execute("""DELETE FROM places WHERE kind=? AND day<? AND
        branch NOT IN (SELECT branch FROM place_branches)
        """, (CLAUDE_PLACE, day - REPLAY_DAYS))
    return True


def _prune_locations(db):
    # A cursor may still need its last place even when all its old work expired.
    active = set()
    for saved, in db.execute("SELECT state FROM cursors"):
        state = json.loads(saved)
        active.update((state["cwd"], state["cwd_place"], state["place"]))
        for _, evidence, _ in state["commands"].values():
            if evidence is not None:
                active.update(evidence[:2])
    db.execute("CREATE TEMP TABLE active_locations (place INTEGER PRIMARY KEY)")
    db.executemany("INSERT INTO active_locations VALUES (?)", ((place,) for place in active))
    db.execute("""DELETE FROM locations WHERE place NOT IN (
        SELECT place FROM work UNION SELECT cwd FROM work UNION SELECT source FROM links
        UNION SELECT cwd FROM links UNION SELECT place FROM active_locations)""")
    db.execute("DROP TABLE active_locations")


def _fresh_state():
    return {"at": None, "start": None, "cwd": 0, "cwd_place": 0, "place": 0, "branch": "",
            "repository": "", "model": "", "commands": {}, "finished": False}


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


def _literal_location(locations, value, base, chain):
    value = _literal(value, home=locations.home)
    if value is None:
        return None, ()
    path = _absolute(value, base, locations.home)
    if path is not None:
        return path, locations.path_chain(path)
    return None, locations.relative_chain(value, chain)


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


def _learn_worktrees(locations, command, workdir, state, at, day):
    if not isinstance(command, str) or "worktree" not in command or "add" not in command:
        return
    base = workdir or state.get("_cwd_path")
    chain = locations.path_chain(base) if base else next(iter(locations.chains(state["cwd"])), ())
    for words in _command_words(command):
        if len(words) == 2 and words[0] == "cd":
            base, chain = _literal_location(locations, words[1], base, chain)
            continue
        if words[0] != "git":
            continue
        directory, from_chain = base, chain
        words = words[1:]
        if len(words) >= 2 and words[0] == "-C":
            directory, from_chain = _literal_location(locations, words[1], base, chain)
            words = words[2:]
        if words[:2] != ["worktree", "add"] or not from_chain:
            continue
        added = _worktree_add(words[2:])
        if added is None:
            continue
        path, branch, inferred = added
        _, target = _literal_location(locations, path, directory, from_chain)
        if target:
            source = locations.command_folder(from_chain, directory)
            locations.db.execute("INSERT OR IGNORE INTO links VALUES (?,?,?,?,?,?,?,?)",
                                 (source, state["cwd"], state["repository"], target[0], at, branch, inferred, day))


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
            if isinstance(command, str) or isinstance(args.get("workdir"), str):
                executable = item.get("name") not in ("Agent", "Task")
                running = executable and not _delegates(command)
                workdir = args.get("workdir")
                starts.append((item.get("id"), running, command, workdir, executable))
        elif item.get("type") == "tool_result":
            ends.append(item.get("tool_use_id"))
    finished = row["type"] == "assistant" and msg.get("stop_reason", row.get("stop_reason")) in ("end_turn", "stop_sequence")
    return row.get("cwd"), row.get("gitBranch"), msg.get("model"), paths, starts, ends, row["type"] == "user" and not ends, finished


def _codex(row, state, at):
    payload = row.get("payload")
    if not isinstance(payload, dict):
        payload = {}
    kind = row.get("type")
    if state["start"] is None:
        # The metadata line is the session's own start, not the parent's replay.
        state["start"] = at
        info = payload.get("git")
        return payload.get("cwd"), info.get("branch") if isinstance(info, dict) else None, None, [], [], [], False, False
    if at < state["start"]:
        return None
    if kind == "turn_context":
        return payload.get("cwd"), None, payload.get("model"), [], [], [], False, False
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
    finished = kind == "event_msg" and payload.get("type") in ("task_complete", "turn_aborted")
    if state["finished"] and not person and (kind != "response_item" and payload.get("type") not in ("task_started", "turn_started")):
        finished = True  # bookkeeping after the end of a turn starts no new one
    return payload.get("cwd"), None, None, paths, starts, ends, person, finished


def _add_work(db, agent, place, cwd, branch, repository, model, start, end, day=0):
    if end <= start:
        return
    # A replacement can replay old time with different metadata. Preserve
    # the earlier evidence and add only intervals not already accounted for.
    evidence = (place, cwd, branch, repository, model, day)
    conflicts = list(db.execute("""SELECT start,end FROM work INDEXED BY work_end WHERE agent=? AND end>? AND start<?
        AND (retained=1 OR place<>? OR cwd<>? OR branch<>? OR repository<>? OR model<>? OR day<>?) ORDER BY start""",
                                (agent, start, end, *evidence)))
    cursor = start
    for left, right in conflicts:
        if cursor < left:
            _merge_work(db, agent, evidence, cursor, min(left, end))
        cursor = max(cursor, right)
    if cursor < end:
        _merge_work(db, agent, evidence, cursor, end)


def _merge_work(db, agent, evidence, start, end, retained=0):
    where = """agent=? AND end>=? AND start<=? AND place=? AND cwd=? AND branch=? AND repository=? AND model=? AND day=? AND retained=?"""
    args = (agent, start, end, *evidence, retained)
    left, right = db.execute("SELECT min(start),max(end) FROM work INDEXED BY work_end WHERE " + where, args).fetchone()
    if left is not None:
        db.execute("DELETE FROM work INDEXED BY work_end WHERE " + where, args)
        start, end = min(start, left), max(end, right)
    place, cwd, branch, repository, model, day = evidence
    db.execute("INSERT INTO work VALUES (?,?,?,?,?,?,?,?,?,?)",
               (agent, place, cwd, branch, repository, model, start, end, day, retained))


def _flush_work(db, agent, state):
    pending = state.pop("_pending", None)
    if pending is not None:
        evidence, model, start, end, day = pending
        _add_work(db, agent, *evidence, model, start, end, day)


def _buffer_work(db, agent, state, evidence, model, start, end, day):
    pending = state.get("_pending")
    if pending is not None and pending[:2] == (evidence, model) and pending[3:] == (start, day):
        state["_pending"] = (evidence, model, pending[2], end, day)
    else:
        _flush_work(db, agent, state)
        state["_pending"] = (evidence, model, start, end, day)


def _evidence(state, place=None):
    return (state["place"] if place is None else place, state["cwd"], state["branch"], state["repository"])


def _command_place(locations, command, workdir, state):
    leading = _leading_cd(command)
    if leading:
        base = workdir or state.get("_cwd_path")
        chain = locations.path_chain(base) if base else next(iter(locations.chains(state["cwd"])), ())
        raw, chain = _literal_location(locations, leading, base, chain)
        if chain:
            return locations.command_folder(chain, raw)
    if workdir:
        return locations.command_folder(locations.path_chain(workdir), workdir)
    return state["cwd_place"]


def _event(db, locations, agent, provider, row, state, day):
    at = stamp(row.get("timestamp"))
    if at is None:
        return
    previous = state["at"]
    metadata = provider == "codex" and state["start"] is None
    event = _codex(row, state, at) if provider == "codex" else _claude(row)
    if event is None:
        return
    cwd, branch, model, paths, starts, ends, person, finished = event
    commands = state["commands"]
    ended = {locations.hash(call) for call in ends if isinstance(call, str)}
    matched = [commands[key] for key in ended if key in commands]
    if previous is not None and at < previous:
        state["commands"] = {} if person else {key: value for key, value in commands.items() if key not in ended}
        return

    prior = _evidence(state)
    prior_model, prior_finished = state["model"], state["finished"]
    if metadata:
        payload = row.get("payload")
        info = payload.get("git") if isinstance(payload, dict) else None
        raw = info.get("repository_url") if isinstance(info, dict) else None
        if isinstance(raw, str) and raw.strip():
            address = _repository(raw)
            state["repository"] = locations.hash(address) if address else "!"

    if isinstance(cwd, str) and cwd:
        if cwd != state.get("_cwd_path"):
            state["_cwd_path"] = cwd  # stripped at the checkpoint
            chain = locations.path_chain(cwd)
            current = locations.location((chain,)) if chain else 0
            state["cwd_place"] = locations.command_folder(chain, cwd)
        else:
            current = state["cwd"]
        changed = current != state["cwd"]
        if changed:
            state["branch"] = ""
            state["cwd"] = current
            state["place"] = state["cwd_place"]
        recorded = _branch(branch)
        if current and (changed or isinstance(branch, str) and branch and recorded != state["branch"] or metadata):
            state["branch"] = recorded
            chain = locations.chains(current)[0]
            if metadata and state["repository"] and chain[0] not in locations.live and (locations.missing(cwd) or not any(key in locations.live for key in chain)):
                locations.learn(chain[0], at, recorded, CODEX_PLACE, state["repository"], day)
        if provider == "claude" and current and recorded and locations.missing(cwd):
            weak = (current, recorded)
            tree = locations.chains(current)[0][0]
            if tree not in locations.live and state.get("_weak") != weak:
                locations.learn(tree, at, recorded, CLAUDE_PLACE, day=day)
                state["_weak"] = weak
        else:
            state.pop("_weak", None)
    if isinstance(model, str) and MODEL.fullmatch(model):
        state["model"] = model

    edits = [locations.folder(Path(path).parent, state) for path in paths if isinstance(path, str) and path]
    opened = {}
    opening = []
    for call, running, command, workdir, executable in starts:
        workdir = workdir if isinstance(workdir, str) and Path(workdir).is_absolute() else None
        place = None
        if executable and (isinstance(command, str) and command or workdir):
            _learn_worktrees(locations, command, workdir, state, at, day)
            place = _command_place(locations, command, workdir, state)
            opening.append(_evidence(state, place))
        if isinstance(call, str) and (running or place is not None):
            opened[locations.hash(call)] = (running, _evidence(state, place) if place is not None else None, at)

    # An edit wins over a command in the same entry. A result without its own
    # place inherits the command's destination, including subsequent thinking.
    finishing = [tuple(evidence) for _, evidence, _ in matched if evidence is not None]
    working = [tuple(evidence) for _, evidence, _ in commands.values() if evidence is not None]
    changed_cwd = prior[1] != state["cwd"]
    command_places = finishing or opening or ([] if changed_cwd else working)
    if edits:
        state["place"] = locations.combine(edits)
        evidence = _evidence(state)
    elif command_places:
        if all(item == command_places[0] for item in command_places):
            evidence = command_places[0]
        else:
            evidence = _evidence(state, locations.combine(item[0] for item in command_places))
        if not changed_cwd or opening:
            state["place"] = evidence[0]
    elif changed_cwd:
        evidence = _evidence(state)
    else:
        evidence = prior

    uuid = row.get("uuid") if provider == "claude" else None
    fresh = True
    waiting = prior_finished and (provider == "codex" or person)
    counts = not waiting and previous is not None and evidence[0] and at > previous
    # Only a copy whose time was counted stands in for the others.
    if counts and isinstance(uuid, str) and uuid:
        identity = int.from_bytes(hashlib.blake2b(uuid.encode("utf-8", errors="surrogatepass"),
                                                 key=locations.salt, digest_size=8).digest(), "big", signed=True)
        fresh = db.execute("INSERT OR IGNORE INTO seen VALUES (?,?)", (identity, day)).rowcount
    if fresh and counts:
        # A result proves that its command ran from the start, also across other entries.
        began = [start for running, _, start in matched if running]
        end = min(at, max([previous + PAUSE] + [start + COMMAND_LIMIT for start in began]))
        used = prior_model or state["model"]
        if began and min(began) < previous:
            _flush_work(db, agent, state)
            for start in began:
                _add_work(db, agent, *evidence, used, start, min(previous, start + COMMAND_LIMIT), day)
        _buffer_work(db, agent, state, evidence, used, previous, end, day)
    commands = {} if person or finished else {key: value for key, value in commands.items() if key not in ended}
    commands.update(opened)
    state["commands"] = dict(sorted(commands.items())[:256])
    state["at"], state["finished"] = at, finished


def _read_session(db, locations, path, provider, stop, day, throttle, keep_sizes):
    stream = _open_record(path)
    if stream is None:
        return
    with stream:
        stat = os.fstat(stream.fileno())
        first, meta = b"", None
        path_key = locations.hash(provider + ":" + str(path))
        if provider == "codex":
            # The stable session ID survives a rename. Most rounds can resume
            # directly by its path and inode without reading metadata. A new
            # path must identify itself, since a deleted file's inode can recur.
            row = db.execute("SELECT * FROM cursors WHERE path=?", (path_key,)).fetchone()
            if row and (row["device"], row["inode"]) == (stat.st_dev, stat.st_ino) and stat.st_size >= row["size"]:
                agent = row["file"]
            else:
                first = stream.readline(min(stat.st_size, MAX_LINE + 1))
                if not first.endswith(b"\n") or len(first) > MAX_LINE:
                    return
                meta = _record(first, provider)
                payload = meta.get("payload") if isinstance(meta, dict) and meta.get("type") == "session_meta" else None
                identity = payload.get("id") if isinstance(payload, dict) else None
                if not isinstance(identity, str) or not identity:
                    return
                agent = locations.hash(provider + ":" + identity)
                row = db.execute("SELECT * FROM cursors WHERE file=?", (agent,)).fetchone()
        else:
            agent = path_key
            row = db.execute("SELECT * FROM cursors WHERE file=?", (agent,)).fetchone()
        same = row and (row["device"], row["inode"]) == (stat.st_dev, stat.st_ino) and stat.st_size >= row["size"]
        offset, state = (row["offset"], json.loads(row["state"])) if same else (0, _fresh_state())
        if same and state.get("tail") != _tail(stream, offset):
            same, offset, state = False, 0, _fresh_state()
        if same and (offset == stat.st_size or stat.st_size == row["size"] and state.get("partial")):
            if row["path"] != path_key:
                with db:
                    db.execute("UPDATE cursors SET path=? WHERE file=?", (path_key, agent))
            return agent
        if same:
            chain = next(iter(locations.chains(state["cwd"])), ())
            if chain and chain[0] in locations.live:
                state["_cwd_path"] = str(locations.live[chain[0]][0])
        cpu = time.thread_time()

        def checkpoint(partial=False):
            changed = "_pending" in state
            _flush_work(db, agent, state)
            state["partial"] = partial and offset < stat.st_size
            state["tail"] = _tail(stream, offset)
            saved = {key: value for key, value in state.items() if not key.startswith("_")}
            db.execute("DELETE FROM cursors WHERE path=? AND file<>?", (path_key, agent))
            db.execute("INSERT OR REPLACE INTO cursors VALUES (?,?,?,?,?,?,?)",
                       (agent, path_key, stat.st_dev, stat.st_ino, stat.st_size, offset, json.dumps(saved)))
            if changed:
                keep_sizes(agent)
            db.commit()

        with db:
            if meta is not None and offset == 0:
                _event(db, locations, agent, provider, meta, state, day)
                offset = len(first)
            for index, (end, line) in enumerate(_lines(stream, offset, stop, stat.st_size)):
                if line is None:
                    checkpoint()
                    continue
                row = _record(line, provider)
                if row is not None:
                    _event(db, locations, agent, provider, row, state, day)
                offset = end
                if throttle and index % 64 == 0:
                    spent = time.thread_time() - cpu
                    if spent >= .05:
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
    if not stop.is_set() and (count == limit or len(rows) < count):  # else the first long list is tried again
        db.execute("INSERT OR IGNORE INTO pr_rounds VALUES (?)", (project.id,))
    db.commit()


def _refresh_branches(db, project, last_work, stop):
    branches = set(last_work)
    branches.update(branch for _, branch, _ in project.live.values())
    pr_ends = defaultdict(list)
    for branch, ended in db.execute("SELECT branch,coalesce(merged,closed) FROM prs WHERE project=?", (project.id,)):
        pr_ends[branch].append(ended)
    live = {branch for _, branch, _ in project.live.values()}
    listed = project.git(project.root, "for-each-ref", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes/origin")
    heads = {ref: commit for commit, _, ref in (line.partition(" ") for line in (listed or "").splitlines())}
    known = dict(db.execute("SELECT branch,head FROM branches WHERE project=?", (project.id,)))
    for branch in branches - project.main - {""}:
        if stop.is_set():
            return
        ends = pr_ends[branch]
        if ends and (None in ends or last_work.get(branch, 0) <= max(ends)):
            continue
        # Without a checkout a branch changes only when its commit does.
        head_id = heads.get("refs/heads/" + branch, "") or heads.get("refs/remotes/origin/" + branch, "")
        if branch not in live and head_id and known.get(branch) == head_id:
            continue
        found = False
        gone = heads and not head_id and branch not in live
        roots = dict.fromkeys([project.root] + [tree for tree, current, _ in project.live.values() if current == branch])
        for root in () if gone else roots:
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
                            db.execute("INSERT OR REPLACE INTO branches VALUES (?,?,?,0,?)",
                                       (project.id, branch, json.dumps(stories), head_id))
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
        db.execute("INSERT OR REPLACE INTO branches VALUES (?,?,?,1,'')", (project.id, branch, "[]"))


def _place_branches(db, projects):
    for project in projects:
        branches = {row[0] for row in db.execute("SELECT branch FROM prs WHERE project=? UNION SELECT branch FROM branches WHERE project=?",
                                                (project.id, project.id))}
        project.branch_names.update(branches)
        db.executemany("INSERT OR IGNORE INTO place_branches VALUES (?,?)",
                       ((project.id, branch) for branch in project.branch_names if branch))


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
        self.timeline = lru_cache(maxsize=None)(self._timeline)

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

    def _timeline(self, branch):
        cuts = sorted({BEFORE_RECORDS} | {point for pr in self.by_branch[branch]
                      for point in (pr["opened"], _pr_end(pr)) if point is not None})
        return cuts, [self.story(branch, cut) for cut in cuts]

    def pieces(self, branch, start, end):
        cuts, stories = self.timeline(branch)
        index = bisect_right(cuts, start) - 1
        for next_index in range(index + 1, bisect_left(cuts, end)):
            yield stories[index], start, cuts[next_index]
            index, start = next_index, cuts[next_index]
        yield stories[index], start, end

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


def _keep_sizes(db, project, now, first):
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


def _first_work(rows, attributions):
    first = defaultdict(dict)
    for project, _, branch, _, start, end in rows:
        attribution = attributions.get(project)
        if attribution is not None:
            for story, left, _ in attribution.pieces(branch, start, end):
                if story:
                    first[project][story] = min(first[project].get(story, left), left)
    return first


def _size_checkpoints(db, locations, projects, clock):
    by_id = {project.id: project for project in projects}
    attributions = {project: Attribution(db, project) for project in by_id}
    generation, places = None, None

    def keep(agent):
        nonlocal generation, places
        if generation != locations.generation:
            generation = locations.generation
            places = Places(db, chain_lookup=locations.chains)
        for project, first in _first_work(_work_rows(db, places=places, agent=agent), attributions).items():
            _keep_sizes(db, by_id[project], clock(), first)

    return keep


def _aliases(project):
    # Handles both slash-separated URLs/paths and scp-style Git remotes.
    repository = re.split(r"[/\\:]", project.remote.rstrip("/\\"))[-1].casefold().removesuffix(".git")
    return {alias.casefold() for alias in (project.root.name, str(project.root), project.cfg.get("project.name"),
                                           project.hub_name, repository) if isinstance(alias, str) and alias}


def _read_runs(db, project, home, stop, attribution, others=frozenset()):
    configured = project.cfg.get("agent_time.test_log", "~/.claude/test-run-log.jsonl")
    path = home / configured[2:] if configured.startswith("~/") else project.root / configured
    if not path.is_file():
        return
    key = project.hash("test-log:" + str(path))
    stream = _open_record(path)
    if stream is None:
        return
    with stream, db:
        aliases = _aliases(project)
        # A newly discovered PR or alias can identify previously skipped runs.
        # Replay just this log on changed evidence; the event key deduplicates it.
        match_key = project.hash(json.dumps([sorted(aliases), attribution.commit_ids]))
        resolved = {}
        stat = os.fstat(stream.fileno())
        row = db.execute("SELECT * FROM run_cursors WHERE project=? AND file=?", (project.id, key)).fetchone()
        same = (row and (row["device"], row["inode"]) == (stat.st_dev, stat.st_ino)
                and stat.st_size >= row["size"] and json.loads(row["state"]).get("matches") == match_key)
        offset = row["offset"] if same else 0
        if same and json.loads(row["state"]).get("tail") != _tail(stream, offset):
            offset = 0
        def checkpoint():
            db.execute("INSERT OR REPLACE INTO run_cursors VALUES (?,?,?,?,?,?,?)",
                       (project.id, key, stat.st_dev, stat.st_ino, stat.st_size, offset, 
                        json.dumps({"matches": match_key, "tail": _tail(stream, offset)})))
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
            label = label.casefold() if isinstance(label, str) else ""
            if label not in aliases and (label in others or not attribution.matching_commits(commit)):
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
                now = clock()
                day = int(now // 86400)
                with db:
                    db.execute("DELETE FROM seen WHERE day<?", (day - REPLAY_DAYS,))
                    locations = Locations(db, salt, run_git, home, now)
                    projects = [Project(root, db, locations, cfg, hub_name)
                                for root, cfg, hub_name in configs]
                for project in projects:
                    if stop.is_set():
                        return False
                    with db:
                        _refresh_prs(db, project, gh, stop)
                        if stop.is_set():
                            return False
                        _refresh_branches(db, project, {}, stop)
                with db:
                    _place_branches(db, projects)
                keep_sizes = _size_checkpoints(db, locations, projects, clock)
                active_files = set()
                for provider, path in _paths(home):
                    if stop.is_set():
                        return False
                    agent = _read_session(db, locations, path, provider, stop, day, throttle, keep_sizes)
                    if agent:
                        active_files.add(agent)
                    if throttle and stop.wait(.001):
                        return False
                cpu = time.thread_time() if throttle else 0
                with db:
                    for project in projects:
                        project.refresh_live()
                    _place_branches(db, projects)
                    if not _resolve_links(db, day, stop):
                        db.rollback()
                        return False
                    places = Places(db)
                    if not _expire_unknown_work(db, places, day, stop):
                        db.rollback()
                        return False
                    db.executemany("DELETE FROM cursors WHERE file=?", ((row[0],) for row in db.execute(
                        "SELECT file FROM cursors").fetchall() if row[0] not in active_files))
                    _prune_locations(db)
                if throttle and stop.wait(max(.001, time.thread_time() - cpu)):
                    return False
                last_work = defaultdict(dict)
                for project_id, _, branch, _, _, end in _work_rows(db, places=places):
                    last_work[project_id][branch] = max(last_work[project_id].get(branch, end), end)
                for project in projects:
                    if stop.is_set():
                        return False
                    with db:
                        _refresh_branches(db, project, last_work[project.id], stop)
                        _read_questions(db, project)
                attributions = {project.id: Attribution(db, project.id) for project in projects}
                first = _first_work(_work_rows(db, places=places), attributions)
                for project in projects:
                    if stop.is_set():
                        return False
                    with db:
                        _keep_sizes(db, project, clock(), first[project.id])
                    _read_runs(db, project, home, stop, attributions[project.id],
                               {alias for other in projects if other is not project for alias in _aliases(other)})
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
    if not rows:
        return result
    first = min(row[2] for row in rows)
    last = max(endings) if endings else max(row[3] for row in rows)  # so far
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
        for _, agent, branch, model, start, end in _work_rows(db, project):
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
