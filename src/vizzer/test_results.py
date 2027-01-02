"""Import finished machine test runs into the project's local result record."""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
from xml.parsers import expat

from . import hub_registry
from .ask import _project_root
from .checks import _git, github_repo
from .file_lock import exclusive_file_lock
from .testing_facts import TestIndex, is_test_file
from .record_identity import TARGET, OID, target_name, tested_commit
from .velocity import parse_stamp

RECORD = Path(".vizzer/runtime/test-results.json")
MAX_BYTES = 64 * 1024 * 1024
MAX_DEPTH = 64
MAX_ENTRIES = 50_000
MAX_CASES = 200_000
CASE_ORDER = {"passed": 0, "skipped": 1, "failed": 2}
FILE_ORDER = {"skipped": 0, "passed": 1, "failed": 2}


@dataclass(frozen=True)
class Case:
    source: str
    name: str
    result: str | None
    seconds: float | None


def _seconds(value):
    try:
        number = float(value)
        if math.isfinite(number) and number >= 0:
            return number
    except (ValueError, TypeError, OverflowError):
        pass
    return None


def _open(path):
    if not stat.S_ISREG(path.stat().st_mode) or path.stat().st_size > MAX_BYTES:
        raise ValueError("result file must be a regular file of at most 64 MB")
    return path.open("rb")


def _chunks(stream):
    size = 0
    while True:
        chunk = stream.read(65536)
        if not chunk:
            break
        size += len(chunk)
        if size > MAX_BYTES:
            raise ValueError("result file exceeds 64 MB")
        yield chunk


def _xml(stream):
    parser = expat.ParserCreate()
    cases, stack, stamps = [], [], []
    current = None
    runner = None

    def forbidden(*_):
        raise ValueError("DOCTYPE and ENTITY declarations are forbidden")

    def start(tag, attrs):
        nonlocal current, runner
        if len(stack) >= MAX_DEPTH:
            raise ValueError("result file is nested too deeply")
        if not stack:
            if tag not in ("testsuite", "testsuites"):
                raise ValueError("expected JUnit XML")
            runner = attrs.get("name")
        if tag == "testcase" and (not stack or stack[-1][0] != "testsuite"):
            raise ValueError("test case is outside a test suite")
        stack.append((tag, attrs if tag in ("testsuite", "testcase") else {}))
        if tag in ("testsuite", "testsuites"):
            at = parse_stamp(attrs.get("timestamp"))
            if at:
                stamps.append(at)
        if tag == "testcase":
            if current is not None or len(cases) >= MAX_CASES:
                raise ValueError("invalid nesting or too many test cases")
            if not attrs.get("name"):
                raise ValueError("test case has no name")
            suite = next((a for t, a in reversed(stack[:-1]) if t == "testsuite"), {})
            source = attrs.get("classname") or suite.get("name", "")
            if runner == "vitest tests" and source and not source.startswith(("web/", "web\\", "/", "\\")) and ":" not in source:
                source = "web/" + source
            current = [source, attrs.get("name", ""),
                       "passed", _seconds(attrs.get("time"))]
        elif current is not None and len(stack) >= 2 and stack[-2][0] == "testcase":
            result = {"failure": "failed", "error": "failed", "skipped": "skipped"}.get(tag)
            if result and CASE_ORDER[result] > CASE_ORDER[current[2]]:
                current[2] = result

    def end(tag):
        nonlocal current
        if tag == "testcase":
            cases.append(Case(*current))
            current = None
        stack.pop()

    parser.StartDoctypeDeclHandler = forbidden
    parser.EntityDeclHandler = forbidden
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    try:
        for chunk in _chunks(stream):
            parser.Parse(chunk, False)
        parser.Parse(b"", True)
    except expat.ExpatError as error:
        raise ValueError("invalid JUnit XML") from error
    return cases, max(stamps, default=None)


def _apple(stream):
    try:
        raw = json.loads(b"".join(_chunks(stream)))
    except (RecursionError, ValueError, UnicodeError) as error:
        raise ValueError("invalid test results JSON") from error
    # Bound all fields, including ignored diagnostic data.
    def check(value, depth=0):
        if depth > MAX_DEPTH:
            raise ValueError("result file is nested too deeply")
        if isinstance(value, (list, dict)):
            for child in value.values() if isinstance(value, dict) else value:
                check(child, depth + 1)
    check(raw)
    if not isinstance(raw, dict) or not isinstance(raw.get("testNodes"), list):
        raise ValueError("expected test results JSON with testNodes")
    cases = []
    outcomes = {"Passed": "passed", "Expected Failure": "passed", "Failed": "failed", "Skipped": "skipped"}
    stamps = [parse_stamp(raw.get(key)) for key in ("timestamp", "startTime", "endTime")]

    def children(node):
        if not isinstance(node, dict) or not isinstance(node.get("children", []), list):
            raise ValueError("invalid test node")
        return node.get("children", [])

    def outcome(node):
        if not isinstance(node, dict):
            raise ValueError("invalid test node")
        descendants = [outcome(child) for child in children(node)
                       if isinstance(child, dict) and child.get("nodeType") in
                       ("Device", "Test Plan Configuration", "Arguments", "Repetition", "Test Case Run")]
        own = outcomes.get(node.get("result"))
        found = [result for result, _ in descendants if result]
        if own:
            found.append(own)
        duration = _seconds(node.get("durationInSeconds"))
        if duration is None:
            # Some exporters supply a formatted duration rather than seconds.
            value = node.get("duration")
            if isinstance(value, str) and value.strip():
                units = re.fullmatch(r"(?:(\d+(?:\.\d+)?)d\s*)?(?:(\d+(?:\.\d+)?)h\s*)?"
                                     r"(?:(\d+(?:\.\d+)?)m\s*)?(?:(\d+(?:\.\d+)?)s)?", value.strip())
                if units and any(units.groups()):
                    duration = _seconds(sum(float(number or 0) * scale
                                            for number, scale in zip(units.groups(), (86400, 3600, 60, 1))))
        if duration is None and descendants and all(seconds is not None for _, seconds in descendants):
            duration = _seconds(sum(seconds for _, seconds in descendants))
        return max(found, key=CASE_ORDER.get, default=None), duration

    def visit(node):
        nested = children(node)
        if node.get("nodeType") == "Test Case":
            if len(cases) >= MAX_CASES:
                raise ValueError("too many test cases")
            identifier = node.get("nodeIdentifier", "")
            if not isinstance(identifier, str):
                raise ValueError("invalid test identifier")
            source, _, name = identifier.rpartition("/")
            result, duration = outcome(node)
            cases.append(Case(source, name, result, duration))
        else:
            for child in nested:
                visit(child)

    for node in raw["testNodes"]:
        visit(node)
    return cases, max((stamp for stamp in stamps if stamp), default=None)


def parse_file(path: Path, now: datetime):
    with _open(path) as stream:
        prefix = stream.read(32)
        stream.seek(0)
        if path.suffix.lower() == ".json" or prefix.lstrip(b"\xef\xbb\xbf \t\r\n").startswith(b"{"):
            cases, stamp = _apple(stream)
        else:
            cases, stamp = _xml(stream)
    if not cases:
        raise ValueError("result file contains no tests")
    return cases, stamp or now


def _git_bytes(root, *args):
    try:
        return subprocess.run(["git", "-C", str(root), *args], check=True,
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError("cannot read the tested commit") from error


def _tree(root, commit):
    paths = {}
    for entry in _git_bytes(root, "ls-tree", "-r", "-z", commit).split(b"\0"):
        if not entry:
            continue
        fields, name = entry.split(b"\t", 1)
        mode, kind, blob = fields.decode("ascii").split()
        try:
            path = name.decode("utf-8")
        except UnicodeError:
            continue
        if kind == "blob" and mode in ("100644", "100755") and is_test_file(path):
            paths[path] = blob
    return paths


class Resolver:
    def __init__(self, root, tree):
        self.root = root
        self.tree = tree
        self.names = defaultdict(list)
        self.cache = {}
        self.native = None
        for path in tree:
            self.names[PurePosixPath(path).name].append(path)

    def text(self, path):
        return _git_bytes(self.root, "cat-file", "blob", self.tree[path]).decode("utf-8", errors="replace")

    def resolve(self, case):
        if not isinstance(case.source, str) or not isinstance(case.name, str):
            return None
        key = (case.source, case.name)
        if key not in self.cache:
            self.cache[key] = self._resolve(*key)
        return self.cache[key]

    def _native(self, name, *languages):
        """Files whose class holds the test, in the first of these languages that has it."""
        if self.native is None:
            self.native = defaultdict(list)
            for path, blob in self.tree.items():
                if not path.endswith((".swift", ".m", ".mm")):
                    continue
                content = _git_bytes(self.root, "cat-file", "blob", blob)
                if len(content) > 2_000_000:
                    continue
                index = TestIndex({path: content.decode("utf-8", errors="replace")})
                for alias, count in index.declared(path)[0].items():
                    if "::" in alias:
                        language = "swift" if path.endswith(".swift") else "objective-c"
                        self.native[language, alias].extend([path] * count)
        return next((self.native[language, name] for language in languages if (language, name) in self.native), [])

    def _resolve(self, source, name):
        if not source or not name or len(source) > 4096 or len(name) > 4096:
            return None
        if source.startswith(("/", "\\")) or ".." in PurePosixPath(source).parts or ":" in source:
            return None
        source = source.replace("\\", "/")
        if ".." in PurePosixPath(source).parts:
            return None
        suffix = PurePosixPath(source).suffix
        if suffix in (".ts", ".tsx", ".js", ".jsx", ".mjs"):
            candidates = [source] if source in self.tree else [
                p for p in self.names[PurePosixPath(source).name] if p.endswith("/" + source)]
        elif name.endswith(")") and "/" not in name:
            # Swift identifiers carry the class, even when the file has another name.
            name = f"{source.split('/')[-1]}::{name.split('(', 1)[0]}"
            candidates = self._native(name, "swift", "objective-c")
        else:
            parts = source.split(".")
            method = name = re.sub(r"\[.*\]$", "", name)
            candidates = []
            for i in range(len(parts), 0, -1):
                module = "/".join(parts[:i]) + ".py"
                found = [p for p in self.names[PurePosixPath(module).name]
                         if p == module or p.endswith("/" + module)]
                if found:
                    candidates = found
                    name = "::".join([*parts[i:], name])
                    break
            if re.fullmatch(r"test\w*", method):
                # Objective-C methods come without parentheses. A Python file of the same name wins only if it holds the test.
                native = f"{re.split(r'[/.]', source)[-1]}::{method}"
                found = self._native(native, "objective-c")
                if found and not any(TestIndex({path: self.text(path)}).declared(path)[0][name] for path in candidates):
                    candidates, name = found, native
        if len(candidates) == 1 and name and len(name) <= 4096:
            return candidates[0], name
        return None


def _identity(root):
    common = _git(root, "rev-parse", "--git-common-dir")
    return (root / common).resolve() if common else None


def _origin(root):
    return github_repo(root) or _git(root, "remote", "get-url", "origin")


def record_root(root, project=None):
    identity = _identity(root)
    if identity is None:
        raise ValueError("results require a Git repository")
    origin = _origin(root)
    same, copies = [], []
    for entry in hub_registry.load():
        if _identity(entry.root) == identity:
            same.append(entry)
        elif origin and _origin(entry.root) == origin:
            copies.append(entry)
    matches = same or copies
    if project:
        matches = [entry for entry in same + copies
                   if project in (entry.id, entry.name, str(entry.root))]
        if not matches:
            raise ValueError("no matching registered project")
    if len(matches) > 1:
        raise ValueError("several registered projects match; use --project")
    if matches:
        return matches[0].root.resolve()
    worktrees = _git(root, "worktree", "list", "--porcelain").splitlines()
    if not worktrees or not worktrees[0].startswith("worktree "):
        raise ValueError("cannot find the main checkout")
    return Path(worktrees[0][9:]).resolve()


def read_record(root):
    path = root / RECORD
    if not path.resolve().is_relative_to(root.resolve()) or path.is_symlink():
        raise ValueError("invalid test result record path")
    try:
        with _open(path) as stream:
            raw = json.loads(b"".join(_chunks(stream)))
    except FileNotFoundError:
        return []
    except (RecursionError, UnicodeError, ValueError) as error:
        raise ValueError("unreadable test result record") from error
    if not isinstance(raw, dict) or type(raw.get("schema")) is not int or raw["schema"] != 1 or not isinstance(raw.get("results"), list):
        raise ValueError("invalid test result record")
    entries = raw["results"]
    if len(entries) > MAX_ENTRIES:
        raise ValueError("test result record exceeds 50,000 entries")
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"file", "name", "target", "result", "commit", "at", "seconds", "blob"}:
            raise ValueError("invalid test result entry")
        if not all(isinstance(entry[k], str) for k in ("file", "name", "target", "result", "commit", "at", "blob")):
            raise ValueError("invalid test result entry")
        path = PurePosixPath(entry["file"])
        at = parse_stamp(entry["at"])
        seconds = entry["seconds"]
        if (path.is_absolute() or ".." in path.parts or "\\" in entry["file"] or not is_test_file(entry["file"])
                or len(entry["name"]) > 4096 or not entry["name"] or not TARGET.fullmatch(entry["target"])
                or entry["result"] not in CASE_ORDER or not OID.fullmatch(entry["commit"])
                or not OID.fullmatch(entry["blob"]) or at is None
                or seconds is not None and (type(seconds) not in (int, float) or _seconds(seconds) is None)):
            raise ValueError("invalid test result entry")
        entry["at"] = at.isoformat(timespec="microseconds")
        key = _key(entry)
        if key in seen:
            raise ValueError("duplicate test result entry")
        seen.add(key)
    return entries


def _key(entry):
    return entry["file"], entry["name"], entry["target"]


def _join(previous, new, order, duration=sum):
    if previous is None:
        return new
    both = (previous["seconds"], new["seconds"])
    seconds = None if None in both else duration(both)
    return {**new, "result": max((previous["result"], new["result"]), key=order.get),
            "seconds": _seconds(seconds), "at": max(previous["at"], new["at"])}


def _gone(entries, joined, resolver):
    """Older results of tests that the tested files no longer hold: renamed or removed."""
    newest, texts = {}, {}
    for (file, _, target), entry in joined.items():
        newest[file, target] = max(newest.get((file, target), entry["at"]), entry["at"])
    for key, entry in entries.items():
        at = newest.get((key[0], key[2]))
        if key in joined or at is None or parse_stamp(entry["at"]) >= parse_stamp(at):
            continue
        if key[0] not in texts:
            texts[key[0]] = resolver.text(key[0]).replace("\\", "")
        if re.split(r"::| > | › ", key[1])[-1].replace("\\", "") not in texts[key[0]]:
            yield key


def add(root, files, commit, target, project=None):
    target = target_name(target)
    root = _project_root(Path(root))
    commit = tested_commit(root, commit)
    destination = record_root(root, project)
    resolver = Resolver(root, _tree(root, commit))
    now = datetime.now(timezone.utc)
    joined = {}
    unmatched = 0
    for path in files:
        cases, stamp = parse_file(Path(path), now)
        per_file = {}
        for case in cases:
            if case.result is None:
                continue
            resolved = resolver.resolve(case)
            if not resolved:
                unmatched += 1
                continue
            file, name = resolved
            entry = {"file": file, "name": name, "target": target, "result": case.result,
                     "commit": commit, "at": stamp.isoformat(timespec="microseconds"),
                     "seconds": case.seconds, "blob": resolver.tree[file]}
            key = _key(entry)
            per_file[key] = _join(per_file.get(key), entry, CASE_ORDER)
        for key, entry in per_file.items():
            # The files of one run are often the same tests side by side.
            joined[key] = _join(joined.get(key), entry, FILE_ORDER, max)
        if len(joined) > MAX_ENTRIES:
            raise ValueError("test result record exceeds 50,000 entries")
    path = destination / RECORD
    if not path.resolve().is_relative_to(destination) or path.is_symlink():
        raise ValueError("invalid test result record path")
    path.parent.mkdir(parents=True, exist_ok=True)
    counts = Counter()
    with exclusive_file_lock(path.with_name(f".{path.name}.lock")):
        entries = {_key(entry): entry for entry in read_record(destination)}
        gone = list(_gone(entries, joined, resolver))
        for key in gone:
            del entries[key]
        for key, entry in joined.items():
            if key not in entries or parse_stamp(entry["at"]) >= parse_stamp(entries[key]["at"]):
                entries[key] = entry
                counts[entry["result"]] += 1
        if len(entries) > MAX_ENTRIES:
            raise ValueError("test result record exceeds 50,000 entries")
        data = json.dumps({"schema": 1, "results": list(entries.values())}, ensure_ascii=False, allow_nan=False).encode("utf-8")
        if len(data) + 1 > MAX_BYTES:
            raise ValueError("test result record exceeds 64 MB")
        if counts or gone:
            hub_registry.atomic_write(path, data + b"\n")
    return counts, unmatched


def _offer(args):
    """The results stand on their own: what goes wrong here is said, and changes nothing about them."""
    from .review_offer import offer
    from .testing_page import try_rewrite
    project = None
    try:
        root = _project_root(Path(args.root))
        project = record_root(root, args.project)
        offered = offer(project, args.commit, args.target)
    except (OSError, ValueError, TypeError, AttributeError, RuntimeError) as error:
        print(f"results: recorded, but not every review row could be offered: {error}")
        offered = 0
    if project is not None:
        try_rewrite(project, "results")
    if offered:
        print(f"{offered} review {'row is' if offered == 1 else 'rows are'} ready for the owner on this build.")


def command(args):
    try:
        # Named once: a commit made meanwhile must not change what the offer is about.
        args.commit = tested_commit(_project_root(Path(args.root)), args.commit)
        counts, unmatched = add(args.root, args.files, args.commit, args.target, args.project)
    except (OSError, ValueError, TypeError, AttributeError, OverflowError, RuntimeError) as error:
        print(f"results: {error}")
        return 2
    print(summary(counts, unmatched))
    _offer(args)
    return 0


def summary(counts, unmatched):
    return (f"Recorded {counts['passed']} passed, {counts['failed']} failed, "
            f"{counts['skipped']} skipped; {unmatched} results matched no single test file.")
