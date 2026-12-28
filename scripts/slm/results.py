"""Summarize complete question panels. No automatic correctness score."""

import argparse
import json
import math
import re
from pathlib import Path

from atlas.corpus import table
from atlas.foundry.benchmark import facts, percentiles
from atlas.synthesis import new_numbers
from scripts.slm.run import MODELS, WORK, digest

GAP = re.compile(
    r"\b(?:not (?:include|provide|specif\w*|mention\w*|give\w*|state\w*|contain\w*|"
    r"indicate\w*|in the evidence|available)|no (?:evidence|information|mention|"
    r"details?|data|record)|unknown|missing|cannot (?:answer|determine|invent))\b",
    re.IGNORECASE,
)


def lookup_checks():
    """Literal markers for the 16 lookups with supporting evidence."""
    examples = table("evaluation")
    terms = [
        "swigert",
        "swigert",
        "main b undervolt/undervoltage",
        "fra mauro",
        "flight director",
        "gas",
        "iwo jima",
        "cryo/cryogenic",
        "canisters/canister tape bags/bag card",
        "equipment/power off/shutdown/down",
    ]
    checks = {r["question"]: term for r, term in zip(examples[:10], terms, strict=True)}
    checks.update({r["question"]: r["facts"] for r in table("foundry_checks")[:6]})
    return checks


def answer(row, structured):
    if row["status"] != "stop":
        return ""
    content = row["text"].strip()
    if structured:
        try:
            obj = json.loads(content)
        except ValueError:
            return ""
        if (
            not isinstance(obj, dict)
            or set(obj) != {"answer"}
            or not isinstance(obj["answer"], str)
        ):
            return ""
        content = obj["answer"].strip()
    if "<think>" in content or "</think>" in content:
        return ""
    return content


def summarize(path, panel, panel_hash, checks, repeats=1):
    """Include all attempts in latency, even if a model returned no usable text."""
    header, *rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    name = header["model"]
    if header["sha256"] != MODELS[name]["sha256"] or header["panel"] != panel_hash:
        raise ValueError(f"{name} model or prompt mismatch")
    questions = {k for k in panel if k.startswith("q")}
    expected = {(key, i + 1) for key in questions for i in range(repeats)}
    attempts = [r for r in rows if r["key"] in questions]
    if (
        not expected
        or len(attempts) != len(expected)
        or {(r["key"], r["pass"]) for r in attempts} != expected
    ):
        raise ValueError(f"{name} incomplete or duplicate question panel")
    structured = header.get("jsonAnswer", False)
    matches = []
    lookups = []
    completed = flagged = 0
    gaps = []
    for row in attempts:
        if not math.isfinite(row["ms"]) or row["ms"] < 0 or row.get("cached", 0) != 0:
            raise ValueError(f"{name} invalid timing or prompt caching")
        text = answer(row, structured)
        messages = panel[row["key"]]["request"]["messages"]
        evidence = messages[0]["content"].split("\nEvidence\n", 1)[1]
        completed += bool(text)
        flagged += bool(new_numbers(text, evidence))
        terms = facts(text, checks.get(messages[-1]["content"], ""))
        if terms:
            lookups.append(all(terms))
            matches.extend(terms)
        if panel[row["key"]]["kind"] == "missing":
            gaps.append(bool(GAP.search(text)))
    if len(matches) != sum(len(s.split()) for s in checks.values()) * repeats:
        raise ValueError("Fact checks do not match questions")
    return {
        "model": name,
        "context": header.get("context", 8192),
        "threads": header["threads"],
        "structured": structured,
        "readyMs": header["readyMs"],
        "latencyMs": percentiles([r["ms"] for r in attempts]),
        "peakMiB": max(r["peakMiB"] for r in rows),
        "completed": completed,
        "newNumberFlags": flagged,
        "literalHits": sum(matches),
        "literalChecks": len(matches),
        "lookupHits": sum(lookups),
        "lookups": len(lookups),
        "gapPhrases": sum(gaps),
        "missingQuestions": len(gaps),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--panel", type=Path, default=WORK / "panel.json")
    parser.add_argument("--repeats", type=int, default=1)
    args = parser.parse_args()
    panel = json.loads(args.panel.read_text(encoding="utf-8"))
    checks = lookup_checks()
    for path in args.files:
        print(json.dumps(summarize(path, panel, digest(args.panel), checks, args.repeats)))


if __name__ == "__main__":
    main()
