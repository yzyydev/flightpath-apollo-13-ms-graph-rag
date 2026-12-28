"""Run a fixed panel through a checksum-pinned llama.cpp server. Linux, no API keys."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import subprocess
from pathlib import Path
from time import perf_counter

from atlas import llama
from atlas.corpus import ROOT

WORK = ROOT / "artifacts/slm"
MODELS = json.loads(Path(__file__).with_name("models.json").read_text())
DRAFTERS = ("DSpark", "DFlash2")
TARGETS = [name for name in MODELS if not name.endswith(DRAFTERS)]
NO_CACHE = ("--no-cache-prompt", "--cache-ram", "0", "-ub", "128")
ANSWER = {
    "type": "object",
    "properties": {"answer": {"type": "string"}},
    "required": ["answer"],
    "additionalProperties": False,
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify(path, name):
    pin = MODELS[name]
    if path.stat().st_size != pin["bytes"] or digest(path) != pin["sha256"]:
        raise ValueError(f"{name} checksum mismatch")


def weights(directory, name):
    path = directory / f"{name}-Q4_K_M.gguf"
    verify(path, name)
    return path


def peak_mib(pid):
    for line in Path(f"/proc/{pid}/status").read_text().splitlines():
        if line.startswith("VmHWM:"):
            return round(int(line.split()[1]) / 1024, 1)
    raise RuntimeError("Linux /proc memory statistics unavailable")


def elapsed(start):
    return round((perf_counter() - start) * 1000, 1)


def measure(server, request):
    start = perf_counter()
    try:
        result = server.generate(**request)
        choice = result["choices"][0]
        content = (choice["message"].get("content") or "").strip()
        status = choice["finish_reason"]
        usage = result["usage"]
        prompt, completion = usage["prompt_tokens"], usage["completion_tokens"]
    except (RuntimeError, ValueError, OSError) as exc:
        return {"ms": elapsed(start), "status": type(exc).__name__}
    except (KeyError, IndexError, TypeError, AttributeError):
        return {"ms": elapsed(start), "status": "invalid"}
    if "<think>" in content or "</think>" in content:
        content = ""
        if status == "stop":
            status = "reasoning"
    if status == "stop" and not content:
        status = "empty"
    timings = result.get("timings") or {}
    return {
        "ms": elapsed(start),
        "status": status,
        "text": content if status == "stop" else "",
        "input": prompt,
        "output": completion,
        "prefillMs": timings.get("prompt_ms"),
        "decodeMs": timings.get("predicted_ms"),
        "cached": timings.get("cache_n"),
    }


def order(panel, repeat):
    labels = list(panel)
    random.Random(13 + repeat).shuffle(labels)
    return labels


def run(name, args, prompts):
    path = weights(args.weights, name)
    output = args.out / (name + ".jsonl")
    options = list(NO_CACHE)
    if args.drafter:
        if name != "LFM3-1.7B":
            raise ValueError("This drafter requires LFM3-1.7B.")
        extra = weights(args.weights, name + "-" + args.drafter)
        options += [
            "-md",
            str(extra),
            "--spec-type",
            "draft-" + args.drafter.lower(),
            "--spec-draft-n-max",
            "9" if args.drafter == "DSpark" else "15",
            "-fa",
            "on",
        ]
    start = perf_counter()
    with llama.launch(
        output.with_suffix(".log"),
        path,
        threads=args.threads,
        options=options,
        context=args.context,
    ) as (
        server,
        process,
    ):
        ms = elapsed(start)
        with output.open("x", encoding="utf-8") as file:

            def save(data):
                print(json.dumps(data, ensure_ascii=False), file=file, flush=True)

            save(
                {
                    "model": name,
                    "sha256": MODELS[name]["sha256"],
                    "panel": digest(args.panel),
                    "threads": args.threads,
                    "context": args.context,
                    "zeroBudget": args.zero_budget,
                    "jsonAnswer": args.json_answer,
                    "cpus": os.cpu_count(),
                    "options": options,
                    "readyMs": ms,
                    "build": subprocess.run(
                        ["llama-server", "--version"], capture_output=True, text=True, check=True
                    ).stderr.strip()[:200],
                }
            )
            for i in range(args.repeats):
                for key in order(prompts, i):
                    request = prompts[key]["request"]
                    if args.zero_budget:
                        request = {**request, "reasoning_budget": 0}
                    if args.json_answer and "schema" not in request:
                        request = {**request, "schema": ANSWER}
                    result = measure(server, request)
                    save({"key": key, "pass": i + 1, **result, "peakMiB": peak_mib(process.pid)})
                    print(name, i + 1, key, result["status"], result["ms"], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", nargs="+", choices=TARGETS)
    parser.add_argument("--weights", type=Path, default=ROOT / "artifacts")
    parser.add_argument("--panel", type=Path, default=WORK / "panel.json")
    parser.add_argument("--out", type=Path, default=WORK / "results")
    parser.add_argument("--repeats", type=int, default=1)
    parser.add_argument("--threads", type=int, default=1)
    parser.add_argument("--context", type=int, default=8192)
    subset = parser.add_mutually_exclusive_group()
    subset.add_argument("--only", nargs="+", help="Limit to specific case IDs")
    subset.add_argument("--questions", action="store_true", help="Just the 40 Local questions")
    parser.add_argument("--drafter", choices=DRAFTERS)
    parser.add_argument(
        "--json-answer", action="store_true", help="Constrain drafts to a single JSON answer field"
    )
    parser.add_argument(
        "--zero-budget",
        action="store_true",
        help="Use the thinking template with a zero-token reasoning budget",
    )
    args = parser.parse_args()
    if min(args.repeats, args.threads, args.context) < 1:
        parser.error("Provide positive pass, thread and context counts.")
    prompts = json.loads(args.panel.read_text(encoding="utf-8"))
    if args.questions:
        prompts = {k: v for k, v in prompts.items() if k.startswith("q")}
    if args.only:
        if set(args.only) - prompts.keys() or len(set(args.only)) != len(args.only):
            parser.error("Unknown or duplicate case ID.")
        prompts = {k: prompts[k] for k in args.only}
    if not prompts or len(set(args.models)) != len(args.models):
        parser.error("Provide a nonempty panel and distinct models.")
    args.out.mkdir(exist_ok=True, parents=True)
    if any((args.out / (model + ".jsonl")).exists() for model in args.models):
        parser.error("Results already exist. Pass --out with a new directory.")
    for name in args.models:
        run(name, args, prompts)


if __name__ == "__main__":
    main()
