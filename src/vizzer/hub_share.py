"""Publish only the local project's list while its hub owns a Serve process."""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import os
import select
import signal
import subprocess
import sys
import threading
import time

from . import hub_computers, hub_registry

START_TIMEOUT = 30

# This helper must outlive a killed hub just long enough to tear down the
# entire publishing group, including a real Tailscale behind a shell wrapper.
# It needs no package imports (the hub may itself run from an engine archive).
_PUBLISHER = r"""
import json, os, select, signal, subprocess, sys, time
def ending(*_):
    raise SystemExit
signal.signal(signal.SIGTERM, ending)
signal.signal(signal.SIGINT, ending)
# The group leader waits until its identity has been reported. If this helper
# is killed before then, EOF makes the leader exit without starting Serve.
gate = "import os, sys; os.read(0, 1) == b'x' and os.execvp(sys.argv[1], sys.argv[1:])"
child = subprocess.Popen([sys.executable, "-c", gate, *sys.argv[1:]],
                         stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True)
try:
    identity = subprocess.check_output(["ps", "-p", str(child.pid), "-o", "lstart="],
                                       text=True, timeout=1).strip()
    print(json.dumps([child.pid, identity]), flush=True)
    # Keep an exited group leader unreaped until after the group is stopped.
    signal.signal(signal.SIGCHLD, ending)
    if os.read(0, 1) != b"x":
        raise SystemExit
    child.stdin.write(b"x")
    child.stdin.close()
    while True:
        if select.select([0], [], [], .1)[0] and not os.read(0, 4096):
            break
finally:
    signal.signal(signal.SIGCHLD, signal.SIG_DFL)
    try:
        os.killpg(child.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    # The shell may already have exited while its real program is still alive.
    time.sleep(.5)
    try:
        os.killpg(child.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    child.wait(timeout=1)
"""


def publisher(program, port):
    arguments = ["serve", f"--http={hub_computers.PORT}", f"http://127.0.0.1:{port}"]
    child = subprocess.Popen([sys.executable, "-c", _PUBLISHER, program, *arguments],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, start_new_session=True)
    child.publication = None
    try:
        if not select.select([child.stdout], [], [], 1.5)[0]:
            raise ValueError("publication helper did not report its process group")
        group, identity = json.loads(os.read(child.stdout.fileno(), 4096))
        if type(group) is not int or group <= 1 or not isinstance(identity, str) or not identity:
            raise ValueError("invalid publishing process group")
        child.publication = (group, identity, " ".join(arguments))
        # Serve cannot start until the hub has retained the group's identity.
        child.stdin.write(b"x")
        child.stdin.flush()
    except (OSError, ValueError, TypeError) as exc:
        stop_publisher(child)
        raise hub_registry.HubError("Tailscale Serve helper could not start") from exc
    finally:
        child.stdout.close()
    return child


def _end_group(publication):
    if publication is None:
        return
    group, identity, arguments = publication
    try:
        # A stale process group number may now belong to an entirely different
        # program. Compare both the leader's start time and command before use.
        actual = subprocess.check_output(["ps", "-ww", "-p", str(group), "-o", "lstart=", "-o", "command="],
                                         text=True, stderr=subprocess.DEVNULL, timeout=.5).strip()
        if actual.startswith(identity + " ") and actual.endswith(" " + arguments) and os.getpgid(group) == group:
            os.killpg(group, signal.SIGKILL)
    except (OSError, subprocess.SubprocessError, ValueError):
        pass


def stop_publisher(child):
    if child is None:
        return
    try:
        child.stdin.close()  # EOF, also delivered by the OS when the hub is killed
    except (OSError, ValueError):
        pass
    try:
        child.wait(timeout=2)
    except (OSError, subprocess.SubprocessError):
        try:
            child.kill()
            child.wait(timeout=1)
        except (OSError, subprocess.SubprocessError):
            pass
    _end_group(child.publication)


def make_server(local_payload, authorized):
    """The only route is the exact list path, with Tailscale's verified headers."""
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def setup(self):
            self.request.settimeout(4)
            super().setup()

        def send_error(self, code, message=None, explain=None):
            self.refuse(404)

        def refuse(self, code):
            self.send_response(code)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            if self.requestline.split()[1] != "/projects.json":
                self.refuse(404)
                return
            permission = authorized()
            headers = self.headers
            if (not permission or any(headers.get_all(key) is not None for key in
                    ("Origin", "Sec-Fetch-Site", "Tailscale-Funnel-Request"))
                    or any(len(headers.get_all(key, [])) != 1 for key in
                           ("Host", "Tailscale-User-Login", "X-Forwarded-For", "X-Vizzer-Hub"))
                    or headers["X-Vizzer-Hub"] != "1"):
                self.refuse(403)
                return
            own, peer = permission
            hosts = {name + f":{hub_computers.PORT}" for name in
                     (own["name"], hub_computers.short_name(own["name"]))}
            try:
                sender = str(ipaddress.ip_address(headers["X-Forwarded-For"]))
            except ValueError:
                self.refuse(403)
                return
            if (headers["Host"] not in hosts or headers["Tailscale-User-Login"] != own["login"]
                    or sender not in peer["addresses"]):
                self.refuse(403)
                return
            try:
                body = hub_computers.list_body(local_payload())
            except (ValueError, TypeError, KeyError, OverflowError):
                self.refuse(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


def _port_taken(document):
    """Serve status can contain both persistent and foreground configurations."""
    if not isinstance(document, dict):
        raise hub_registry.HubError("Tailscale Serve status could not be read")
    port = str(hub_computers.PORT)
    for key in ("TCP", "Web", "AllowFunnel"):
        entries = document.get(key) or {}
        if not isinstance(entries, dict):
            raise hub_registry.HubError("Tailscale Serve status could not be read")
        if any(name == port or name.endswith(":" + port) for name in entries):
            return True
    return any(_port_taken(config) for config in (document.get("Foreground") or {}).values())


def _published(document, port):
    target = f"http://127.0.0.1:{port}"
    for host, config in (document.get("Web") or {}).items():
        if host.endswith(f":{hub_computers.PORT}") and config.get("Handlers", {}).get("/", {}).get("Proxy") == target:
            return True
    return any(_published(config, port) for config in (document.get("Foreground") or {}).values())


def status_path():
    return hub_registry.registry_path().with_name("hub-share.json")


def _record(node_id, name, reason):
    try:
        hub_registry.atomic_write(status_path(), json.dumps({"share": node_id, "name": name, "reason": reason,
                                                             "checkedAt": hub_computers.stamp()}).encode(), mode=0o600)
    except OSError:
        pass


def run(stop, local_payload, *, interval=hub_computers.INTERVAL, program=None):
    permission = None  # immutable snapshot replaced by this thread alone
    server, thread, child = None, None, None
    previous = None
    retry_at, delay = 0, interval
    last_reason = ""
    last_name = None
    started_publishing = None
    confirmed = False
    try:
        while not stop.is_set():
            started = time.monotonic()
            try:
                target = hub_registry.computer_settings()["share"]
            except hub_registry.HubError:
                target = None
            if target != previous:
                permission = None
                stop_publisher(child)
                child = None
                previous = target
                retry_at, delay = 0, interval
                last_reason = ""
                last_name = None
            if not target:
                permission = None
                if server is not None:
                    server.shutdown()
                    server.server_close()
                    thread.join()
                    server = None
                    _record(None, None, "sharing is off")
                stop.wait(max(0, interval - (time.monotonic() - started)))
                continue
            node_id, name = target["id"], target["name"]
            if child is None and time.monotonic() < retry_at:
                _record(node_id, last_name or name, last_reason)
                stop.wait(max(0, interval - (time.monotonic() - started)))
                continue
            executable = program or hub_computers.tailscale_program()
            reason = ""
            deadline = started_publishing + START_TIMEOUT if child is not None and not confirmed else None
            timeout_reason = "Tailscale Serve did not publish port 8471 within 30 seconds"

            def remaining():
                if deadline is None:
                    return hub_computers.TIMEOUT
                left = deadline - time.monotonic()
                if left <= 0:
                    raise hub_registry.HubError(timeout_reason)
                return min(hub_computers.TIMEOUT, left)

            try:
                own, peers = hub_computers.network(executable, timeout=remaining())
                if node_id not in peers:
                    raise hub_registry.HubError(f"{name} is no longer in your Tailscale network")
                permission = (own, peers[node_id])
                name = peers[node_id]["name"]
                if child is not None and child.poll() is not None:
                    stop_publisher(child)
                    child = None
                    raise hub_registry.HubError("Tailscale Serve could not keep port 8471 published")
                if child is None:
                    if _port_taken(hub_computers.tailscale_json(executable, "serve", "status")):
                        raise hub_registry.HubError("Tailscale port 8471 is already published")
                    if stop.is_set():
                        break
                    if server is None:
                        server = make_server(local_payload, lambda: permission)
                        thread = threading.Thread(target=server.serve_forever, daemon=True)
                        thread.start()
                    child = publisher(executable, server.server_address[1])
                    started_publishing = time.monotonic()
                    confirmed = False
                    reason = "starting Tailscale Serve"
                else:
                    try:
                        status = hub_computers.tailscale_json(executable, "serve", "status", timeout=remaining())
                    except hub_registry.HubError:
                        if confirmed:
                            raise
                        status = {}
                    was_confirmed = confirmed
                    confirmed = _published(status, server.server_address[1])
                    if confirmed:
                        delay = interval
                    elif was_confirmed:
                        raise hub_registry.HubError("Tailscale Serve no longer publishes port 8471 to this hub")
                    elif time.monotonic() - started_publishing >= START_TIMEOUT:
                        raise hub_registry.HubError(timeout_reason)
                    else:
                        reason = "starting Tailscale Serve"
                if confirmed:
                    try:
                        hub_computers.list_body(local_payload())
                    except (ValueError, TypeError, KeyError, OverflowError) as exc:
                        reason = f"project list cannot be shared: {exc}"
            except (hub_registry.HubError, OSError, ValueError, TypeError, AttributeError) as exc:
                reason = timeout_reason if deadline is not None and time.monotonic() >= deadline else str(exc)
                permission = None
                stop_publisher(child)
                child = None
                retry_at = time.monotonic() + delay
                delay = min(60, delay * 2)
            if child is None:
                permission = None
            last_reason = reason
            last_name = name
            _record(node_id, name, reason)
            wait = max(0, interval - (time.monotonic() - started))
            if child is not None and not confirmed:
                wait = min(wait, max(0, started_publishing + START_TIMEOUT - time.monotonic()))
            stop.wait(wait)
    finally:
        permission = None
        stop_publisher(child)
        if server is not None:
            server.shutdown()
            server.server_close()
            thread.join()
