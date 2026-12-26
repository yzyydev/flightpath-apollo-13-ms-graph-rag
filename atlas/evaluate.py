"""Exercise all four search paths and measure reference coverage in context and answers."""

import argparse
import asyncio
import json
import logging
import os
from collections import Counter

os.environ.setdefault("TQDM_DISABLE", "True")

from atlas.corpus import PUBLIC, ROOT, as_text, table
from atlas.search import MODES, Search


def cases(units):
    seen = set()
    for case in table("evaluation"):
        if not case["reason"] or case["question"] in seen:
            raise ValueError(f"Missing explanation or duplicate question in {case}")
        seen.add(case["question"])
        anchors = [entry.split("/") for entry in case["anchors"].split()]
        if bool(anchors) == (case["kind"] == "missing") or case["kind"] not in {
            "lookup",
            "linked",
            "theme",
            "missing",
        }:
            raise ValueError(f"Invalid target for {case}")
        ids = [uid for group in anchors for uid in group]
        if len(set(ids)) != len(ids) or set(ids) - set(units):
            raise ValueError(f"Unknown or repeated reference in {case}")
        yield {**case, "anchors": anchors}


def audit(answer, archive):
    """Ensure every cited statement or excerpt has a path back to a retrieved item."""
    trace = answer["trace"]
    context = set(trace["units"])
    for key in trace["edges"]:
        context.update(archive.edges[key]["refs"])
    cited = set()
    for block in answer["blocks"]:
        refs = set(block["refs"])
        if not refs or not refs <= archive.units.keys():
            raise ValueError(f"Invalid citation in {block}")
        if edge := block.get("edge"):
            row = archive.edges[edge]
            if (
                edge not in trace["edges"]
                or refs != set(row["refs"])
                or block["text"] != row["description"]
            ):
                raise ValueError(f"Statement not in context: {block}")
        else:
            uid = block["refs"][0]
            text = block["text"].removesuffix("…")
            if (
                len(refs) != 1
                or uid not in trace["units"]
                or text not in as_text(archive.units[uid])
            ):
                raise ValueError(f"Untraceable excerpt in {block}")
        cited.update(refs)
    if not cited <= context:
        raise ValueError(f"Citations outside search context: {answer['question']}")
    return context, cited


def measure(answer, archive, anchors):
    context, cited = audit(answer, archive)

    def hits(refs):
        return [any(k in refs for k in group) for group in anchors]

    return {
        "engine": answer["engine"],
        "cited": sorted(cited),
        "available": hits(context),
        "covered": hits(cited),
    }


def summarize(rows, mode):
    scores = [r["results"][mode] for r in rows if r["kind"] != "missing"]
    absent = [r["results"][mode] for r in rows if r["kind"] == "missing"]
    return {
        "available": sum(sum(s["available"]) for s in scores),
        "covered": sum(sum(s["covered"]) for s in scores),
        "total": sum(len(s["covered"]) for s in scores),
        "allCovered": sum(all(s["covered"]) for s in scores),
        "answeredSet": len(scores),
        "abstained": sum(not r["cited"] for r in absent),
        "missingSet": len(absent),
        "fallbacks": sum(r["results"][mode]["engine"] != mode for r in rows),
    }


async def evaluate():
    logging.getLogger("graphrag").setLevel(logging.ERROR)
    search = Search()
    archive = search.archive
    rows = list(cases(archive.units))
    answers = []
    for i, row in enumerate(rows, 1):
        row["results"] = {}
        print(f"{i:02}/{len(rows)}  {row['question']}", flush=True)
        for mode in MODES:
            answer = await search.ask(row["question"], mode)
            row["results"][mode] = measure(answer, archive, row["anchors"])
            answers.append(answer)
    summary = {m: summarize(rows, m) for m in MODES}
    print(Counter(r["kind"] for r in rows))
    for mode, scores in summary.items():
        print(mode, scores)
    target = ROOT / "artifacts" / "evaluation.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(answers, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"version": archive.graph["version"], "summary": summary, "rows": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--publish", action="store_true", help="Update the checked-in evaluation snapshot"
    )
    args = parser.parse_args()
    result = asyncio.run(evaluate())
    snapshot = PUBLIC / "evaluation.json"
    if args.publish:
        snapshot.write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    elif not snapshot.exists() or result != json.loads(snapshot.read_text(encoding="utf-8")):
        raise SystemExit(
            "Results differ from the snapshot. Inspect artifacts/evaluation.json before publishing."
        )
    else:
        print("All references and results match the checked-in evaluation.")


if __name__ == "__main__":
    main()
