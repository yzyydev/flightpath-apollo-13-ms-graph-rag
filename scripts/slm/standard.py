"""Run one uncached seven-passage Standard index and both Local questions."""

import argparse
import asyncio
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from atlas import llama, standard
from atlas.foundry.standard import metrics
from scripts.slm.run import MODELS, TARGETS, WORK, peak_mib, weights


def setup(server, dest, minimum):
    config, model = standard.setup(server, dest, minimum)
    model.model_name = server.model
    model.revision = MODELS[server.model.removesuffix("-Q4_K_M")]["sha256"]
    config.completion_models["default_completion_model"].model = server.model
    return config, model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", choices=TARGETS)
    parser.add_argument("--weights", type=Path, default=WORK.parent)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--out", type=Path, default=WORK / "standard")
    args = parser.parse_args()
    if args.threads < 1:
        parser.error("Thread count must be positive.")
    out = args.out
    output = out / (args.model + ".json")
    if output.exists():
        parser.error("Results already exist. Pass --out with a new directory.")
    path = weights(args.weights, args.model)
    out.mkdir(parents=True, exist_ok=True)
    with (
        TemporaryDirectory() as directory,
        llama.launch(out / (args.model + ".log"), path, threads=args.threads) as (server, process),
    ):
        data, timing = asyncio.run(
            standard.run(server, Path(directory), standard.QUESTION, False, 0, factory=setup)
        )
        result = {
            **metrics(data, timing),
            "sha256": MODELS[args.model]["sha256"],
            "threads": args.threads,
            "modelMiB": peak_mib(process.pid),
            "processMiB": peak_mib(os.getpid()),
            "workflows": data["workflows"],
            "proposals": data["proposals"],
        }
        with output.open("x", encoding="utf-8") as file:
            print(json.dumps(result, ensure_ascii=False), file=file)
        print(output)


if __name__ == "__main__":
    main()
