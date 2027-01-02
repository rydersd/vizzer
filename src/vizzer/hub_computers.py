"""Named Tailscale computers and cached, read-only lists from their hubs."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import http.client
import ipaddress
import json
import os
import re
import signal
import shutil
import socket
import subprocess
import threading
import time

from . import hub_facts, hub_registry
from .hub_questions import unique_keys

PORT = 8471
MAX_ANSWER = 1024 * 1024
MAX_PROJECTS = 200
MAX_QUESTIONS = 500
MAX_QUESTION_TEXT = 64 * 1024
MAX_NAME = 300
INTERVAL = 10.0
TIMEOUT = 4.0


def tailscale_program():
    return next((program for program in (
        shutil.which("tailscale"), shutil.which("/usr/local/bin/tailscale"),
        shutil.which("/Applications/Tailscale.app/Contents/MacOS/Tailscale")) if program), None)


def tailscale_json(program, *args, timeout=None):
    if not program:
        raise hub_registry.HubError("Tailscale is not installed")
    try:
        child = subprocess.Popen([program, *args, "--json"], stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, start_new_session=True)
        try:
            stdout, _ = child.communicate(timeout=TIMEOUT if timeout is None else timeout)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.stdout.close()
            child.stderr.close()
            child.wait(timeout=1)
            raise
        if child.returncode:
            raise ValueError("status command failed")
        document = json.loads(stdout, object_pairs_hook=unique_keys)
        if document is None and args == ("serve", "status"):
            return {}  # no publication
        if not isinstance(document, dict):
            raise ValueError("expected an object")
        return document
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise hub_registry.HubError("Tailscale status could not be read") from exc


def network(program, *, timeout=None):
    """Return our identity and the untagged peers belonging to the same login."""
    status = tailscale_json(program, "status", timeout=timeout)
    users = status.get("User") or {}
    def identity(node):
        if not isinstance(node, dict) or node.get("Tags") or node.get("ShareeNode"):
            return None
        user = users.get(str(node.get("UserID")), {})
        login = user.get("LoginName")
        name = node.get("DNSName", "").rstrip(".").lower()
        node_id = node.get("ID")
        if (not isinstance(login, str) or not login or login.startswith("tag:")
                or not isinstance(node_id, str) or not node_id or not suffix
                or not name.endswith("." + suffix)
                or not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)*", name)):
            return None
        addresses = tuple(str(ipaddress.ip_address(ip)) for ip in node.get("TailscaleIPs", []))
        if not addresses:
            return None
        return {"id": node_id, "name": name, "login": login, "addresses": addresses}

    try:
        tailnet = status.get("CurrentTailnet") or {}
        suffix = (tailnet.get("MagicDNSSuffix") or status.get("MagicDNSSuffix") or
                  tailnet.get("Name") or "").rstrip(".").lower()
        if status.get("BackendState") != "Running" or not (own := identity(status.get("Self"))):
            raise hub_registry.HubError("Tailscale is signed out or has no owner login")
        peers = {}
        for node in (status.get("Peer") or {}).values():
            peer = identity(node)
            if peer and peer["login"] == own["login"] and peer["id"] != own["id"]:
                if peer["id"] in peers:
                    raise ValueError("duplicate node ID")
                peers[peer["id"]] = peer
        return own, peers
    except hub_registry.HubError:
        raise
    except (ValueError, AttributeError, TypeError) as exc:
        raise hub_registry.HubError("Tailscale identity could not be read") from exc


def short_name(name):
    return name.split(".")[0]


def resolve_computer(name, peers):
    name = name.lower().rstrip(".")
    matches = [peer for peer in peers.values() if name in (peer["name"], short_name(peer["name"]))]
    if len(matches) != 1:
        raise hub_registry.HubError("Unknown or ambiguous computer: " + name +
                                    "; owner computers: " + (", ".join(sorted(p["name"] for p in peers.values())) or "none"))
    return matches[0]


def configure(action, name, off):
    node_id = None
    if action == "share" and off:
        if name is not None:
            raise hub_registry.HubError("Use hub share --off without a computer")
    elif not name:
        raise hub_registry.HubError("A computer name is required")
    elif off:
        name = name.lower().rstrip(".")
        # The hub shows a renamed computer under its present name; the settings hold the earlier one.
        shown = [key for key, record in load_cache()[0].items() if name in (record["name"], short_name(record["name"]))]
        node_id = shown[0] if len(shown) == 1 else None
    else:
        _, peers = network(tailscale_program())
        peer = resolve_computer(name, peers)
        name, node_id = peer["name"], peer["id"]
    hub_registry.configure_computer(action, name, off, node_id)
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


def _need(condition, reason="invalid project list"):
    if not condition:
        raise ValueError(reason)


def _count(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _date(value):
    if not isinstance(value, str) or not re.fullmatch(
            r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)", value):
        return False
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.utcoffset() is None:
            return False
        parsed.astimezone(timezone.utc)
        return True
    except (ValueError, OverflowError):
        return False


def _bounded_names(row, *keys):
    _need(all(row[key] is None or len(row[key]) <= MAX_NAME for key in keys if key in row),
          "name, title or id exceeds 300 characters")


def _within(shipped, total):
    _need(shipped is None or total is None or shipped <= total)


def _text_bytes(value):
    if isinstance(value, str):
        return len(value.encode("utf-8"))
    if isinstance(value, dict):
        return sum(_text_bytes(item) for item in value.values())
    if isinstance(value, list):
        return sum(_text_bytes(item) for item in value)
    return 0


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


def _list(value, project, limit):
    _need(isinstance(value, list))
    _need(len(value) <= limit, f"list exceeds {limit} entries")
    return [project(row) for row in value]


def _question(row):
    result = _fields(row, strings=_QUESTION_TEXT)
    result.update(_fields(row, strings=[key for key in _QUESTION_OPTIONAL if key in row]))
    # QuestionReader displays malformed questions too: activity bounds options to
    # ten, evidence to twenty, and missing dates are represented by an empty string.
    result["options"] = _list(row["options"], lambda option: _fields(option, strings=("id", "label", "tradeoff")), 10)
    result["recommendation"] = _fields(row["recommendation"], strings=("optionId", "rationale"))
    _need(isinstance(row["evidence"], list) and len(row["evidence"]) <= 20
          and all(isinstance(v, str) for v in row["evidence"]))
    result["evidence"] = row["evidence"]
    _bounded_names(result, "id", "storyId", "owner", "canonicalStoryId", "fingerprint")
    for option in result["options"]:
        _bounded_names(option, "id")
    _bounded_names(result["recommendation"], "optionId")
    _need(result["storyStatus"] in ("known", "unknown", "not checked"))
    _need(result["openedAt"] == "" or _date(result["openedAt"]))
    _need(_text_bytes(result) <= MAX_QUESTION_TEXT,
          "question exceeds 64 KiB")
    return result


def wire_row(row):
    result = _fields(row, strings=_STRINGS, booleans=_BOOLEANS,
                     nullable_strings=_TEXT, nullable_counts=_COUNTS)
    _need(result["id"] and result["name"])
    _bounded_names(result, "id", "name", "family")
    _need(all(result[key] is None or _date(result[key]) for key in ("lastRefreshed", "refreshErrorAt", "retryAt")))
    _need(result["state"] in ("running", "starting", "stopped", "failed", "missing")
          and result["data"] in ("fresh", "old", "none", "unreadable"))
    release = row["release"]
    result["release"] = None if release is None else _fields(release, strings=("label",), counts=("total", "shipped"))
    testing = row.get("testing")
    # Both testing addresses are local to the sending hub. Keep the peer format unchanged.
    result["testing"] = None if testing is None else {
        **_fields(testing, counts=("ready", "held"), nullable_counts=("minutes",), strings=("error",)),
        "url": None}
    if testing is not None:
        _bounded_names(result["testing"], "error")
        shown = result["testing"]
        _need(shown["minutes"] is None or 0 < shown["ready"] <= shown["minutes"])
        _need(not shown["error"] or not (shown["ready"] or shown["held"]))
    _within(result["shipped"], result["total"])
    if result["release"] is not None:
        _bounded_names(result["release"], "label")
        _within(result["release"]["shipped"], result["release"]["total"])
    result["questions"] = _list(row["questions"], _question, MAX_QUESTIONS)
    result["todos"] = _list(row["todos"], lambda todo: _fields(
        todo, booleans=("blocking",), nullable_strings=("id", "storyId", "prompt", "reason")), 3)
    for todo in result["todos"]:
        _bounded_names(todo, "id", "storyId")
        _need(_text_bytes(todo) <= MAX_QUESTION_TEXT, "question preview exceeds 64 KiB")
    steps = row["nextSteps"]
    result["nextSteps"] = _fields(steps, strings=("error",), counts=("total", "revision"))
    result["nextSteps"]["lists"] = {name: _list(steps["lists"][name], lambda step: _fields(
        step, strings=("id", "title", "reason"), counts=("unblocks",), booleans=("placed",)), hub_facts.STEP_LIMIT) for name in _SORTS}
    for steps_list in result["nextSteps"]["lists"].values():
        _need(len(steps_list) == min(steps["total"], hub_facts.STEP_LIMIT))
        for step in steps_list:
            _bounded_names(step, "id", "title")
    _need(result["openQuestions"] is None or result["openQuestions"] == len(result["questions"]))
    _need(len(result["todos"]) == min(3, len(result["questions"])))
    _need(result["moreQuestions"] == (None if result["openQuestions"] is None else
                                      max(0, len(result["questions"]) - 3)))
    return result


def own_list(payload):
    local = [row for row in payload["projects"] if not row.get("remote")]
    _need(len(local) <= MAX_PROJECTS, "project list exceeds 200 projects")
    # The local question reader deliberately retains malformed and historical
    # questions. Its unknown dates travel as empty strings; older unzoned dates
    # use the same UTC interpretation as the local hub's date reader.
    def date(value, missing):
        if _date(value):
            return value
        try:
            parsed = hub_facts.parse_stamp(value)
        except OverflowError:
            parsed = None
        return parsed.isoformat() if parsed is not None else missing

    rows = [wire_row({**row,
                      **{key: date(row[key], None) for key in ("lastRefreshed", "refreshErrorAt", "retryAt")},
                      "questions": [{**q, "openedAt": date(q["openedAt"], "")}
                                    for q in row["questions"]]}) for row in local]
    return {"schema": 1, "projects": rows, "ordered": payload["ordered"],
            "summary": hub_facts.summary([row for row in rows if not row["hidden"]])}


def list_body(payload):
    document = own_list(payload)
    checked_list(document)
    body = json.dumps(document, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(body) > MAX_ANSWER:
        raise ValueError("project list exceeds 1 MiB")
    return body


def _checked_rows(projects):
    rows = _list(projects, wire_row, MAX_PROJECTS)
    supplied = [{**row, "testing": row.get("testing")} for row in projects]
    for row in supplied:
        testing = row["testing"]
        if testing is not None and "page" in testing and testing["page"] is None:
            row["testing"] = {key: value for key, value in testing.items() if key != "page"}
    _need(len({row["id"] for row in rows}) == len(rows) and supplied == rows)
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
    _need(document == {"schema": 1, "projects": document["projects"], "ordered": document["ordered"], "summary": checked_summary})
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
            sock.sendall(f"GET /projects.json HTTP/1.1\r\nHost: {peer['name']}:{port}\r\nX-Vizzer-Hub: 1\r\nConnection: close\r\n\r\n".encode("ascii"))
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
        if document.get("schema") != 2:
            return {}, None
        local_name = document.get("localName")
        if not isinstance(local_name, str) or not local_name:
            local_name = None
        records = {}
        for node_id, record in document["computers"].items():
            try:
                rows = _checked_rows(record["projects"])
                _need((not rows and record["asOf"] is None) or _date(record["asOf"]))
                checked_at = record.get("checkedAt")
                _need(checked_at is None or _date(checked_at))
                _need(isinstance(record["name"], str) and bool(record["name"]))
                records[node_id] = {"name": record["name"], "projects": rows, "asOf": record["asOf"],
                                 "reason": "waiting for an answer", "checkedAt": checked_at}
            except (ValueError, TypeError, KeyError, OverflowError):
                continue
        return records, local_name
    except (OSError, ValueError, TypeError, AttributeError, KeyError, RecursionError):
        return {}, None


def remote_id(node_id, project_id):
    return "remote:" + hashlib.sha256(json.dumps([node_id, project_id]).encode("utf-8")).hexdigest()


def remote_rows(records):
    return [{**row, "id": remote_id(node_id, row["id"]), "computer": short_name(record["name"]),
             "testing": {**row["testing"], "page": None} if row.get("testing") is not None else None,
             "remote": True, "off": bool(record["reason"]), "asOf": record["asOf"],
             "computerError": record["reason"], "hidden": False}
            for node_id, record in records.items() for row in record["projects"]]


def _gather_one(computer, peers, previous, network_error, timeout, port):
    node_id, name = computer["id"], computer["name"]
    reason = network_error
    if not reason and node_id not in peers:
        reason = f"{name} is no longer in your Tailscale network"
    if not reason:
        try:
            name = peers[node_id]["name"]
            rows = fetch(peers[node_id], timeout=timeout, port=port)
            now = stamp()
            return {"name": name, "projects": rows, "asOf": now, "checkedAt": now, "reason": ""}
        except OSError:
            reason = "computer is off or did not answer"
        except (http.client.HTTPException, ValueError, TypeError, KeyError, RecursionError, OverflowError):
            reason = "project list cannot be read"
    return {"name": previous.get("name", name) if node_id not in peers else name,
            "projects": previous.get("projects", []), "asOf": previous.get("asOf"),
            "checkedAt": stamp(), "reason": reason}


def run(stop, hub, *, interval=INTERVAL, timeout=TIMEOUT, port=PORT, program=None):
    """Only the worker reads settings, runs Tailscale, or waits for other hubs."""
    records, local_name = load_cache()
    initial = True
    while not stop.is_set():
        started = time.monotonic()
        try:
            settings = hub.refresh_computer_settings()
        except hub_registry.HubError:
            stop.wait(interval)
            continue
        computers = settings["gather"]
        records = {c["id"]: records.get(c["id"], {"name": c["name"], "projects": [], "asOf": None,
                                           "checkedAt": None, "reason": "waiting for an answer"}) for c in computers}
        if initial:
            hub.set_computer_lists(records, local_name)
            initial = False
        if computers:
            own, peers, error = None, {}, ""
            try:
                own, peers = network(program or tailscale_program())
                local_name = short_name(own["name"])
            except hub_registry.HubError as exc:
                error = str(exc)
            with ThreadPoolExecutor(max_workers=len(computers)) as pool:
                futures = {c["id"]: pool.submit(_gather_one, c, peers, records[c["id"]], error, timeout, port)
                           for c in computers}
                records = {node_id: future.result() for node_id, future in futures.items()}
        # Preserve the last good rows even if the next answer fails. The on-disk
        # status also lets a separate `hub list` process explain current failures.
        save_error = ""
        try:
            if computers or cache_path().exists():
                hub_registry.atomic_write(cache_path(), json.dumps({"schema": 2, "localName": local_name,
                                                                   "computers": records}).encode(), mode=0o600)
        except OSError as exc:
            save_error = f"could not save gathered list: {exc}"
        hub.set_computer_lists(records, local_name, save_error=save_error)
        stop.wait(max(0, interval - (time.monotonic() - started)))


def list_status():
    """Read the separate hub's last round, without probing any computer."""
    from . import hub_address, hub_share

    settings = hub_registry.computer_settings()
    address = hub_address.current()
    running = bool(address)
    def current_round(path):
        try:
            return running and path.stat().st_mtime_ns >= hub_registry.registry_path().with_name("hub-address").stat().st_mtime_ns
        except OSError:
            return False

    if settings["share"]:
        target = settings["share"]
        name = target["name"]
        reason = "hub is not running" if not running else "waiting for the next sharing round"
        if current_round(hub_share.status_path()):
            try:
                status = json.loads(hub_share.status_path().read_text(encoding="utf-8"))
                if status.get("share") == target["id"]:
                    reason = status["reason"] or "published"
                    name = status.get("name") or name
            except (OSError, ValueError, KeyError, AttributeError):
                pass
        print(f"Share to {name}: {reason}")
    else:
        print("Sharing is off")
    try:
        document = json.loads(cache_path().read_text(encoding="utf-8"))
        records = document["computers"] if document.get("schema") == 2 else {}
    except (OSError, ValueError, KeyError, AttributeError):
        records = {}
    # The live loopback hub can report even a disk failure that prevents writing
    # a status file. A stopped hub still has its last successfully saved list.
    live = None
    if running and settings["gather"]:
        from urllib.parse import urlsplit
        connection = http.client.HTTPConnection("127.0.0.1", urlsplit(address).port, timeout=1)
        try:
            connection.request("GET", "/api/computer-status")
            with connection.getresponse() as response:
                if response.status == 200:
                    candidate = json.load(response)
                    if (isinstance(candidate, dict) and isinstance(candidate.get("saveError"), str)
                            and isinstance(candidate.get("computers"), list)
                            and all(isinstance(record, dict) and isinstance(record.get("id"), str)
                                    for record in candidate["computers"])):
                        live = candidate
        except (OSError, ValueError, http.client.HTTPException):
            pass
        finally:
            connection.close()
    if live is not None:
        if live["saveError"]:
            print(live["saveError"])
        records = {record["id"]: record for record in live["computers"]}
    for computer in settings["gather"]:
        record = records.get(computer["id"], {}) if isinstance(records, dict) else {}
        if not isinstance(record, dict):
            record = {}
        reason = ("hub is not running" if not running else
                  "waiting for an answer" if live is None and not current_round(cache_path()) else
                  record.get("reason", "waiting for an answer") or "current")
        name = record.get("name", computer["name"])
        print(f"Gather {name}: {reason}" + (f" (as of {record['asOf']})" if record.get("asOf") else ""))
