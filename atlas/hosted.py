"""Public HTTPS entrypoint for the hosted demo."""

import json
import os

import uvicorn
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import Response

from atlas.corpus import ROOT

SECURITY = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; connect-src 'self'; "
        "img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; "
        "media-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    ),
}


class HostedSite:
    """Keep the API same-origin and keep visitor queries out of shared caches."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def send_headers(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.update(SECURITY)
                if scope["path"].startswith("/api/") or message["status"] >= 400:
                    headers["Cache-Control"] = "no-store"
            await send(message)

        request = Request(scope, receive)
        if request.method == "POST" and (
            request.headers.get("sec-fetch-site") not in {None, "same-origin", "none"}
            or request.headers.get("origin")
            not in {None, "https://" + request.headers.get("host", "")}
        ):
            return await Response(status_code=403)(scope, receive, send_headers)

        # Start loading during the overview without blocking the first page.
        if request.method == "GET" and scope["path"] in {"/", "/index.html", "/graph.json"}:
            request.app.state.warm()
        return await self.app(scope, receive, send_headers)


def load_examples():
    # Build assets belong to the application, not the runtime account.
    path = ROOT / "artifacts" / "warm" / "examples.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def main():
    from atlas.server import app

    app.state.hosted = True
    backend = os.environ.get("FLIGHTPATH_SEARCH_BACKEND", "local")
    if backend == "foundry":
        from atlas.foundry.index import BUNDLE

        app.state.foundry_dir = BUNDLE
    elif backend == "local":
        app.state.examples = load_examples()
    else:
        raise ValueError("Unrecognized search backend.")
    app.add_middleware(HostedSite)
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "3000")), access_log=False)


if __name__ == "__main__":
    main()
