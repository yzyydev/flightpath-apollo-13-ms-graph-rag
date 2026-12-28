"""Small same-origin HTTP service for the explorer and its native queries."""

import argparse
import asyncio
import json
import logging
from contextlib import ExitStack, aclosing, asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator

from atlas import llama
from atlas.corpus import ROOT
from atlas.modes import Mode
from atlas.synthesis import summarize

logger = logging.getLogger("uvicorn.error")
STARTUP_SECONDS = 15
SEARCH_SECONDS = 6
LOOPBACK = {"localhost", "127.0.0.1", "::1"}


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


def load_index(state):
    from atlas.radio import RadioIndex
    from atlas.search import Search

    # Radio and the two historical Qwen audits use the original 384-D corpus.
    # Mixing it with a Foundry query vector would invalidate those experiments.
    local = Search()
    state.radio = RadioIndex(local)
    state.lab_encoder = local.archive.encoder
    if state.foundry:
        from atlas.foundry.index import load_archive

        state.search = Search(load_archive(state.foundry, state.foundry_dir))
    else:
        state.search = local


def load_lab(state, stack):
    from atlas.study import load_studies

    folder = Path(stack.enter_context(TemporaryDirectory(prefix="flightpath-")))
    state.studies = load_studies(folder, state.lab_encoder, state.model)
    stack.callback(state.studies.clear)


@asynccontextmanager
async def lifespan(app):
    state = app.state
    state.limit = asyncio.Semaphore(3)
    state.generation = asyncio.Lock()
    state.model = None
    state.foundry = None
    with ExitStack() as stack:
        if state.foundry_dir:
            from atlas.foundry.client import Client, Settings

            if state.use_model:
                raise ValueError("Select one answer provider.")
            state.foundry = stack.enter_context(Client(Settings.from_env(), per_minute=120))
            state.examples = {}
            if getattr(state, "private", False):
                from atlas.foundry.index import open_bundle
                from atlas.hosted import load_examples

                state.examples = open_bundle(
                    state.foundry, state.foundry_dir, questions=load_examples().keys()
                )
        if state.use_model:
            folder = Path(stack.enter_context(TemporaryDirectory(prefix="flightpath-")))
            state.model = stack.enter_context(llama.serve(folder / "llama.log"))

        # Only the event loop starts jobs. Share in-flight work, including
        # across disconnects, but never pin a rejected task for the process lifetime.
        jobs = {}

        def start(loader, *args):
            job = jobs.get(loader)
            if job is None or (job.done() and (job.cancelled() or job.exception())):
                job = asyncio.create_task(asyncio.to_thread(loader, state, *args))
                jobs[loader] = job
            return job

        state.warm = lambda: start(load_index)
        state.lab = lambda: start(load_lab, stack)
        try:
            if not getattr(state, "private", False):
                await state.warm()
                await state.lab()
            yield
        finally:
            await asyncio.gather(*jobs.values(), return_exceptions=True)
            state.model = None
            if state.foundry:
                state.examples = {}
                state.foundry = None


async def ready(state, *, lab=False):
    """The research indexes are independent of Explorer and the radio log."""
    try:
        async with asyncio.timeout(STARTUP_SECONDS):
            await asyncio.shield(state.warm())
            if lab:
                await asyncio.shield(state.lab())
    except Exception as error:
        logger.warning("Index unavailable (%s)", type(error).__name__)
        raise HTTPException(503, "Index still starting. Try again shortly.") from error


app = FastAPI(title="Flightpath", version="1.0", lifespan=lifespan, docs_url=None, redoc_url=None)
app.state.use_model = False
app.state.foundry_dir = None
app.state.examples = {}
app.add_middleware(GZipMiddleware, minimum_size=1200)
app.add_middleware(BoundedJSON)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return JSONResponse({"detail": "Invalid question or settings."}, status_code=422)


@app.get("/api/health")
async def health(request: Request):
    state = request.app.state
    await ready(state, lab=True)
    archive = state.search.archive
    return {
        "graphrag": archive.graph["version"],
        "passages": len(archive.units),
        "entities": len(archive.nodes),
        "relationships": len(archive.edges),
        "communityLevels": len({group["level"] for group in archive.groups.values()}),
        "completion": "gpt-6.1-luna" if state.foundry else "extractive",
        "embedding": archive.encoder.model_name,
        "languageModel": llama.NAME if state.model else None,
        "studyRuns": list(state.studies),
        "savedQuestions": len(state.examples),
    }


def require_loopback(request: Request):
    """Keep local inference and paid model tests on the app's own origin."""
    if (
        request.url.hostname not in LOOPBACK
        or request.headers.get("origin") not in {None, str(request.base_url).rstrip("/")}
        or request.headers.get("sec-fetch-site") not in {None, "same-origin", "none"}
    ):
        raise HTTPException(403, "Use the local app for generation.")


@asynccontextmanager
async def local_model(request):
    """The optional CPU slot serves only the loopback app that started it."""
    state = request.app.state
    if not state.model:
        raise HTTPException(404, "Local generation is disabled.")
    require_loopback(request)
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


async def prepare(request: Request, question):
    """Return exact built-in examples only while this worker is starting."""
    state = request.app.state
    if state.foundry and not getattr(state, "private", False):
        require_loopback(request)
    started = perf_counter()
    if not state.warm().done() and question in state.examples:
        return state.examples[question], {"Server-Timing": 'example;desc="Saved GraphRAG run"'}
    await ready(state)
    return {}, {"Server-Timing": f"startup;dur={(perf_counter() - started) * 1000:.1f}"}


async def search(state, body, examples):
    if body.mode in examples:
        return {**examples[body.mode], "example": True}
    async with asyncio.timeout(SEARCH_SECONDS):
        answer = await retrieve(state, body)
        if state.foundry:
            from atlas.foundry.answers import preview

            return preview(answer)
        return answer


async def results(state, question, modes, examples, *, progressive):
    """Deliver retrieved evidence immediately, then each optional synthesis."""
    queue = asyncio.Queue()
    summaries = None
    if state.foundry:
        from atlas.foundry.answers import Summaries

        summaries = Summaries(state.foundry)

    async def run(mode):
        answer = None
        try:
            answer = await search(state, Question(question=question, mode=mode), examples)
            if summaries and answer["synthesis"]["status"] == "pending":
                if progressive:
                    queue.put_nowait({"mode": mode, "answer": answer, "stage": "evidence"})
                answer = await summaries.finish(answer)
        except Exception as error:  # noqa: BLE001 - never discard evidence or successful siblings
            logger.warning("Search %s unavailable (%s)", mode, type(error).__name__)
            if answer is not None and answer.get("synthesis"):
                answer = {**answer, "synthesis": {**answer["synthesis"], "status": "unavailable"}}
        queue.put_nowait({"mode": mode, "answer": answer})

    jobs = [asyncio.create_task(run(m)) for m in modes]
    remaining = len(jobs)
    try:
        while remaining:
            event = await queue.get()
            if "stage" not in event:
                remaining -= 1
            yield event
    finally:
        for job in jobs:
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)


def stream(state, question, modes, examples, headers, *, progressive):
    async def events():
        async with aclosing(
            results(state, question, modes, examples, progressive=progressive)
        ) as rows:
            async for row in rows:
                yield "data: " + json.dumps(row, ensure_ascii=False) + "\n\n"

    headers["X-Accel-Buffering"] = "no"
    return StreamingResponse(events(), media_type="text/event-stream", headers=headers)


@app.post("/api/ask")
async def ask(body: Question, request: Request):
    state = request.app.state
    examples, headers = await prepare(request, body.question)
    if state.foundry:
        if "text/event-stream" in request.headers.get("accept", ""):
            return stream(state, body.question, [body.mode], examples, headers, progressive=True)
        async with aclosing(
            results(state, body.question, [body.mode], examples, progressive=False)
        ) as rows:
            row = await anext(rows)
        if row["answer"] is None:
            raise HTTPException(503, "Search unavailable.")
        return JSONResponse(row["answer"], headers=headers)
    try:
        result = await search(state, body, examples)
    except TimeoutError as error:
        raise HTTPException(504, "Search timed out.") from error
    if not examples:
        headers["Server-Timing"] += f", search;dur={result['elapsed']}"
    return JSONResponse(result, headers=headers)


@app.post("/api/compare")
async def compare(body: Comparison, request: Request):
    """A single worker streams each missing method as soon as it finishes."""
    state = request.app.state
    examples, headers = await prepare(request, body.question)

    return stream(
        state,
        body.question,
        body.modes,
        examples,
        headers,
        progressive="text/event-stream" in request.headers.get("accept", ""),
    )


@app.post("/api/radio")
async def radio(body: RadioQuery, request: Request):
    state = request.app.state
    await ready(state)
    async with state.limit:
        return await asyncio.to_thread(
            state.radio.retrieve, body.question, body.until, body.channel
        )


@app.post("/api/study")
async def study(body: Experiment, request: Request):
    state = request.app.state
    await ready(state, lab=True)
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
        if path == "graph.json" and getattr(scope["app"].state, "foundry_dir", None):
            response.headers["X-Flightpath-Search"] = "foundry"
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
    models = parser.add_mutually_exclusive_group()
    models.add_argument("--model", action="store_true", help="Enable local Qwen3 generation")
    models.add_argument("--foundry", action="store_true", help="Test the Microsoft Foundry index")
    args = parser.parse_args()
    if (args.model or args.foundry) and args.host not in LOOPBACK:
        parser.error("Model testing requires a loopback host, such as 127.0.0.1.")
    app.state.use_model = args.model
    if args.foundry:
        from atlas.foundry.index import WORK

        app.state.foundry_dir = WORK
    uvicorn.run(app, host=args.host, port=args.port, access_log=False)


if __name__ == "__main__":
    main()
