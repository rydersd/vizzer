"""Named Tailscale computers and cached, read-only lists from their hubs."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import http.client
import ipaddress
import json
import re
import shutil
import socket
import subprocess
import threading
import time

from . import hub_facts, hub_registry
from .hub_questions import unique_keys

PORT = 8471
MAX_ANSWER = 4 * 1024 * 1024
INTERVAL = 10.0
TIMEOUT = 4.0


def tailscale_program():
    return next((program for program in (
        shutil.which("tailscale"), shutil.which("/usr/local/bin/tailscale"),
        shutil.which("/Applications/Tailscale.app/Contents/MacOS/Tailscale")) if program), None)


def tailscale_json(program, *args):
    if not program:
        raise hub_registry.HubError("Tailscale is not installed")
    try:
        result = subprocess.run([program, *args, "--json"], capture_output=True,
                                timeout=TIMEOUT, check=True)
        document = json.loads(result.stdout, object_pairs_hook=unique_keys)
        if document is None and args == ("serve", "status"):
            return {}  # no publication
        if not isinstance(document, dict):
            raise ValueError("expected an object")
        return document
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise hub_registry.HubError("Tailscale status could not be read") from exc


def network(program):
    """Return our identity and the untagged peers belonging to the same login."""
    status = tailscale_json(program, "status")
    users = status.get("User") or {}

    def identity(node):
        if not isinstance(node, dict) or node.get("Tags"):
            return None
        user = users.get(str(node.get("UserID")), {})
        login = user.get("LoginName")
        name = node.get("DNSName", "").rstrip(".").lower()
        if (not isinstance(login, str) or not login or login.startswith("tag:")
                or not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)*", name)):
            return None
        addresses = tuple(str(ipaddress.ip_address(ip)) for ip in node.get("TailscaleIPs", []))
        if not addresses:
            return None
        return {"name": name, "login": login, "addresses": addresses}

    try:
        if status.get("BackendState") != "Running" or not (own := identity(status.get("Self"))):
            raise hub_registry.HubError("Tailscale is signed out or has no owner login")
        peers = {}
        for node in (status.get("Peer") or {}).values():
            peer = identity(node)
            if peer and peer["login"] == own["login"] and peer["name"] != own["name"]:
                peers[peer["name"]] = peer
        return own, peers
    except hub_registry.HubError:
        raise
    except (ValueError, AttributeError, TypeError) as exc:
        raise hub_registry.HubError("Tailscale identity could not be read") from exc


def short_name(name):
    return name.split(".")[0]


def resolve_computer(name, peers):
    name = name.lower().rstrip(".")
    matches = [key for key in peers if name in (key, short_name(key))]
    if len(matches) != 1:
        raise hub_registry.HubError("Unknown or ambiguous computer: " + name +
                                    "; owner computers: " + (", ".join(sorted(peers)) or "none"))
    return matches[0]


def configure(action, name, off):
    if action == "share" and off:
        if name is not None:
            raise hub_registry.HubError("Use hub share --off without a computer")
    elif not name:
        raise hub_registry.HubError("A computer name is required")
    elif off:
        name = name.lower().rstrip(".")
    else:
        _, peers = network(tailscale_program())
        name = resolve_computer(name, peers)
    hub_registry.configure_computer(action, name, off)
    return name


# The wire format contains only display data. The projection omits address and
# folder fields, commands, CSRF tokens and gathered rows.
_COUNTS = ("total", "shipped", "inProgress", "blocked", "bugs", "openQuestions",
           "failingChecks", "shippedRecently", "ageDays", "moreQuestions")
_TEXT = ("engineVersion", "lastRefreshed", "refreshErrorAt", "retryAt")
_STRINGS = ("id", "name", "family", "state", "data", "detail", "questionError", "refreshError")
_BOOLEANS = ("hidden", "watch", "refreshing")
_QUESTION_TEXT = ("id", "storyId", "owner", "prompt", "default", "openedAt", "location", "storyStatus")
_QUESTION_OPTIONAL = ("reason", "fingerprint", "canonicalStoryId")
_SORTS = ("suggested", "mine", "unblocks", "name")


def _need(condition):
    if not condition:
        raise ValueError("invalid project list")


def _count(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _fields(row, strings=(), counts=(), booleans=(), nullable_strings=(), nullable_counts=()):
    _need(isinstance(row, dict))
    result = {}
    for keys, check in ((strings, lambda v: isinstance(v, str)), (counts, _count),
                        (booleans, lambda v: type(v) is bool),
                        (nullable_strings, lambda v: v is None or isinstance(v, str)),
                        (nullable_counts, lambda v: v is None or _count(v))):
        for key in keys:
            _need(key in row and check(row[key]))
            result[key] = row[key]
    return result


def _list(value, project):
    _need(isinstance(value, list))
    return [project(row) for row in value]


def _question(row):
    result = _fields(row, strings=_QUESTION_TEXT)
    result.update(_fields(row, strings=[key for key in _QUESTION_OPTIONAL if key in row]))
    result["options"] = _list(row["options"], lambda option: _fields(option, strings=("id", "label", "tradeoff")))
    result["recommendation"] = _fields(row["recommendation"], strings=("optionId", "rationale"))
    _need(isinstance(row["evidence"], list) and all(isinstance(v, str) for v in row["evidence"]))
    result["evidence"] = row["evidence"]
    return result


def wire_row(row):
    result = _fields(row, strings=_STRINGS, booleans=_BOOLEANS,
                     nullable_strings=_TEXT, nullable_counts=_COUNTS)
    _need(result["id"] and result["name"] and not result["id"].startswith("remote:"))
    _need(result["state"] in ("running", "starting", "stopped", "failed", "missing")
          and result["data"] in ("fresh", "old", "none", "unreadable"))
    release = row["release"]
    result["release"] = None if release is None else _fields(release, strings=("label",), counts=("total", "shipped"))
    result["questions"] = _list(row["questions"], _question)
    result["todos"] = _list(row["todos"], lambda todo: _fields(
        todo, booleans=("blocking",), nullable_strings=("id", "storyId", "prompt", "reason")))
    steps = row["nextSteps"]
    result["nextSteps"] = _fields(steps, strings=("error",), counts=("total", "revision"))
    result["nextSteps"]["lists"] = {name: _list(steps["lists"][name], lambda step: _fields(
        step, strings=("id", "title", "reason"), counts=("unblocks",), booleans=("placed",))) for name in _SORTS}
    _need(result["openQuestions"] is None or result["openQuestions"] == len(result["questions"]))
    return result


def own_list(payload):
    rows = [wire_row(row) for row in payload["projects"] if not row.get("remote")]
    return {"schema": 1, "projects": rows, "ordered": payload["ordered"],
            "summary": hub_facts.summary([row for row in rows if not row["hidden"]])}


def _checked_rows(projects):
    rows = _list(projects, wire_row)
    _need(len({row["id"] for row in rows}) == len(rows) and projects == rows)
    return rows


def checked_list(document):
    _need(isinstance(document, dict) and type(document.get("schema")) is int and document["schema"] == 1)
    rows = _checked_rows(document["projects"])
    _need(type(document["ordered"]) is bool)
    summary = document["summary"]
    checked_summary = _fields(summary, counts=("projects", "oldOrNoData"))
    for key in ("openQuestions", "inProgress", "shippedRecently"):
        checked_summary[key] = _fields(summary[key], counts=("projects",), nullable_counts=("value",))
    _need(checked_summary == hub_facts.summary([row for row in rows if not row["hidden"]]))
    # A different wire format or unexpected nested field is an incompatible answer.
    _need(document == {"schema": 1, "projects": rows, "ordered": document["ordered"], "summary": checked_summary})
    return rows


def _interrupt(sock):
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


def fetch(peer, *, timeout=TIMEOUT, port=PORT):
    """Direct numeric connection, original Host, and one deadline including headers/body."""
    deadline = time.monotonic() + timeout
    address = peer["addresses"][0]
    family = socket.AF_INET6 if ipaddress.ip_address(address).version == 6 else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as sock:
        sock.settimeout(timeout)
        sock.connect((address, port))
        if time.monotonic() >= deadline:
            raise TimeoutError("computer did not answer within the deadline")
        timer = threading.Timer(max(0, deadline - time.monotonic()), _interrupt, args=(sock,))
        timer.daemon = True
        timer.start()
        try:
            sock.sendall(f"GET /projects.json HTTP/1.1\r\nHost: {peer['name']}:{port}\r\nConnection: close\r\n\r\n".encode("ascii"))
            with http.client.HTTPResponse(sock) as response:
                response.begin()
                _need(response.status == 200)
                _need(response.length is None or 0 <= response.length <= MAX_ANSWER)
                body = response.read(MAX_ANSWER + 1)
                _need(len(body) <= MAX_ANSWER)
                _need(response.length in (None, 0))  # an incomplete Content-Length is not an answer
            rows = checked_list(json.loads(body.decode("utf-8"), object_pairs_hook=unique_keys))
            if time.monotonic() >= deadline:
                raise TimeoutError("computer did not answer within the deadline")
            return rows
        except (ValueError, http.client.HTTPException) as exc:
            if time.monotonic() >= deadline:
                raise TimeoutError("computer did not answer within the deadline") from exc
            raise
        finally:
            timer.cancel()


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def cache_path():
    return hub_registry.registry_path().with_name("hub-computers.json")


def load_cache():
    try:
        document = json.loads(cache_path().read_text(encoding="utf-8"), object_pairs_hook=unique_keys)
        if document.get("schema") != 1:
            return {}, None
        local_name = document.get("localName")
        if not isinstance(local_name, str) or not local_name:
            local_name = None
        records = {}
        for name, record in document["computers"].items():
            try:
                rows = _checked_rows(record["projects"])
                _need((not rows and record["asOf"] is None) or hub_facts.parse_stamp(record["asOf"]) is not None)
                checked_at = record.get("checkedAt")
                _need(checked_at is None or hub_facts.parse_stamp(checked_at) is not None)
                records[name] = {"projects": rows, "asOf": record["asOf"],
                                 "reason": "waiting for an answer", "checkedAt": checked_at}
            except (ValueError, TypeError, KeyError, OverflowError):
                continue
        return records, local_name
    except (OSError, ValueError, TypeError, AttributeError, KeyError, RecursionError):
        return {}, None


def remote_id(name, project_id):
    return "remote:" + hashlib.sha256(json.dumps([name, project_id]).encode("utf-8")).hexdigest()


def remote_rows(records):
    return [{**row, "id": remote_id(name, row["id"]), "computer": short_name(name),
             "remote": True, "off": bool(record["reason"]), "asOf": record["asOf"],
             "computerError": record["reason"], "hidden": False}
            for name, record in records.items() for row in record["projects"]]


def _gather_one(name, peers, previous, network_error, timeout, port):
    reason = network_error
    if not reason and name not in peers:
        reason = "computer is unavailable in Tailscale"
    if not reason:
        try:
            rows = fetch(peers[name], timeout=timeout, port=port)
            now = stamp()
            return {"projects": rows, "asOf": now, "checkedAt": now, "reason": ""}
        except OSError:
            reason = "computer is off or did not answer"
        except (http.client.HTTPException, ValueError, TypeError, KeyError, RecursionError, OverflowError):
            reason = "project list cannot be read"
    return {"projects": previous.get("projects", []), "asOf": previous.get("asOf"),
            "checkedAt": stamp(), "reason": reason}


def run(stop, hub, *, interval=INTERVAL, timeout=TIMEOUT, port=PORT, program=None):
    """Only the worker reads settings, runs Tailscale, or waits for other hubs."""
    records, local_name = load_cache()
    while not stop.is_set():
        started = time.monotonic()
        try:
            settings = hub.refresh_computer_settings()
        except hub_registry.HubError:
            stop.wait(interval)
            continue
        names = settings["gather"]
        records = {name: records.get(name, {"projects": [], "asOf": None,
                                           "checkedAt": None, "reason": "waiting for an answer"}) for name in names}
        hub.set_computer_lists(records, local_name)
        if names:
            own, peers, error = None, {}, ""
            try:
                own, peers = network(program or tailscale_program())
                local_name = short_name(own["name"])
            except hub_registry.HubError as exc:
                error = str(exc)
            with ThreadPoolExecutor(max_workers=len(names)) as pool:
                futures = {name: pool.submit(_gather_one, name, peers, records[name], error, timeout, port)
                           for name in names}
                records = {name: future.result() for name, future in futures.items()}
            hub.set_computer_lists(records, local_name)
        # Preserve the last good rows even if the next answer fails. The on-disk
        # status also lets a separate `hub list` process explain current failures.
        try:
            if names or cache_path().exists():
                hub_registry.atomic_write(cache_path(), json.dumps({"schema": 1, "localName": local_name,
                                                                   "computers": records}).encode(), mode=0o600)
        except OSError:
            pass
        stop.wait(max(0, interval - (time.monotonic() - started)))


def list_status():
    """Read the separate hub's last round, without probing any computer."""
    from . import hub_address, hub_share

    settings = hub_registry.computer_settings()
    running = bool(hub_address.current())
    def current_round(path):
        try:
            return running and path.stat().st_mtime_ns >= hub_registry.registry_path().with_name("hub-address").stat().st_mtime_ns
        except OSError:
            return False

    if settings["share"]:
        name = settings["share"]
        reason = "hub is not running" if not running else "waiting for the next sharing round"
        if current_round(hub_share.status_path()):
            try:
                status = json.loads(hub_share.status_path().read_text(encoding="utf-8"))
                if status.get("share") == name:
                    reason = status["reason"] or "published"
            except (OSError, ValueError, KeyError, AttributeError):
                pass
        print(f"Share to {name}: {reason}")
    else:
        print("Sharing is off")
    try:
        document = json.loads(cache_path().read_text(encoding="utf-8"))
        records = document["computers"] if document.get("schema") == 1 else {}
    except (OSError, ValueError, KeyError, AttributeError):
        records = {}
    for name in settings["gather"]:
        record = records.get(name, {}) if isinstance(records, dict) else {}
        if not isinstance(record, dict):
            record = {}
        reason = ("hub is not running" if not running else
                  "waiting for an answer" if not current_round(cache_path()) else
                  record.get("reason", "waiting for an answer") or "current")
        print(f"Gather {name}: {reason}" + (f" (as of {record['asOf']})" if record.get("asOf") else ""))
