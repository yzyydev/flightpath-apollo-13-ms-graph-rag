"""HTTP input validation, request limits and static asset policy."""

from pathlib import Path
from typing import Literal

from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator

from atlas.modes import Mode


class Prompt(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", strict=True)
    question: str = Field(min_length=1, max_length=400)


class Question(Prompt):
    mode: Mode = "local"


class Comparison(Prompt):
    modes: list[Mode] = Field(min_length=1, max_length=4)

    @field_validator("modes")
    @classmethod
    def distinct(cls, modes):
        if len(set(modes)) != len(modes):
            raise ValueError("Request each method once.")
        return modes


class MethodQuery(Question):
    run: int = Field(default=2, ge=1, le=2)


class Experiment(Prompt):
    run: int = Field(ge=1, le=2)
    seeds: int = Field(default=5, ge=1, le=8)
    generate: bool = False


class RadioQuery(Prompt):
    until: int = Field(ge=0, le=142 * 3600 + 55 * 60 + 12)
    channel: Literal["A", "F", "both"] = "both"


class BoundedJSON:
    """Bound even chunked requests before FastAPI decodes the JSON."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST":
            return await self.app(scope, receive, send)
        request = Request(scope, receive)
        media = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if media != "application/json":
            error = JSONResponse({"detail": "Send JSON."}, status_code=415)
            return await error(scope, receive, send)
        data = bytearray()
        async for part in request.stream():
            if len(data) + len(part) > 8000:
                error = JSONResponse({"detail": "Request too large."}, status_code=413)
                return await error(scope, receive, send)
            data.extend(part)

        async def replay():
            nonlocal data
            if data is None:
                return await receive()
            body = bytes(data)
            data = None
            return {"type": "http.request", "body": body, "more_body": False}

        return await self.app(scope, replay, send)


class WebFiles(StaticFiles):
    """Vite fingerprints the files in assets/. Revalidate stable URLs on every visit."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if path == "graph.json" and getattr(scope["app"].state, "foundry_dir", None):
            response.headers["X-Flightpath-Search"] = "foundry"
        if response.status_code in {200, 304}:
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable"
                if Path(path).parts[:1] == ("assets",)
                else "no-cache"
            )
        return response
