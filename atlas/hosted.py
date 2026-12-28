"""Private HTTPS deployment. All routes, including media and data, enter here."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import time
from pathlib import Path
from urllib.parse import parse_qs

import uvicorn
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse, RedirectResponse, Response

from atlas.corpus import ROOT

COOKIE = "__Host-flightpath"
MAX_AGE = 12 * 60 * 60
SIGN_IN = Path(__file__).with_name("access.html").read_text(encoding="utf-8")
SECURITY = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; connect-src 'self'; "
        "img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; "
        "media-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    ),
}


def login_page(error=False):
    message = "Incorrect password. Try again." if error else ""
    return HTMLResponse(
        SIGN_IN.replace("{{message}}", message).replace("{{invalid}}", str(error).lower()),
        status_code=401 if error else 200,
    )


async def read_password(request):
    media = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media != "application/x-www-form-urlencoded":
        return None
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 1024:
            return None
        data.extend(chunk)
    try:
        fields = parse_qs(data.decode("ascii"), max_num_fields=1, errors="strict")
    except (UnicodeError, ValueError):
        return None
    return fields.get("password", [None])[0]


class PrivateSite:
    """Verify a high-entropy shared password and issue short-lived signed cookies."""

    def __init__(self, app, password: str):
        self.app = app
        self.key = None
        if 20 <= len(password) <= 128 and password == password.strip():
            self.key = hashlib.sha256(password.encode()).digest()

    def signature(self, payload):
        return hmac.digest(self.key, ("flightpath-v1:" + payload).encode(), "sha256").hex()

    def valid(self, token):
        if not re.fullmatch(r"[0-9]{10}\.[a-f0-9]{32}\.[a-f0-9]{64}", token):
            return False
        payload, digest = token.rsplit(".", 1)
        return (
            hmac.compare_digest(self.signature(payload), digest) and int(payload[:10]) > time.time()
        )

    async def sign_in(self, request):
        password = await read_password(request)
        if not password or not hmac.compare_digest(
            hashlib.sha256(password.encode()).digest(), self.key
        ):
            return login_page(error=True)
        request.app.state.warm()
        payload = f"{int(time.time()) + MAX_AGE}.{secrets.token_hex(16)}"
        response = RedirectResponse("/", status_code=303)
        response.set_cookie(
            COOKIE,
            f"{payload}.{self.signature(payload)}",
            max_age=MAX_AGE,
            secure=True,
            httponly=True,
            samesite="lax",
        )
        return response

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def private_send(message):
            if message["type"] == "http.response.start":
                # Override even the static file server's immutable caching policy.
                MutableHeaders(scope=message).update(SECURITY)
            await send(message)

        request = Request(scope, receive)
        path = scope["path"]
        if self.key is None:
            response = Response("Private demo unavailable.", status_code=503)
        elif request.method == "POST" and (
            request.headers.get("sec-fetch-site") not in {None, "same-origin", "none"}
            or request.headers.get("origin")
            not in {None, "https://" + request.headers.get("host", "")}
        ):
            response = Response(status_code=403)
        elif request.method == "POST" and path == "/session":
            response = await self.sign_in(request)
        elif request.method == "POST" and path == "/sign-out":
            response = RedirectResponse("/", status_code=303)
            response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="lax")
            response.headers["Clear-Site-Data"] = '"cache", "storage"'
        elif not self.valid(request.cookies.get(COOKIE, "")):
            if path == "/" and request.method in {"GET", "HEAD"}:
                response = login_page()
            else:
                response = JSONResponse({"detail": "Sign in to Flightpath."}, status_code=401)
        else:
            # Returning visitors may reach a new worker with a valid cookie.
            # Only the endpoints that actually use an index wait for it.
            if path == "/graph.json":
                request.app.state.warm()
            return await self.app(scope, receive, private_send)
        return await response(scope, receive, private_send)


def load_examples():
    # Build assets belong to the application, not the runtime account.
    path = ROOT / "artifacts" / "warm" / "examples.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def main():
    from atlas.server import app

    app.state.private = True
    backend = os.environ.get("FLIGHTPATH_SEARCH_BACKEND", "local")
    if backend == "foundry":
        from atlas.foundry.index import BUNDLE

        app.state.foundry_dir = BUNDLE
    elif backend == "local":
        app.state.examples = load_examples()
    else:
        raise ValueError("Unrecognized search backend.")
    app.add_middleware(PrivateSite, password=os.environ.pop("FLIGHTPATH_PASSWORD", ""))
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "3000")), access_log=False)


if __name__ == "__main__":
    main()
