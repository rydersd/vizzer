"""Facts about testing, derived from supplied records without I/O."""
from __future__ import annotations

import ast
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import PurePosixPath
import re
import warnings

from .velocity import Merge, TEST_SEGMENT, parse_stamp


REASONS = (
    "no test is named",
    "the named test does not exist",
    "product source changed with no review row",
    "checked, then changed",
    "ready for you for more than 14 days",
)
FAIL_REASON = "a fail with nothing recorded after it"
NO_RUN_REASON = "a test exists, and no run is recorded"
BLIND_ORDER = (FAIL_REASON, *REASONS[:4], NO_RUN_REASON, REASONS[4])
MACHINE_ORDER = ("not checked", "test missing", "failed", "not run", "out of date", "unknown", "passed")
_FILE = re.compile(r"(?:test_\w+\.py|\w+_test\.py|.+\.(?:test|spec)\.tsx?|.+\.test\.mjs|.+Tests?\.swift|.+Tests?(?:\+.+)?\.mm?)$")
_PATH = r"(?:[\w./-]+/)?[\w.-]+\.(?:py|tsx?|mjs|jsx?|swift|mm?\b)"
_REFERENCE = re.compile(rf"{_PATH}(?:::[^`\n]+|:[\w]+)?|\b(?:(?:\w+/)?\w+Tests?(?:::|\.|/)\w+|\w+(?:::|\.|/)test\w+|(?:\w+/)?(?!(?:XC|XCUI|Unit|UI)Tests?\b)\w+Tests?)\b")
_PLAIN_REFERENCE = re.compile(rf"{_PATH}(?:::[^\s,;`]+|:[\w]+)?|\b(?:(?:\w+/)?\w+Tests?(?:::|\.|/)\w+|\w+(?:::|\.|/)test\w+|(?:\w+/)?(?!(?:XC|XCUI|Unit|UI)Tests?\b)\w+Tests?)\b")
_SECTION = re.compile(r"^(?:named tests?|tests?|testing|test plan\b.*|test cases\b.*|acceptance\b.*|evidence\b.*)$", re.I)


def named_tests(text: str) -> list[str]:
    """Read selectors only in test/acceptance sections, including subsections."""
    names = {}
    section_level = None
    for line in text.splitlines():
        heading = re.match(r"^(#{1,6})\s+(.+?)\s*#*\s*$", line)
        if heading:
            level = len(heading[1])
            if _SECTION.fullmatch(heading[2]):
                section_level = min(level, section_level) if section_level is not None else level
            elif section_level is not None and level <= section_level:
                section_level = None
            continue
        if section_level is None:
            continue
        # Quoted code spans preserve Playwright names containing spaces.
        for part in re.finditer(r"`[^`]*`|[^`]+", line):
            quoted = part[0].startswith("`")
            pattern = _REFERENCE if quoted else _PLAIN_REFERENCE
            for match in pattern.finditer(part[0]):
                start, end = part.start() + match.start(), part.start() + match.end()
                prefix = line[:start].rstrip(" `")
                suffix = line[end:].lstrip(" `")
                if re.search(r"\(planned\)\s*$", prefix, re.I) or re.match(r"\(planned\)", suffix, re.I):
                    continue
                name = match[0].strip() if quoted else match[0].strip().rstrip(".,;)")
                path = name.split(":", 1)[0]
                if not re.fullmatch(_PATH, path) or is_test_file(path) or "::" in name:
                    names[name] = None
    return list(names)


def is_test_file(path: str) -> bool:
    parts = PurePosixPath(path).parts
    return bool(parts and (_FILE.fullmatch(parts[-1]) or
                any(TEST_SEGMENT.search(part) for part in parts[:-1])
                and PurePosixPath(path).suffix in {".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".swift", ".m", ".mm"}))


def _python_tests(nodes, scopes=()):
    """Tests at the top of a module or in its classes; text in strings is no test."""
    for node in nodes:
        if isinstance(node, ast.ClassDef):
            yield from _python_tests(node.body, (*scopes, node.name))
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if node.name.startswith("test"):
                yield {node.name} | {part for scope in scopes for part in (scope, f"{scope}::{node.name}")}
        else:
            for field in ("body", "orelse", "finalbody"):
                inner = getattr(node, field, None)
                if isinstance(inner, list):
                    yield from _python_tests(inner, scopes)
            for handler in getattr(node, "handlers", []):
                yield from _python_tests(handler.body, scopes)


# Read from left to right, so a call inside a comment or a string is consumed with it. No part can match in two ways.
_SCRIPT = re.compile(
    r"""//[^\n]*|/\*(?:(?!\*/)[\s\S])*(?:\*/)?"""
    r"""|\b(?:test|it)\s*\(\s*(?:"([^"\\\n]*(?:\\.[^"\\\n]*)*)"|'([^'\\\n]*(?:\\.[^'\\\n]*)*)'|`([^`\\]*(?:\\[\s\S][^`\\]*)*)`)\s*[,)]"""
    r"""|"[^"\\\n]*(?:\\.[^"\\\n]*)*"?|'[^'\\\n]*(?:\\.[^'\\\n]*)*'?|`[^`\\]*(?:\\[\s\S][^`\\]*)*`?""")


# Comments and strings are consumed first, so a test inside them is none. Interfaces only declare.
_OBJECTIVE_C = re.compile(
    r"""//[^\n]*|/\*(?:(?!\*/)[\s\S])*(?:\*/)?|\bR"(\w{0,16})\((?:(?!\)\1")[\s\S])*(?:\)\1")?"""
    r"""|"[^"\\\n]*(?:\\(?:\r\n|[\s\S])[^"\\\n]*)*"?|'[^'\\\n]*(?:\\.[^'\\\n]*)*'?"""
    r"""|(?P<declares>@interface\b|@protocol[ \t]+\w+[ \t]*(?=[<\r\n]))"""
    r"""|@implementation[ \t]+(?P<type>\w+)|(?P<end>@end)\b"""
    r"""|^[ \t]*-[ \t]*\([ \t]*void[ \t]*\)[ \t]*(?P<test>test\w*)(?=\s*(?:\{|//|/\*))""", re.M)


def _included_class(path: str) -> str:
    """The class whose body includes this file, by the naming habit "Class+Part.inc.mm"."""
    match = re.match(r"(\w+)\+.*\.inc\.mm?$", PurePosixPath(path).name)
    return match[1] if match else ""


def test_bundles(texts) -> set[str]:
    """Names that stories write in front of a class: a bundle of tests, which is no test itself."""
    return {name for text in texts for name in re.findall(r"(?<![\w/])(\w+Tests?)/\w+/test\w", text or "")}


def _declarations(path: str, text: str) -> tuple[list[set[str]], bool]:
    suffix = PurePosixPath(path).suffix
    names = []
    if suffix == ".py":
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                names = list(_python_tests(ast.parse(text).body))
        except (SyntaxError, ValueError, RecursionError, MemoryError):
            return [], True
        uncertain = bool(re.search(r"parametrize|(?:setattr|globals|locals|exec)\s*\(|pytest_generate_tests", text))
    elif suffix == ".swift":
        scopes = []  # (indentation, type), so a helper type inside a test class does not hide it
        pending = False
        for line in text.splitlines():
            if not line.strip() or line.lstrip().startswith("//"):
                continue
            indent = len(line) - len(line.lstrip())
            while scopes and indent <= scopes[-1][0]:
                scopes.pop()
            if re.search(r"@Test\b", line):
                pending = True
            function = re.search(r"\bfunc\s+(\w+)\s*\(", line)
            if function:
                name = function[1]
                if pending or name.startswith("test"):
                    names.append({name} | {part for _, scope in scopes for part in (scope, f"{scope}::{name}")})
                pending = False
            scope = re.search(r"\b(?:class|struct|enum|actor|extension)\s+(\w+)", line)
            if scope and not function:
                scopes.append((indent, scope[1]))
        uncertain = bool(re.search(r"@Test\s*\(|#(?:if|define)", text))
    elif suffix in (".m", ".mm"):
        included = _included_class(path)
        scope = included or None
        for match in _OBJECTIVE_C.finditer(text):
            if match["declares"]:
                scope = None
            elif match["type"] or match["end"]:
                scope = match["type"] or included or None
            elif match["test"] and scope:
                names.append({match["test"], scope, f"{scope}::{match['test']}"})
        uncertain = bool(re.search(r"class_addMethod|testInvocations", text))
    else:
        found = [match[match.lastindex] for match in _SCRIPT.finditer(text) if match.lastindex]
        names = [{name} for name in found if "${" not in name]
        uncertain = (len(re.findall(r"\b(?:test|it)\s*(?:\(|\.)", text)) > len(names))
    return names, uncertain


class TestIndex:
    """Looks a selector up. A file is parsed only when a selector could be in it."""

    def __init__(self, files: dict[str, str | None] | None):
        self.available = files is not None
        # An included file need not name its class, and is looked up by it.
        self.texts = {path: f"{text}\n// {_included_class(path)}" if text is not None and _included_class(path) else text
                      for path, text in (files or {}).items()}
        self.parsed = {}
        self.held = {}
        self.words = None
        self.bundles = set()
        self.vocabulary = ""
        self.basenames = defaultdict(list)
        for path in self.texts:
            self.basenames[PurePosixPath(path).name].append(path)

    def declared(self, path: str) -> tuple[Counter, bool]:
        if path not in self.parsed:
            text = self.texts[path]
            declarations, uncertain = _declarations(path, text) if text is not None else ([], True)
            counts = Counter(alias for aliases in declarations for alias in aliases)
            # A class holds several tests and is still one name.
            methods = {alias.split("::")[-1] for aliases in declarations for alias in aliases if "::" in alias}
            classes = {alias.split("::")[0] for aliases in declarations for alias in aliases if "::" in alias}
            counts.update({name: 1 - counts[name] for name in classes - methods})
            self.parsed[path] = (counts, uncertain)
        return self.parsed[path]

    def holders(self, *words: str) -> list[str]:
        """Files that hold all words, and the ones that cannot be read."""
        if words not in self.held:
            if len(words) == 1 and re.fullmatch(r"\w+", words[0]):
                within = self._within(words[0])
                self.held[words] = [path for path in self.texts if path in within]
            else:
                paths = self.holders(*words[:-1]) if len(words) > 1 else self.texts
                self.held[words] = [path for path in paths if self.texts[path] is None or words[-1] in self.texts[path]]
        return self.held[words]

    def _within(self, part: str) -> set[str]:
        """Files with the part anywhere in a word: a large project names thousands, too many to search every text for each."""
        if self.words is None:
            self.words = defaultdict(list)
            for path, text in self.texts.items():
                for word in set(re.findall(r"\w+", text or "")):
                    self.words[word].append(path)
            self.vocabulary = "\n".join(self.words)
        found = {path for path, text in self.texts.items() if text is None}
        at = self.vocabulary.find(part)
        while at >= 0:
            end = self.vocabulary.find("\n", at)
            end = len(self.vocabulary) if end < 0 else end
            found.update(self.words[self.vocabulary[self.vocabulary.rfind("\n", 0, at) + 1:end]])
            at = self.vocabulary.find(part, end)
        return found

    def selection(self, selector: str):
        """Return the declaration state, candidate files and name for result matching."""
        if not self.available:
            return "unknown", [], ""
        path, _, name = selector.partition("::")
        if not name and ":" in path:
            path, _, name = path.partition(":")
        if name.isdigit():
            name = ""
        if re.fullmatch(_PATH, path):
            path = PurePosixPath(path).as_posix()
            candidates = [path] if path in self.texts else [
                known for known in self.basenames.get(PurePosixPath(path).name, []) if known.endswith("/" + path)]
            if not candidates:
                return "missing", [], name
            if len(candidates) != 1:
                return "unknown", [], name
            counts, uncertain = self.declared(candidates[0])
            if not name:
                return ("named" if counts else "unknown"), candidates, name
            count = counts[name]
        else:
            # Swift plans may prefix a class/test selector with the target.
            parts = re.split(r"::|[./]", selector)
            name = "::".join(parts[-2:])
            holders = self.holders(*parts[-2:])
            found = [self.declared(path) for path in holders]
            count = sum(counts[name] for counts, _ in found)
            if (not count or len(parts) == 1) and re.search(r"Tests?$", parts[-1]):
                name = parts[-1]
                holders = self.holders(name)
                found = [self.declared(path) for path in holders]
                held = [path for path, (counts, _) in zip(holders, found) if counts[name]]
                count = len({PurePosixPath(path).parent for path in held if not _included_class(path)}) or min(1, len(held))
            uncertain = any(unsure for _, unsure in found)
            candidates = [path for path, (counts, _) in zip(holders, found) if counts[name]]
        state = "named" if count == 1 else "unknown" if count > 1 or uncertain or "[" in name else "missing"
        return state, candidates, name

    def match(self, selector: str) -> str:
        return self.selection(selector)[0]


def result_aliases(path, name):
    parts = name.split("::")
    if PurePosixPath(path).suffix in (".py", ".swift", ".m", ".mm") and len(parts) > 1:
        return {name, parts[-1], *parts[:-1], *(f"{scope}::{parts[-1]}" for scope in parts[:-1])}
    return {name, re.split(r" > | › ", name)[-1]}


class ResultIndex:
    """Index recorded tests by file and selector alias once per refresh."""

    def __init__(self, results=()):
        self.available = results is not None
        self.by_name = defaultdict(list)
        self.targets = set()
        self.newest = {}
        self.paths = defaultdict(set)
        newest_times = {}
        for result in results or ():
            target = result["target"]
            self.targets.add(target)
            at = parse_stamp(result["at"])
            if target not in newest_times or at >= newest_times[target]:
                newest_times[target] = at
                self.newest[target] = result
            self.paths[PurePosixPath(result["file"]).name].add(result["file"])
            for name in result_aliases(result["file"], result["name"]) | {""}:
                self.by_name[result["file"], name].append(result)

    def matching(self, files, name):
        return [entry for path in files for entry in self.by_name.get((path, name), ())]


def _whole_class(test, entries):
    """A selector that names a class needs a result for each of its tests."""
    return not test["classMethods"] or set(test["classMethods"]).issubset(
        (entry["file"], alias) for entry in entries for alias in result_aliases(entry["file"], entry["name"]))


def _target_state(tests, target, merges, covered, blobs, available):
    if not tests:
        return "not checked", ""
    states = {test["state"] for test in tests}
    entries = [[entry for entry in test["results"] if entry["target"] == target] for test in tests]
    if "missing" in states:
        return "test missing", ""
    if any(entry["result"] == "failed" for group in entries for entry in group):
        return "failed", ""
    if not available:
        return "unknown", "test result record is unreadable"
    for test, group in zip(tests, entries):
        if test["state"] != "named":
            continue
        actual = {(entry["file"], entry["name"]) for entry in group}
        expected = {(entry["file"], entry["name"]) for entry in test["results"]}
        if (not group or actual != expected or any(entry["result"] == "skipped" for entry in group)
                or not _whole_class(test, group)):
            return "not run", ""
    if "unknown" in states:
        return "unknown", "a named test cannot be identified"
    detail = ""
    stale = False
    for group in entries:
        for entry in group:
            coverage = covered.get(entry["commit"], "tested commit unavailable")
            blob = blobs.get(entry["file"])
            if isinstance(coverage, str):
                detail = coverage
            elif any(merge.number not in coverage for merge in merges):
                stale = True
            if blob is None:
                detail = detail or "test file cannot be read"
            elif blob != entry["blob"]:
                stale = True
    if detail:
        return "unknown", detail
    return ("out of date" if stale else "passed"), ""


def machine_state(text: str | None, index: TestIndex, results=None, merges=(), covered=None, blobs=None):
    """Return an overall state and selectors with their recorded results."""
    if text is None:
        return "unknown", []
    results = results if isinstance(results, ResultIndex) else ResultIndex(() if results is None else results)
    selectors = [name for name in named_tests(text) if name not in index.bundles or index.match(name) != "missing"]
    return machine_selectors(selectors, index, results, merges, covered, blobs)


def machine_selectors(selectors, index, results, merges=(), covered=None, blobs=None):
    tests = []
    for selector in selectors:
        state, files, name = index.selection(selector)
        if state == "missing" and not files:
            path = selector.split(":", 1)[0]
            candidates = [known for known in results.paths.get(PurePosixPath(path).name, ())
                          if known == path or known.endswith("/" + path)]
            if len(candidates) == 1:
                files = candidates
        entries = results.matching(files, name) if state != "unknown" else []
        methods = [(path, alias) for path in files if path in index.texts and name and "::" not in name
                   for alias in index.declared(path)[0] if alias.startswith(name + "::")]
        tests.append({"name": selector, "state": state, "results": entries, "classMethods": methods})
    if not tests:
        return "not checked", tests
    targets = {entry["target"] for test in tests for entry in test["results"]}
    states = [_target_state(tests, target, merges, covered or {}, blobs or {}, results.available)[0]
              for target in targets or {None}]
    return min(states, key=MACHINE_ORDER.index), tests


def passed_on(tests, target, commit):
    """Every test passed on this very commit, so what changed since does not matter to who judges that build."""
    found = [[entry for entry in test["results"] if entry["target"] == target] for test in tests]
    return bool(commit and found) and all(
        test["state"] == "named" and entries and _whole_class(test, entries)
        and all(entry["commit"] == commit and entry["result"] == "passed" for entry in entries)
        for test, entries in zip(tests, found))


def machine_targets(tests, merges, covered, blobs, available, targets=None):
    return {target: dict(zip(("state", "detail"), _target_state(tests, target, merges, covered, blobs, available)))
            for target in (targets if targets is not None else sorted({entry["target"] for test in tests for entry in test["results"]}))}


def review_rows(state: dict | None) -> dict[str, list[dict]]:
    rows = defaultdict(list)
    for plan in (state or {}).get("plans", []):
        for row in plan["rows"]:
            rows[row["source"]["itemId"]].append({**row, "plan": plan["id"], "mainJob": bool(plan.get("mainJobs")),
                "key": f"{plan['id']}/{plan['fingerprint']}/{row['id']}"})
    return rows


def target_runs(row):
    if "latestByTarget" in row:
        return row["latestByTarget"]
    targets = {}
    for kind, event in row["latest"].items():
        targets.setdefault(event.get("target", ""), {})[kind] = event
    return targets


def rows_on_target(rows, target):
    return [{**row, "key": f"{row['key']}/{target}" if target else row["key"],
             "latest": target_runs(row).get(target, {})} for row in rows]


def ready_row(row: dict) -> bool:
    # The existing review page opens owner validation after an agent run.
    agent = row["latest"].get("agent")
    return bool(agent and agent["actor"]["kind"] == "agent" and not row["latest"].get("owner"))


def ready_dates(rows: dict[str, list[dict]], previous: dict, today: date) -> dict:
    return {row["key"]: min(previous.get(row["key"], today.isoformat()), today.isoformat())
            for group in rows.values() for row in group if ready_row(row)}


def recorded_rows(rows: dict[str, list[dict]], previous: set[str]) -> set[str]:
    """The rows that have a record, or had one when this was last asked."""
    return {row["key"] for group in rows.values() for row in group if row["latest"] or row["key"] in previous}


def unseen_merges(merges, event, covered):
    """The merges this verdict did not see: not in the build it names, or later if the build says nothing."""
    inside = (covered or {}).get(event.get("commit"))
    if inside is None or isinstance(inside, str):
        at = parse_stamp(event["recordedAt"])
        return [merge for merge in merges if merge.at > at]
    return [merge for merge in merges if merge.number not in inside]


def owner_state(rows: list[dict], merges: list[Merge], oldest: datetime | None,
                available: bool, covered=None) -> tuple[str, str, datetime | None, list[dict]]:
    events = [row["latest"]["owner"] for row in rows if row["latest"].get("owner")
              and row["latest"]["owner"]["actor"]["kind"] == "owner"]
    verdicts = [{"verdict": event["verdict"], "at": event["recordedAt"],
                 **{field: event[field] for field in ("build", "commit", "target") if field in event}} for event in events]
    if not available:
        return "unknown", "review records unavailable", None, verdicts
    if not rows:
        return "nothing to judge", "no review row covers it", None, verdicts
    if events:
        if any(parse_stamp(event["recordedAt"]) is None for event in events):
            return "unknown", "review date is unreadable", None, verdicts
        newest = max(events, key=lambda event: parse_stamp(event["recordedAt"]))
        at = parse_stamp(newest["recordedAt"])
        verdict = newest["verdict"]
        if verdict == "fail":
            return "failed", f"you recorded a fail on {at:%d %b}", at, verdicts
        if verdict == "pass":
            later = [merge.at for merge in unseen_merges(merges, newest, covered)]
            if later:
                return "out of date", f"changed on {max(later):%d %b}, you judged it on {at:%d %b}", at, verdicts
            if oldest is None or oldest > at:
                return "unknown", "cannot tell whether your verdict is still current", at, verdicts
            return "passed", f"you passed it on {at:%d %b}", at, verdicts
        if verdict == "skipped":
            return "skipped", "you skipped it", at, verdicts
        return "held", "you recorded a block", at, verdicts
    if any(ready_row(row) for row in rows):
        return "ready", "an agent recorded the row", None, verdicts
    return "held", "waiting for an agent to record the row", None, verdicts


def blind_spots(machine: str, owner: str | None, rows: list[dict], merges: list[Merge],
                verdict_at: datetime | None, dates: dict, today: date) -> list[str]:
    reasons = []
    if machine == "not checked":
        reasons.append(REASONS[0])
    if machine == "test missing":
        reasons.append(REASONS[1])
    if owner == "nothing to judge" and any(merge.visible and (verdict_at is None or merge.at > verdict_at) for merge in merges):
        reasons.append(REASONS[2])
    if machine == "out of date" or owner == "out of date" or owner == "failed" and any(merge.at > verdict_at for merge in merges):
        reasons.append(REASONS[3])
    if owner == "ready" and any((today - date.fromisoformat(dates[row["key"]])).days > 14
                                for row in rows if ready_row(row) and row["key"] in dates):
        reasons.append(REASONS[4])
    return reasons


def area_totals(stories: list[dict], targets=()) -> dict:
    baseline = Counter(story["machineWithoutResult"] for story in stories)
    per_target = {target: baseline.copy() for target in targets}
    for story in stories:
        for target, value in story["machineTargets"].items():
            if target in per_target:
                counts = per_target[target]
                counts[story["machineWithoutResult"]] -= 1
                counts[value["state"]] += 1
    per_target = {target: dict(+counts) for target, counts in per_target.items()}
    return {"machines": dict(Counter(story["machine"] for story in stories)),
            "machineTargets": per_target,
            "you": dict(Counter(story["owner"] for story in stories if story["owner"] is not None)),
            "blindSpots": sum(bool(story["reasons"]) for story in stories),
            "unknownBlindSpots": sum(not story["reasons"] and bool(story["uncertainReasons"]) for story in stories)}


def story_facts(item, text: str | None, index: TestIndex, rows: list[dict],
                merges: list[Merge], oldest: datetime | None, reviews: bool,
                reviews_known: bool, dates: dict, today: date, unknown_since=(),
                product_known: bool = True, recorded=(), results=None, covered=None, blobs=None) -> dict:
    results = results if isinstance(results, ResultIndex) else ResultIndex(() if results is None else results)
    machine, tests = machine_state(text, index, results, merges, covered, blobs)
    targets = machine_targets(tests, merges, covered or {}, blobs or {}, results.available)
    owner = None
    detail = ""
    at = None
    verdicts = []
    checked = None
    visible = text is None or not re.search(r"(?:^\s*>?\s*|·\s*)Visible:\s*no\s*(?:$|·)", text, re.I | re.M)
    if reviews and visible:
        owner, detail, at, verdicts = owner_state(rows, merges, oldest, reviews_known, covered)
        if text is not None:
            checked = any(row.get("ownerChecked", False) for row in rows) or any(
                verdict["verdict"] in {"pass", "fail"} for verdict in verdicts)
            if not checked and not reviews_known:
                checked = None
        if text is None:
            owner, detail = "unknown", "story text unavailable"
        elif owner != "unknown" and any(row["key"] in recorded and not row["latest"] for row in rows):
            owner, detail, checked = "unknown", "its review record is gone", checked or None
        if owner == "ready":
            days = [dates[row["key"]] for row in rows if ready_row(row) and row["key"] in dates]
            detail += f"; first seen ready on {min(days)}" if days else "; not known since when"
            if days and any(row["key"] in unknown_since for row in rows if ready_row(row)):
                detail += "; earlier readiness unknown"
    reasons = blind_spots(machine, owner, rows, merges, at, dates, today)
    uncertain_reasons = []
    if any(target["state"] == "out of date" for target in targets.values()) and REASONS[3] not in reasons:
        reasons.append(REASONS[3])
    if results.targets:
        events = [row["latest"]["owner"] for row in rows if row["latest"].get("owner")
                  and row["latest"]["owner"]["actor"]["kind"] == "owner"]
        newest = max(events, key=lambda event: parse_stamp(event["recordedAt"]) or datetime.min.replace(tzinfo=timezone.utc), default=None)
        owner_fail = (owner == "failed" and newest and not newest.get("note", "").strip()
                      and at is not None and oldest is not None and oldest <= at
                      and not any(merge.at > at for merge in merges))
        if owner_fail or any(entry["result"] == "failed" for test in tests for entry in test["results"]):
            reasons.append(FAIL_REASON)
        elif owner == "unknown" or (owner == "failed" and newest and not newest.get("note", "").strip()
                                   and (oldest is None or oldest > at) and not any(merge.at > at for merge in merges)):
            uncertain_reasons.append(FAIL_REASON)
        if any(test["state"] == "named" and not test["results"] for test in tests):
            reasons.append(NO_RUN_REASON)
        elif any(test["state"] == "unknown" for test in tests):
            uncertain_reasons.append(NO_RUN_REASON)
    elif not results.available:
        uncertain_reasons.extend((FAIL_REASON, NO_RUN_REASON))
    reasons.sort(key=BLIND_ORDER.index)
    if text is None:
        uncertain_reasons.append(REASONS[0])
    if text is None or any(test["state"] == "unknown" for test in tests):
        uncertain_reasons.append(REASONS[1])
    if any(target["state"] == "unknown" for target in targets.values()) and REASONS[3] not in reasons:
        uncertain_reasons.append(REASONS[3])
    if owner == "unknown":
        uncertain_reasons.extend(REASONS[2:])
    if owner == "failed" and (oldest is None or oldest > at) and REASONS[3] not in reasons:
        uncertain_reasons.append(REASONS[3])
    if owner == "nothing to judge" and (oldest is None or not product_known) and REASONS[2] not in reasons:
        uncertain_reasons.append(REASONS[2])
    if owner == "ready" and REASONS[4] not in reasons and any(
            ready_row(row) and (row["key"] not in dates or row["key"] in unknown_since) for row in rows):
        uncertain_reasons.append(REASONS[4])
    without_result = ("unknown" if text is None else "not checked" if not tests else
                      "test missing" if any(test["state"] == "missing" for test in tests) else
                      "not run" if any(test["state"] == "named" for test in tests) else "unknown")
    if not results.available and without_result == "not run":
        without_result = "unknown"
    for test in tests:
        del test["classMethods"]
    return {"id": item.id, "title": item.title, "visible": visible, "machine": machine, "machineTargets": targets,
            "machineWithoutResult": without_result, "tests": tests,
            "owner": owner, "ownerDetail": detail, "verdicts": verdicts, "checked": checked,
            "reasons": reasons, "uncertainReasons": uncertain_reasons}
