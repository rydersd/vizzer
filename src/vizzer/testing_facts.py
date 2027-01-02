"""Facts about testing, derived from supplied records without I/O."""
from __future__ import annotations

import ast
from collections import Counter, defaultdict
from datetime import date, datetime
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
_FILE = re.compile(r"(?:test_\w+\.py|\w+_test\.py|.+\.(?:test|spec)\.tsx?|.+\.test\.mjs|.+Tests?\.swift)$")
_PATH = r"(?:[\w./-]+/)?[\w.-]+\.(?:py|tsx?|mjs|jsx?|swift)"
_REFERENCE = re.compile(rf"{_PATH}(?:::[^`\n]+|:[\w]+)?|\b(?:\w+Tests?(?:::|\.|/)\w+|\w+(?:::|\.|/)test\w+)\b")
_PLAIN_REFERENCE = re.compile(rf"{_PATH}(?:::[^\s,;`]+|:[\w]+)?|\b(?:\w+Tests?(?:::|\.|/)\w+|\w+(?:::|\.|/)test\w+)\b")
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
                and PurePosixPath(path).suffix in {".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".swift"}))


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
    else:
        found = [match[match.lastindex] for match in _SCRIPT.finditer(text) if match.lastindex]
        names = [{name} for name in found if "${" not in name]
        uncertain = (len(re.findall(r"\b(?:test|it)\s*(?:\(|\.)", text)) > len(names))
    return names, uncertain


class TestIndex:
    """Looks a selector up. A file is parsed only when a selector could be in it."""

    def __init__(self, files: dict[str, str | None] | None):
        self.available = files is not None
        self.texts = files or {}
        self.parsed = {}
        self.held = {}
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
            paths = self.holders(*words[:-1]) if len(words) > 1 else self.texts
            self.held[words] = [path for path in paths if self.texts[path] is None or words[-1] in self.texts[path]]
        return self.held[words]

    def match(self, selector: str) -> str:
        if not self.available:
            return "unknown"
        path, _, name = selector.partition("::")
        if not name and ":" in path:
            path, _, name = path.partition(":")
        if name.isdigit():
            name = ""  # a line number
        if re.fullmatch(_PATH, path):
            path = PurePosixPath(path).as_posix()
            candidates = [path] if path in self.texts else [
                known for known in self.basenames.get(PurePosixPath(path).name, []) if known.endswith("/" + path)]
            if not candidates:
                return "missing"
            if len(candidates) != 1:
                return "unknown"
            counts, uncertain = self.declared(candidates[0])
            if not name:
                return "named" if counts else "unknown"
            count = counts[name]
        else:
            # Swift test plans write target/class/test or target/class; the target is no part of the source.
            parts = re.split(r"::|[./]", selector)
            found = [self.declared(path) for path in self.holders(*parts[-2:])]
            count = sum(counts["::".join(parts[-2:])] for counts, _ in found)
            if not count and re.search(r"Tests?$", parts[-1]):
                holders = self.holders(parts[-1])
                found = [self.declared(path) for path in holders]
                # Swift extensions may spread one class over the files of a folder.
                count = len({PurePosixPath(path).parent for path, (counts, _) in zip(holders, found) if counts[parts[-1]]})
            uncertain = any(unsure for _, unsure in found)
        if count == 1:
            return "named"
        return "unknown" if count > 1 or uncertain or "[" in name else "missing"


def machine_state(text: str | None, index: TestIndex) -> tuple[str, list[dict]]:
    if text is None:
        return "unknown", []
    tests = [{"name": name, "state": index.match(name)} for name in named_tests(text)]
    states = {test["state"] for test in tests}
    state = ("not checked" if not tests else "test missing" if "missing" in states else
             "unknown" if "unknown" in states else "named, no results yet")
    return state, tests


def review_rows(state: dict | None) -> dict[str, list[dict]]:
    rows = defaultdict(list)
    for plan in (state or {}).get("plans", []):
        for row in plan["rows"]:
            rows[row["source"]["itemId"]].append({**row, "plan": plan["id"],
                "key": f"{plan['id']}/{plan['fingerprint']}/{row['id']}"})
    return rows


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


def owner_state(rows: list[dict], merges: list[Merge], oldest: datetime | None,
                available: bool) -> tuple[str, str, datetime | None, list[dict]]:
    events = [row["latest"]["owner"] for row in rows if row["latest"].get("owner")
              and row["latest"]["owner"]["actor"]["kind"] == "owner"]
    verdicts = [{"verdict": event["verdict"], "at": event["recordedAt"]} for event in events]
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
            later = [merge.at for merge in merges if merge.at > at]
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
    if owner == "out of date" or owner == "failed" and any(merge.at > verdict_at for merge in merges):
        reasons.append(REASONS[3])
    if owner == "ready" and any((today - date.fromisoformat(dates[row["key"]])).days > 14
                                for row in rows if ready_row(row) and row["key"] in dates):
        reasons.append(REASONS[4])
    return reasons


def area_totals(stories: list[dict]) -> dict:
    return {"machines": dict(Counter(story["machine"] for story in stories)),
            "you": dict(Counter(story["owner"] for story in stories if story["owner"] is not None)),
            "blindSpots": sum(bool(story["reasons"]) for story in stories),
            "unknownBlindSpots": sum(not story["reasons"] and bool(story["uncertainReasons"]) for story in stories)}


def story_facts(item, text: str | None, index: TestIndex, rows: list[dict],
                merges: list[Merge], oldest: datetime | None, reviews: bool,
                reviews_known: bool, dates: dict, today: date, unknown_since=(),
                product_known: bool = True, recorded=()) -> dict:
    machine, tests = machine_state(text, index)
    owner = None
    detail = ""
    at = None
    verdicts = []
    checked = None
    visible = text is None or not re.search(r"(?:^\s*>?\s*|·\s*)Visible:\s*no\s*(?:$|·)", text, re.I | re.M)
    if reviews and visible:
        owner, detail, at, verdicts = owner_state(rows, merges, oldest, reviews_known)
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
    if text is None:
        uncertain_reasons.append(REASONS[0])
    if machine == "unknown":
        uncertain_reasons.append(REASONS[1])
    if owner == "unknown":
        uncertain_reasons.extend(REASONS[2:])
    if owner == "failed" and (oldest is None or oldest > at) and REASONS[3] not in reasons:
        uncertain_reasons.append(REASONS[3])
    if owner == "nothing to judge" and (oldest is None or not product_known) and REASONS[2] not in reasons:
        uncertain_reasons.append(REASONS[2])
    if owner == "ready" and REASONS[4] not in reasons and any(
            ready_row(row) and (row["key"] not in dates or row["key"] in unknown_since) for row in rows):
        uncertain_reasons.append(REASONS[4])
    return {"id": item.id, "title": item.title, "machine": machine, "tests": tests,
            "owner": owner, "ownerDetail": detail, "verdicts": verdicts, "checked": checked,
            "reasons": reasons, "uncertainReasons": uncertain_reasons}
