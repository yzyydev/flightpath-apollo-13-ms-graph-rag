"""Probe Microsoft Foundry, build a candidate, measure both systems and package a reviewed run."""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os

from atlas.foundry.client import Client, FoundryError, Settings


def probe(client):
    """Use the same request schema, response validation and credentials as the real app."""
    from atlas.foundry.answers import Summaries

    answer = {
        "question": "What was the name of the recovery ship?",
        "blocks": [
            {
                "text": "USS Iwo Jima was the primary recovery ship in the Pacific.",
                "refs": ["B4041"],
            }
        ],
    }
    claims = Summaries(client).generate(answer)
    if not claims or "iwo jima" not in claims[0]["text"].lower():
        raise FoundryError("Foundry did not pass the cited-answer probe.")
    client.embed(["Apollo 13", "USS Iwo Jima"])
    return client.stats()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("probe", help="Check both deployments with two short requests")
    commands.add_parser("index", help="Probe and embed the archive into a separate index")
    bench = commands.add_parser("benchmark", help="Measure the original and the Foundry candidate")
    bench.add_argument("--baseline-only", action="store_true", help="Use no network or credentials")
    bench.add_argument("--repeats", type=int, default=1, choices=range(1, 6))
    lab = commands.add_parser(
        "standard", help="Run the separate GraphRAG Standard indexing experiment"
    )
    group = lab.add_mutually_exclusive_group()
    group.add_argument("--baseline-only", action="store_true", help="Time the local Qwen3 lab")
    group.add_argument(
        "--full-archive",
        action="store_true",
        help="Extract all 2,545 passages with Foundry. This can be expensive.",
    )
    promote = commands.add_parser(
        "package", help="Build private startup examples for a reviewed run"
    )
    promote.add_argument(
        "--reviewed", required=True, metavar="SHA256", help="Digest of reviewed benchmark.json"
    )
    args = parser.parse_args()
    logging.getLogger("graphrag").setLevel(logging.ERROR)
    os.environ.setdefault("TQDM_DISABLE", "True")
    try:
        if args.action == "standard" and args.baseline_only:
            from atlas.foundry.standard import audit

            result = asyncio.run(audit())
        elif args.action == "benchmark" and args.baseline_only:
            from atlas.foundry.benchmark import run

            result = asyncio.run(run(repeats=args.repeats))
        else:
            with Client(
                Settings.from_env(), offline_job=args.action in {"index", "standard"}
            ) as client:
                if args.action == "probe":
                    result = probe(client)
                elif args.action == "standard":
                    from atlas.foundry.standard import audit

                    probe(client)
                    result = asyncio.run(audit(client, full=args.full_archive))
                elif args.action == "index":
                    from atlas.foundry.index import build_index

                    probe(client)
                    result = {"index": build_index(client), "usage": client.stats()}
                elif args.action == "benchmark":
                    from atlas.foundry.benchmark import run

                    probe(client)
                    result = asyncio.run(run(client, repeats=args.repeats))
                else:
                    from atlas.foundry.release import package

                    result = asyncio.run(package(client, args.reviewed))
    except FoundryError as exc:
        parser.exit(1, str(exc) + "\n")
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
