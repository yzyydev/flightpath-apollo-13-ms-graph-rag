"""Materialize only measured, reviewed candidates for the private server."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess

from atlas.corpus import ROOT
from atlas.evaluate import audit
from atlas.foundry.benchmark import (
    COMPARE,
    check_baseline,
    make_state,
    panel,
    report_delta,
    summarize,
    trial,
)
from atlas.foundry.client import CHAT, EMBED, FoundryError
from atlas.foundry.index import (
    BUNDLE,
    FORMAT,
    TOUR,
    WORK,
    atomic,
    check_tour,
    digest,
    file_hash,
    fingerprint,
    identity,
    open_bundle,
    save,
)
from atlas.search import MODES


def check_run(report, state, work):
    """Guard against accidental promotion of a mock, a partial run or a different index."""
    client = state.foundry
    candidate = report.get("foundry")
    if not client.live or not candidate or candidate.get("live") is not True:
        raise FoundryError("A live paired benchmark is required.")
    if (
        report["format"] != FORMAT
        or report["fingerprint"] != fingerprint()
        or candidate["index"] != file_hash(work / "vectors.npz")
        or candidate["chatDeployment"] != identity(client, chat=True)
    ):
        raise FoundryError("The benchmark does not match the candidate.")
    for model in (CHAT, EMBED):
        client.pin(model, candidate["models"][model])
    if not all(candidate["usage"].get(k) for k in ("embeddings", "chat/completions")):
        raise FoundryError("Both models must run in the benchmark.")
    check_baseline(report["baseline"]["rows"])
    cases = panel(state.search.archive.units)
    if not 1 <= report["repeats"] <= 5:
        raise FoundryError("Invalid benchmark repetitions.")
    reps = range(1, report["repeats"] + 1)
    singles = {(i, c["question"], m) for i in reps for c in cases for m in MODES}
    comparisons = {(i, q) for i in reps for q in COMPARE}
    for result in (report["baseline"], candidate):
        rows, groups = result["rows"], result["comparisons"]
        if (
            {(r["repeat"], r["question"], r["mode"]) for r in rows} != singles
            or len(rows) != len(singles)
            or {(r["repeat"], r["question"]) for r in groups} != comparisons
            or len(groups) != len(comparisons)
            or any([row["mode"] for row in g["rows"]] != list(MODES) for g in groups)
            or summarize(rows, groups) != result["summary"]
            or result["summary"]["all"]["errors"]
            or result["summary"]["compare"]["errors"]
        ):
            raise FoundryError("Missing or failed benchmark searches.")
    scores = candidate["summary"]["all"]
    if report["delta"] != report_delta(report["baseline"], candidate):
        raise FoundryError("Inconsistent benchmark comparison.")
    if scores["abstained"] != scores["missing"] or not scores["status"].get("ready"):
        raise FoundryError("Review missing answers and unsupported questions before release.")
    for row in candidate["rows"] + [r for g in candidate["comparisons"] for r in g["rows"]]:
        if row["question"] == TOUR and row["mode"] == "local":
            check_tour(row["answer"])


async def package(client, reviewed, work=WORK, bundle=BUNDLE):
    path = work / "benchmark.json"
    if not path.is_file():
        raise FoundryError("Run and review the paired benchmark before packaging.")
    if not reviewed or reviewed != file_hash(path):
        raise FoundryError("Provide the digest of the paired comparison you reviewed.")
    report = json.loads(path.read_text(encoding="utf-8"))
    state, _ = make_state(client, work)
    check_run(report, state, work)
    # Node reads only public, checked-in prompts. Never pass service credentials.
    env = {k: os.environ[k] for k in ("PATH", "HOME") if k in os.environ}
    questions = json.loads(
        await asyncio.to_thread(
            subprocess.check_output, ["node", "scripts/examples.mjs"], cwd=ROOT, env=env
        )
    )
    if TOUR not in questions or len(set(questions)) != len(questions):
        raise FoundryError("Invalid startup examples.")
    examples = {}
    for q in questions:
        row = {"question": q, "anchors": [], "kind": "example", "suite": "startup"}
        scores = await trial(state, row, MODES)
        if any(s["status"] in {"error", "unavailable"} for s in scores):
            raise FoundryError("Incomplete Foundry startup examples.")
        examples[q] = {s["mode"]: s["answer"] for s in scores}
        for answer in examples[q].values():
            audit(answer, state.search.archive)
    check_tour(examples[TOUR]["local"])
    # The manifest is the commit point. Never export the provider address, key,
    # deployment aliases, user queries, or private logs to the application.
    with (work / "vectors.npz").open("rb") as source, atomic(bundle / "vectors.npz") as target:
        shutil.copyfileobj(source, target)
    save(bundle / "examples.json", examples)
    manifest = {
        "format": FORMAT,
        "fingerprint": report["fingerprint"],
        "models": report["foundry"]["models"],
        "chatDeployment": identity(client, chat=True),
        "embeddingDeployment": identity(client),
        "index": report["foundry"]["index"],
        "examples": digest(examples),
        "questions": len(questions),
        "benchmark": reviewed,
        "live": client.live,
        "reviewed": True,
        "metrics": {k: report[k]["summary"] for k in ("baseline", "foundry")},
        "delta": report["delta"],
    }
    save(bundle / "manifest.json", manifest)
    open_bundle(client, bundle, questions=questions)
    return {"reviewedBenchmark": manifest["benchmark"], "questions": len(questions)}
