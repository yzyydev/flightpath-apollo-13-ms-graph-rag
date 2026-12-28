"""Create a standalone, offline viewer for Flightpath's paired or local measurements."""

import argparse
import csv
import json
from pathlib import Path

from atlas.corpus import ROOT, as_text, passages
from atlas.foundry.benchmark import check_baseline, panel, percentiles, report_delta, summarize
from atlas.foundry.index import FORMAT, WORK, atomic, digest, file_hash, fingerprint

# These are observations of the answer text in the reviewed local run. A new
# set of answers must be read again before carrying the ratings forward.
REVIEWED_BLOCKS = "74a95fe67c995ed03fe3103ebf3b12540ac4883f569827064a378f8eae3f6a7d"


def reading_review(data):
    rows = data["arms"][0]["rows"]
    for i in range(1, data["repeats"] + 1):
        answer_set = sorted((r["q"], r["mode"], r["blocks"]) for r in rows if r["run"] == i)
        if digest(answer_set) != REVIEWED_BLOCKS:
            return None
    with (ROOT / "docs" / "foundry-review.csv").open(encoding="utf-8", newline="") as stream:
        review = list(csv.DictReader(stream))
    if [r["Question"] for r in review] != [q["question"] for q in data["cases"]]:
        raise ValueError("The reading review and the questions disagree.")
    return review


def viewer_data(report):
    if report["format"] != FORMAT or report["fingerprint"] != fingerprint():
        raise ValueError("This report belongs to a different benchmark revision.")
    units = {p["id"]: p for p in passages()}
    cases = panel(units)
    check_baseline(report["baseline"]["rows"])
    backends = ["baseline"]
    if "foundry" in report:
        if report["foundry"]["live"] is not True:
            raise ValueError("Only a live paired run can be presented as Foundry results.")
        if report["delta"] != report_delta(report["baseline"], report["foundry"]):
            raise ValueError("Mismatched paired results.")
        backends.append("foundry")
    references = {uid for row in cases for group in row["anchors"] for uid in group}
    data = {"created": report["created"], "repeats": report["repeats"], "cases": cases, "arms": []}
    if "foundry" in report:
        data["paired"] = report["delta"]["paired"]
    for name in backends:
        raw = report[name]
        if raw["summary"] != summarize(raw["rows"], raw["comparisons"]):
            raise ValueError("Inconsistent benchmark totals.")
        rows = []
        for r in raw["rows"]:
            a = r["answer"] or {}
            blocks = a.get("blocks", [])
            references.update(uid for b in blocks for uid in b["refs"])
            rows.append(
                {
                    "q": r["question"],
                    "mode": r["mode"],
                    "engine": r.get("engine"),
                    "run": r["repeat"],
                    "ms": r["evidenceMs"],
                    "final": r["finalMs"],
                    "status": r["status"],
                    "blocks": blocks,
                    "claims": a.get("synthesis", {}).get("claims", []),
                    "hits": r["answerCovered"],
                }
            )
        data["arms"].append(
            {
                "name": name,
                "all": raw["summary"]["all"],
                "methods": raw["summary"]["methods"],
                "compare": raw["summary"]["compare"],
                "wait": percentiles(
                    [
                        r["finalMs"] - r["evidenceMs"]
                        for r in raw["rows"]
                        if r["status"] in {"ready", "extractive"}
                    ]
                ),
                "rows": rows,
                "models": raw.get("models", {}),
            }
        )
    data["sources"] = {uid: as_text(units[uid]) for uid in sorted(references)}
    if len(backends) == 1:
        data["review"] = reading_review(data)
    return data


def write_report(folder=WORK, *, baseline=False):
    name = "baseline" if baseline else "benchmark"
    path = folder / f"{name}.json"
    report = json.loads(path.read_text(encoding="utf-8"))
    if ("foundry" in report) == baseline:
        raise ValueError("The selected report does not match the requested comparison.")
    data = viewer_data(report)
    data["sha"] = file_hash(path)
    # Dataset text is never interpreted as HTML. Escape the raw script terminator
    # as well, including in generated answers or transcripts containing markup.
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    html = Path(__file__).with_name("foundry_report.html").read_text(encoding="utf-8")
    target = folder / f"{name}.html"
    with atomic(target) as output:
        output.write(html.replace("__MEASUREMENTS__", payload).encode("utf-8"))
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline-only", action="store_true", help="Read the local control")
    args = parser.parse_args()
    print(write_report(baseline=args.baseline_only))
