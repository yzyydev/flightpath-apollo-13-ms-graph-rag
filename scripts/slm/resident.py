"""Exercise Flightpath with the optional draft process resident. No external ports."""

import argparse
import asyncio
import json
import os
from pathlib import Path
from time import perf_counter

import httpx

from atlas import llama
from atlas.foundry.index import TOUR
from atlas.modes import MODES
from atlas.server import app, lifespan
from scripts.slm.run import NO_CACHE, TARGETS, WORK, elapsed, peak_mib, weights

QUESTIONS = [
    TOUR,
    "What was the cabin carbon dioxide limit in the flight rules?",
    "What did Lovell say about a problem on Main B bus?",
    "How did a problem with oxygen affect the supply of electricity?",
    "What were the main problems and their solutions?",
]


async def request_ms(client, path, body):
    start = perf_counter()
    res = await client.post("/api/" + path, json=body)
    ms = elapsed(start)
    res.raise_for_status()
    if path == "compare":
        rows = [json.loads(row[6:]) for row in res.text.splitlines() if row.startswith("data: ")]
        if len(rows) != len(MODES) or {r["mode"] for r in rows if r["answer"]} != set(MODES):
            raise ValueError("Incomplete comparison")
    elif not res.json()["blocks"]:
        raise ValueError("No evidence")
    elif path == "draft" and not res.json()["draft"].strip():
        raise ValueError("No draft")
    return ms


async def bench(args):
    transport = httpx.ASGITransport(app=app)
    start = perf_counter()
    async with (
        lifespan(app),
        httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as client,
    ):
        ready = elapsed(start)
        ask = {"question": TOUR, "mode": "local"}
        compare = {"question": TOUR, "modes": list(MODES)}
        results = {
            "readyMs": ready,
            "askMs": await request_ms(client, "ask", ask),
            "compareMs": await request_ms(client, "compare", compare),
            "appMiB": peak_mib(os.getpid()),
        }
        print(json.dumps(results), flush=True)
        for name in args.models:
            path = weights(args.weights, name)
            log = WORK / f"{name}.app.log"
            start = perf_counter()
            with llama.launch(log, path, threads=1, context=args.context, options=NO_CACHE) as (
                server,
                process,
            ):
                app.state.model = server
                try:
                    row = {"model": name, "context": args.context, "readyMs": elapsed(start)}
                    row["draftMs"] = [
                        await request_ms(client, "draft", dict(ask, question=q)) for q in QUESTIONS
                    ]
                    row["compareMs"] = await request_ms(client, "compare", compare)
                    row["modelMiB"] = peak_mib(process.pid)
                    row["appMiB"] = peak_mib(os.getpid())
                    print(json.dumps(row), flush=True)
                finally:
                    app.state.model = None


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", nargs="+", choices=TARGETS)
    parser.add_argument("--weights", type=Path, default=WORK.parent)
    parser.add_argument("--context", type=int, default=2048)
    args = parser.parse_args()
    if args.context < 1:
        parser.error("Context must be positive.")
    WORK.mkdir(exist_ok=True, parents=True)
    asyncio.run(bench(args))
