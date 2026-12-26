"""Small same-origin HTTP service for the explorer and its native queries."""

import argparse
import asyncio
from contextlib import asynccontextmanager
from typing import Literal

import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from atlas.corpus import ROOT


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    question: str = Field(min_length=1, max_length=400)
    mode: Literal["local", "global", "drift", "basic"] = "local"


@asynccontextmanager
async def lifespan(app):
    from atlas.search import Search

    app.state.search = Search()
    app.state.limit = asyncio.Semaphore(3)
    yield


app = FastAPI(title="Flightpath", version="1.0", lifespan=lifespan, docs_url=None, redoc_url=None)
app.add_middleware(GZipMiddleware, minimum_size=1200)


@app.get("/api/health")
def health(request: Request):
    archive = request.app.state.search.archive
    return {
        "graphrag": archive.graph["version"],
        "passages": len(archive.units),
        "entities": len(archive.nodes),
        "relationships": len(archive.edges),
        "communityLevels": len({group["level"] for group in archive.groups.values()}),
        "completion": "extractive",
        "embedding": "all-MiniLM-L6-v2",
    }


@app.post("/api/ask")
async def ask(body: Question, request: Request):
    # The index is read-only. CPU work runs off the event loop so assets and
    # health checks are responsive even during a four-way comparison.
    async with request.app.state.limit:
        query = request.app.state.search.ask(body.question, body.mode)
        return await asyncio.to_thread(asyncio.run, query)


if (ROOT / "dist" / "index.html").is_file():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="web")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=3000, type=int)
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, access_log=False)


if __name__ == "__main__":
    main()
