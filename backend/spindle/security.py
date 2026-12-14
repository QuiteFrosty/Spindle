"""Keep other websites away from the local server.

Spindle listens on 127.0.0.1, but any web page open in the same browser can still send
requests to it. This middleware closes the two usual ways in:

- DNS rebinding: a hostile site points its own domain at 127.0.0.1 and then reads the API as
  if it were the same site. Requests must name this computer in their Host header
  (localhost, 127.0.0.1 or ::1, plus any hosts allowed with SPINDLE_ALLOWED_HOSTS).
- Cross-site requests: a hostile page sends POSTs (forms, uploads, fetch without CORS) or
  embeds API URLs. API requests that a browser marks as coming from another site are refused
  unless their origin is Spindle itself or an allowed development origin.

Programs on this computer (curl, scripts, the packaged app's own checks) send no Origin or
Sec-Fetch-Site headers, so they are unaffected.
"""

from __future__ import annotations

import json
import os
from collections.abc import Iterable

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
WILDCARD_BINDS = {"0.0.0.0", "::", ""}
# The Vite dev server (npm run dev) serves the UI from :5173 and proxies /api here.
DEV_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}


def _split(value: str | None) -> set[str]:
    return {v.strip().lower() for v in (value or "").split(",") if v.strip()}


def allowed_hosts() -> set[str] | None:
    """Host names the server answers to, or None to accept any (SPINDLE_ALLOWED_HOSTS=*)."""
    extra = _split(os.environ.get("SPINDLE_ALLOWED_HOSTS"))
    if "*" in extra:
        return None
    return LOOPBACK_HOSTS | {h.strip("[]") for h in extra}


def allowed_origins() -> set[str]:
    return DEV_ORIGINS | {o.rstrip("/") for o in _split(os.environ.get("SPINDLE_ALLOWED_ORIGINS"))}


def host_name(host_header: str) -> str:
    """'127.0.0.1:8000' -> '127.0.0.1', '[::1]:8000' -> '::1', 'Localhost.' -> 'localhost'."""
    h = host_header.strip().lower()
    if h.startswith("["):
        return h[1 : h.find("]")] if "]" in h else h[1:]
    if h.count(":") == 1:
        h = h.split(":", 1)[0]
    return h.rstrip(".")


def note_bind_host(host: str) -> None:
    """Called by the CLI: when serving on a non-loopback address, allow requests that name it."""
    if "SPINDLE_ALLOWED_HOSTS" in os.environ:
        return
    h = host.strip("[]").lower()
    if h in WILDCARD_BINDS:
        os.environ["SPINDLE_ALLOWED_HOSTS"] = "*"  # exposed on purpose; any name may reach it
    elif h not in LOOPBACK_HOSTS:
        os.environ["SPINDLE_ALLOWED_HOSTS"] = h


class LocalOnlyMiddleware:
    def __init__(self, app, hosts: Iterable[str] | None = ..., origins: Iterable[str] | None = None):
        self.app = app
        if hosts is ...:
            hosts = allowed_hosts()
        self.hosts = None if hosts is None else {h.lower() for h in hosts}
        self.origins = set(origins) if origins is not None else allowed_origins()

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        host = headers.get("host", "")
        reason = None
        if self.hosts is not None and host_name(host) not in self.hosts:
            reason = "Spindle only answers requests addressed to this computer (localhost)."
        elif scope["path"].startswith("/api") and not self._same_site_ok(headers, host):
            reason = "Spindle refuses requests sent by other websites."
        if reason is None:
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 1008})
        return await _refuse(send, reason)

    def _same_site_ok(self, headers: dict[str, str], host: str) -> bool:
        origin = headers.get("origin")
        if origin is not None:
            origin = origin.rstrip("/").lower()
            return origin in (f"http://{host.lower()}", f"https://{host.lower()}") or origin in self.origins
        # No Origin: plain GETs and tools. Browsers mark embeds from other sites (img, audio, script).
        return headers.get("sec-fetch-site", "same-origin") in ("same-origin", "none")


async def _refuse(send, message: str) -> None:
    body = json.dumps({"detail": message}).encode()
    await send({
        "type": "http.response.start",
        "status": 403,
        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
    })
    await send({"type": "http.response.body", "body": body})
