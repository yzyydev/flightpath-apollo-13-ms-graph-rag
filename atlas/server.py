"""Small same-origin HTTP service for the explorer and its native queries."""

import argparse
import asyncio
from contextlib import ExitStack, asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from atlas import llama
from atlas.corpus import ROOT
from atlas.synthesis import summarize

LOOPBACK = {"localhost", "127.0.0.1", "::1"}


class Prompt(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", strict=True)
    question: str = Field(min_length=1, max_length=400)


class Question(Prompt):
    mode: Literal["local", "global", "drift", "basic"] = "local"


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


def load_index(state, stack):
    from atlas.radio import RadioIndex
    from atlas.search import Search
    from atlas.study import load_studies

    state.search = Search()
    state.radio = RadioIndex(state.search)
    folder = Path(stack.enter_context(TemporaryDirectory(prefix="flightpath-")))
    state.model = (
        stack.enter_context(llama.serve(folder / "llama.log")) if state.use_model else None
    )
    state.studies = load_studies(folder, state.search.archive.encoder, state.model)
    stack.callback(state.studies.clear)


@asynccontextmanager
async def lifespan(app):
    state = app.state
    state.limit = asyncio.Semaphore(3)
    state.generation = asyncio.Lock()
    with ExitStack() as stack:
        # A private deployment can serve the sign-in page immediately and start
        # loading the index once, in parallel with the signed-in visitor's tour.
        loading = None

        def warm():
            nonlocal loading
            if loading is None:
                loading = asyncio.create_task(asyncio.to_thread(load_index, state, stack))
            return loading

        if getattr(state, "private", False):
            state.warm = warm
        else:
            load_index(state, stack)
        try:
            yield
        finally:
            if loading is not None:
                await loading
            state.model = None


app = FastAPI(title="Flightpath", version="1.0", lifespan=lifespan, docs_url=None, redoc_url=None)
app.state.use_model = False
app.add_middleware(GZipMiddleware, minimum_size=1200)
app.add_middleware(BoundedJSON)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return JSONResponse({"detail": "Invalid question or settings."}, status_code=422)


@app.get("/api/health")
def health(request: Request):
    state = request.app.state
    archive = state.search.archive
    return {
        "graphrag": archive.graph["version"],
        "passages": len(archive.units),
        "entities": len(archive.nodes),
        "relationships": len(archive.edges),
        "communityLevels": len({group["level"] for group in archive.groups.values()}),
        "completion": "extractive",
        "embedding": "all-MiniLM-L6-v2",
        "languageModel": llama.NAME if state.model else None,
        "studyRuns": list(state.studies),
    }


@asynccontextmanager
async def local_model(request):
    """The optional CPU slot serves only the loopback app that started it."""
    state = request.app.state
    if not state.model:
        raise HTTPException(404, "Local generation is disabled.")
    if (
        request.url.hostname not in LOOPBACK
        or request.headers.get("origin") not in {None, str(request.base_url).rstrip("/")}
        or request.headers.get("sec-fetch-site") not in {None, "same-origin", "none"}
    ):
        raise HTTPException(403, "Use the local app for generation.")
    if state.generation.locked():
        raise HTTPException(429, "The local model is busy. Try again shortly.")
    async with state.generation:
        try:
            yield state.model
        except (OSError, ValueError, RuntimeError) as error:
            raise HTTPException(503, "Local generation failed. Try a shorter question.") from error


async def retrieve(state, question):
    # The index is read-only. CPU work runs off the event loop so assets and
    # health checks are responsive even during a four-way comparison.
    async with state.limit:
        query = state.search.ask(question.question, question.mode)
        return await asyncio.to_thread(asyncio.run, query)


@app.post("/api/ask")
async def ask(body: Question, request: Request):
    return await retrieve(request.app.state, body)


@app.post("/api/radio")
async def radio(body: RadioQuery, request: Request):
    state = request.app.state
    async with state.limit:
        return await asyncio.to_thread(
            state.radio.retrieve, body.question, body.until, body.channel
        )


@app.post("/api/study")
async def study(body: Experiment, request: Request):
    state = request.app.state
    index = state.studies[body.run]
    if body.generate:
        async with local_model(request) as model:
            query = index.search(body.question, body.seeds, model)
            return await asyncio.to_thread(asyncio.run, query)
    async with state.limit:
        return await asyncio.to_thread(asyncio.run, index.search(body.question, body.seeds))


@app.post("/api/draft")
async def draft(body: Question, request: Request):
    async with local_model(request) as model:
        # Never accept client-provided facts, citations, system prompts or models.
        result = await retrieve(request.app.state, body)
        if not result["blocks"]:
            raise HTTPException(422, "No evidence was retrieved for this question.")
        return await asyncio.to_thread(summarize, model, result)


@app.post("/api/model-method")
async def model_method(body: MethodQuery, request: Request):
    """Run one complete, unreviewed experiment in the private CPU slot."""
    async with local_model(request) as model:
        from atlas.model_methods import run_method

        index = request.app.state.studies[body.run]
        query = run_method(index, model, body.mode, body.question)
        return await asyncio.to_thread(asyncio.run, query)


class WebFiles(StaticFiles):
    """Vite fingerprints the files in assets/. Revalidate stable URLs on every visit."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code in {200, 304}:
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable"
                if Path(path).parts[:1] == ("assets",)
                else "no-cache"
            )
        return response


if (ROOT / "dist" / "index.html").is_file():
    app.mount("/", WebFiles(directory=ROOT / "dist", html=True), name="web")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=3000, type=int)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--model", action="store_true", help="Enable local Qwen3 generation")
    args = parser.parse_args()
    if args.model and args.host not in LOOPBACK:
        parser.error("--model requires a loopback host, such as 127.0.0.1.")
    app.state.use_model = args.model
    uvicorn.run(app, host=args.host, port=args.port, access_log=False)


if __name__ == "__main__":
    main()
