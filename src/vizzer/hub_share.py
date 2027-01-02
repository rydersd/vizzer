"""Publish only the local project's list while its hub owns a Serve process."""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import subprocess
import sys
import threading
import time

from . import hub_computers, hub_registry


# This helper must outlive a killed hub just long enough to tear down the
# entire publishing group, including a real Tailscale behind a shell wrapper.
# It needs no package imports (the hub may itself run from an engine archive).
_PUBLISHER = r"""
import os, select, signal, subprocess, sys, time
def ending(*_):
    raise SystemExit
signal.signal(signal.SIGTERM, ending)
signal.signal(signal.SIGINT, ending)
child = subprocess.Popen(sys.argv[1:], stdin=subprocess.DEVNULL, start_new_session=True)
try:
    while child.poll() is None:
        if select.select([0], [], [], .1)[0] and not os.read(0, 4096):
            break
finally:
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
    child.wait()
"""


def publisher(program, port):
    return subprocess.Popen([sys.executable, "-c", _PUBLISHER, program, "serve",
                             f"--http={hub_computers.PORT}", f"http://127.0.0.1:{port}"],
                            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, start_new_session=True)


def stop_publisher(child):
    if child is not None:
        child.stdin.close()  # EOF, also delivered by the OS when the hub is killed
        child.wait(timeout=3)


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
                           ("Host", "Tailscale-User-Login", "X-Forwarded-For"))):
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
                body = json.dumps(hub_computers.own_list(local_payload()),
                                  separators=(",", ":"), allow_nan=False).encode("utf-8")
            except (ValueError, TypeError, KeyError):
                self.refuse(404)
                return
            if len(body) > hub_computers.MAX_ANSWER:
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


def status_path():
    return hub_registry.registry_path().with_name("hub-share.json")


def _record(name, reason):
    try:
        hub_registry.atomic_write(status_path(), json.dumps({"share": name, "reason": reason,
                                                             "checkedAt": hub_computers.stamp()}).encode(), mode=0o600)
    except OSError:
        pass


def run(stop, local_payload, *, interval=hub_computers.INTERVAL, program=None):
    permission = None  # immutable snapshot replaced by this thread alone
    server, thread, child = None, None, None
    previous = None
    retry_at, delay = 0, interval
    last_reason = ""
    try:
        while not stop.is_set():
            started = time.monotonic()
            try:
                name = hub_registry.computer_settings()["share"]
            except hub_registry.HubError:
                name = None
            if name != previous:
                permission = None
                stop_publisher(child)
                child = None
                previous = name
                retry_at, delay = 0, interval
                last_reason = ""
            if not name:
                permission = None
                if server is not None:
                    server.shutdown()
                    server.server_close()
                    thread.join()
                    server = None
                    _record(None, "sharing is off")
                stop.wait(max(0, interval - (time.monotonic() - started)))
                continue
            if child is None and time.monotonic() < retry_at:
                _record(name, last_reason)
                stop.wait(max(0, interval - (time.monotonic() - started)))
                continue
            executable = program or hub_computers.tailscale_program()
            reason = ""
            try:
                own, peers = hub_computers.network(executable)
                if name not in peers:
                    raise hub_registry.HubError("named computer is unavailable or has no owner login")
                permission = (own, peers[name])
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
                    reason = "starting Tailscale Serve"
                else:
                    delay = interval  # reset only after observing a surviving publisher
            except (hub_registry.HubError, OSError, ValueError, TypeError, AttributeError) as exc:
                permission = None
                stop_publisher(child)
                child = None
                reason = str(exc)
                retry_at = time.monotonic() + delay
                delay = min(60, delay * 2)
            if child is None:
                permission = None
            last_reason = reason
            _record(name, reason)
            stop.wait(max(0, interval - (time.monotonic() - started)))
    finally:
        permission = None
        stop_publisher(child)
        if server is not None:
            server.shutdown()
            server.server_close()
            thread.join()
