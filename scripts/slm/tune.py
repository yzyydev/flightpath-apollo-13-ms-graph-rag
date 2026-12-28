"""Paired prompt and sampling trials on the same 40 public Local requests."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import statistics
import subprocess
from pathlib import Path
from time import perf_counter

from atlas import excerpts, llama, synthesis
from scripts.slm.run import (
    MODELS,
    NO_CACHE,
    WORK,
    digest,
    elapsed,
    measure,
    order,
    peak_mib,
    weights,
)

QWEN = llama.NAME.removesuffix("-Q4_K_M")
LIQUID = llama.DRAFT_MODEL
BRIEF = "Answer the Apollo 13 question briefly using only the evidence. Say when a fact is missing."
SHORT = "Answer only from the text. If the answer is missing, say so."
BALANCED = """Answer the user's question about Apollo 13 in at most three short sentences.
Use only the evidence below. Keep names, numbers and units exact. If the evidence does not
answer the question, say what is missing."""
PUBLISHER = {
    QWEN: {"temperature": 0.7, "top_p": 0.8, "top_k": 20, "min_p": 0},
    LIQUID: {"temperature": 0.1, "top_k": 50, "repeat_penalty": 1.05},
}
TRIALS = (
    "original",
    "brief",
    "short",
    "publisher",
    "short-publisher",
    "balanced",
    "balanced-low",
    "balanced-penalty",
    "select",
    "select-publisher",
    "reverse",
)
SEEDS = (13, 41, 97)


def panel(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    requests = {k: v["request"] for k, v in data.items() if k.startswith("q")}
    if set(requests) != {f"q{i:02}" for i in range(1, 41)}:
        raise ValueError("Expected the complete 40-question panel.")
    return requests


def inputs(request):
    system, user = request["messages"]
    if (
        system["role"] != "system"
        or not system["content"].startswith(synthesis.INSTRUCTION)
        or user["role"] != "user"
        or request["max_tokens"] != synthesis.DRAFT_TOKENS
    ):
        raise ValueError("Expected the original draft prompt and budget.")
    return user["content"], system["content"][len(synthesis.INSTRUCTION) :]


def sampling(name, trial):
    if trial.endswith("publisher"):
        return PUBLISHER[name]
    if trial in ("balanced-low", "balanced-penalty"):
        return {
            "temperature": 0.1,
            "top_k": 50,
            "top_p": 0.95,
            "min_p": 0.05,
            "repeat_penalty": 1.05 if trial == "balanced-penalty" else 1.0,
        }
    return {"temperature": 0}


def attempt(server, name, request, trial, seed):
    start = perf_counter()
    question, evidence = inputs(request)
    options = {"seed": seed, **sampling(name, trial)}
    request = {"messages": request["messages"], "max_tokens": request["max_tokens"]}
    instruction = {"brief": BRIEF, "short": SHORT, "balanced": BALANCED}.get(trial.split("-")[0])
    if instruction:
        request = {
            **request,
            "messages": [
                {"role": "system", "content": instruction + "\n\nEvidence\n" + evidence},
                request["messages"][1],
            ],
        }
    if trial == "reverse":
        evidence = "\n\n".join(reversed(evidence.split("\n\n")))
    selection = trial.startswith("select") or trial == "reverse"
    if selection:
        lines = excerpts.sentences(evidence)
        request = excerpts.selection_request(question, lines)
    row = measure(server, {**request, **options})
    if row["status"] == "stop" and selection:
        label = row["text"]
        try:
            row["text"] = excerpts.assemble(question, evidence, lines, label)
            row["choice"] = label
        except ValueError:
            row.update(status="invalid", text="")
    elif row["status"] == "stop" and "<|" in row["text"]:
        row.update(status="markup", text="")
    row["ms"] = elapsed(start)
    if selection:
        row["control"] = excerpts.assemble(question, evidence, lines, None)
    return row


def summary(rows, expected):
    if len(rows) != len(expected) or {r["key"] for r in rows} != set(expected):
        raise ValueError("Missing or repeated question.")
    if any(
        r.get("cached") not in (0, None) or not math.isfinite(r["ms"]) or r["ms"] < 0 for r in rows
    ):
        raise ValueError("Invalid timing or prompt reuse.")
    if any(r["status"] == "stop" and r.get("cached") is None for r in rows):
        raise ValueError("No cache counter for a completed draft.")
    times = sorted(r["ms"] for r in rows)
    # Answers are graded separately. Never infer correctness from nonempty text.
    answers = sorted((r["key"], r["status"], r.get("text", "")) for r in rows)
    return {
        "medianMs": round(statistics.median(times), 1),
        "p95Ms": times[math.ceil(0.95 * len(times)) - 1],
        "failed": sum(r["status"] != "stop" for r in rows),
        "answerDigest": hashlib.sha256(json.dumps(answers).encode()).hexdigest(),
    }


def run(name, args, prompts):
    path = weights(args.weights, name)
    output = args.out / (name + ".jsonl")
    with (
        llama.launch(
            output.with_suffix(".log"), path, threads=1, options=NO_CACHE, context=2048
        ) as (server, process),
        output.open("x", encoding="utf-8") as file,
    ):
        meta = {
            "model": name,
            "sha256": MODELS[name]["sha256"],
            "panel": digest(args.panel),
            "context": 2048,
            "threads": 1,
            "options": NO_CACHE,
            "build": subprocess.run(
                ["llama-server", "--version"], capture_output=True, text=True, check=True
            ).stderr.strip()[:200],
            "sampling": {trial: sampling(name, trial) for trial in args.trials},
        }
        print(json.dumps(meta), file=file, flush=True)
        for trial in args.trials:
            seeds = (
                SEEDS if trial.endswith(("publisher", "low", "penalty")) else SEEDS[: args.repeats]
            )
            for i, seed in enumerate(seeds):
                rows = []
                for key in order(prompts, i):
                    row = attempt(server, name, prompts[key], trial, seed)
                    row.update(key=key, trial=trial, seed=seed, peakMiB=peak_mib(process.pid))
                    rows.append(row)
                    print(json.dumps(row, ensure_ascii=False), file=file, flush=True)
                print(name, trial, seed, json.dumps(summary(rows, prompts)), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", nargs="+", choices=list(PUBLISHER), default=list(PUBLISHER))
    parser.add_argument(
        "--trials", nargs="+", choices=TRIALS, default=["original", "brief", "publisher", "select"]
    )
    parser.add_argument(
        "--repeats",
        type=int,
        choices=(1, 2, 3),
        default=1,
        help="Greedy passes. Sampling profiles always use all three seeds.",
    )
    parser.add_argument("--weights", type=Path, default=WORK.parent)
    parser.add_argument("--panel", type=Path, default=WORK / "panel.json")
    parser.add_argument("--out", type=Path, default=WORK / "tuning")
    args = parser.parse_args()
    if any(len(set(xs)) != len(xs) for xs in (args.models, args.trials)):
        parser.error("Choose distinct models and trials.")
    prompts = panel(args.panel)
    if any((args.out / (name + ".jsonl")).exists() for name in args.models):
        parser.error("Results already exist. Use a fresh --out directory.")
    args.out.mkdir(exist_ok=True, parents=True)
    for name in args.models:
        run(name, args, prompts)


if __name__ == "__main__":
    main()
