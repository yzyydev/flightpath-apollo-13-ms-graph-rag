"""Paired, uncached measurements through Flightpath's real search and streaming code."""

from __future__ import annotations

import asyncio
import json
import math
import re
from collections import Counter
from datetime import UTC, datetime
from statistics import median
from time import perf_counter
from types import SimpleNamespace

from atlas.corpus import PUBLIC, table
from atlas.foundry.client import CHAT, EMBED, FoundryError
from atlas.foundry.index import (
    FORMAT,
    TOUR,
    WORK,
    digest,
    file_hash,
    fingerprint,
    identity,
    load_archive,
    save,
)
from atlas.search import MODES, Search

COMPARE = {
    TOUR,
    "What did Lovell say about a problem on Main B bus?",
    "How did the astronauts get home?",
    "Which brand of duct tape did they use?",
    "What were the main problems and their solutions?",
    "How did a problem with oxygen affect the supply of electricity?",
}


def panel(units):
    from atlas.evaluate import cases

    rows = [{**r, "suite": "published"} for r in cases(units)]
    for case in table("foundry_checks"):
        anchors = [item.split("/") for item in case["anchors"].split()]
        refs = [ref for group in anchors for ref in group]
        if (
            not case["reason"]
            or case["kind"] not in {"lookup", "linked", "theme", "missing"}
            or len(set(refs)) != len(refs)
            or set(refs) - set(units)
            or bool(anchors) != bool(case["facts"])
            or bool(anchors) == (case["kind"] == "missing")
        ):
            raise ValueError("Invalid supplemental benchmark case.")
        rows.append({**case, "anchors": anchors, "suite": "supplemental"})
    questions = {r["question"] for r in rows}
    if len(questions) != len(rows) or not COMPARE <= questions:
        raise ValueError("Duplicated or missing benchmark question.")
    return rows


def percentiles(values):
    if not values:
        return None
    samples = sorted(values)
    return {
        "n": len(samples),
        "p50": round(median(samples), 1),
        "p95": round(samples[math.ceil(0.95 * len(samples)) - 1], 1),
    }


def elapsed(started):
    return round(1000 * (perf_counter() - started), 1)


def facts(text, expected):
    """Literal fact tokens are a diagnostic. They do not prove entailment."""
    # Preserve OCR like "0.lmm" while recognizing units joined to a number.
    # A clock field or decimal suffix must not count as a standalone fact.
    text = re.sub(r"(?<=[\dl])(?=mm\b)", " ", text, flags=re.IGNORECASE)
    return [
        any(
            re.search(
                r"(?<!\w)(?<!\d[.,:])" + re.escape(s) + r"(?!\w|[.,:]\d)",
                text,
                re.IGNORECASE,
            )
            for s in group.split("/")
        )
        for group in expected.split()
    ]


def quality(row, answer, archive, candidate):
    from atlas.evaluate import measure

    anchors = row["anchors"]
    if answer is None:
        return {
            "status": "error",
            "available": [False] * len(anchors),
            "covered": [False] * len(anchors),
            "answerCovered": [False] * len(anchors),
            "facts": facts("", row.get("facts", "")),
        }
    if answer.get("example"):
        raise ValueError("A saved answer entered the benchmark.")
    score = measure(answer, archive, anchors)
    if candidate:
        out = answer["synthesis"]
        status = out["status"]
        statements = out["claims"]
    else:
        status = "extractive" if answer["blocks"] else "no-evidence"
        statements = answer["blocks"]
    cited = {r for b in statements for r in b["refs"]}
    if not cited.issubset(score["cited"]):
        raise ValueError("A claim cites a source outside its evidence.")
    text = " ".join(b["text"] for b in statements)
    return {
        **score,
        "status": status,
        "answerRefs": sorted(cited),
        "answerCovered": [any(r in cited for r in group) for group in anchors],
        "facts": facts(text, row.get("facts", "")),
    }


def aggregate(rows):
    missing = [r for r in rows if r["kind"] == "missing"]
    source = [r for r in rows if r["kind"] != "missing"]
    ok = [r for r in rows if r["status"] not in {"error", "unavailable"}]
    generated = [r for r in ok if r["status"] in {"ready", "extractive"}]
    return {
        "runs": len(rows),
        "status": dict(Counter(r["status"] for r in rows)),
        "errors": len(rows) - len(ok),
        "targets": sum(len(r["covered"]) for r in source),
        "available": sum(sum(r["available"]) for r in source),
        "evidenceCovered": sum(sum(r["covered"]) for r in source),
        "evidenceComplete": sum(all(r["covered"]) for r in source),
        "answerCovered": sum(sum(r["answerCovered"]) for r in source),
        "answerComplete": sum(all(r["answerCovered"]) for r in source),
        "answerable": len(source),
        "abstained": sum(r["status"] in {"abstained", "no-evidence"} for r in missing),
        "missing": len(missing),
        "factsPresent": sum(sum(r["facts"]) for r in source),
        "factsChecked": sum(len(r["facts"]) for r in source),
        "evidenceMs": percentiles([r["evidenceMs"] for r in rows if r["status"] != "error"]),
        "finalMs": percentiles([r["finalMs"] for r in ok]),
        "answeredMs": percentiles([r["finalMs"] for r in generated]),
    }


async def trial(state, row, modes):
    from atlas.server import results

    encoder = state.search.archive.encoder
    if state.foundry:
        encoder.clear()
    else:
        encoder.vector.cache_clear()
    # Do not carry query vectors over from a previous method. Compare shares
    # one vector and identical evidence, just as a single browser request does.
    started = perf_counter()
    first, final, answers = {}, {}, {}
    async for event in results(state, row["question"], modes, {}, progressive=True):
        ms = elapsed(started)
        mode = event["mode"]
        first.setdefault(mode, ms)
        if "stage" not in event:
            answers[mode] = event["answer"]
            final[mode] = ms
    scores = []
    for mode in modes:
        answer = answers[mode]
        scores.append(
            {
                "mode": mode,
                "question": row["question"],
                "kind": row["kind"],
                "suite": row["suite"],
                "evidenceMs": first[mode],
                "finalMs": final[mode],
                **quality(row, answer, state.search.archive, state.foundry is not None),
                "answer": answer,
            }
        )
    return scores


def summarize(rows, compare):
    summary = {}
    for suite in ("published", "supplemental"):
        summary[suite] = {
            mode: aggregate([r for r in rows if r["mode"] == mode and r["suite"] == suite])
            for mode in MODES
        }
    summary["all"] = aggregate(rows)
    summary["methods"] = {mode: aggregate([r for r in rows if r["mode"] == mode]) for mode in MODES}
    summary["compare"] = {
        "requests": len(compare),
        "errors": sum(item["errors"] for item in compare),
        **{
            key: percentiles([r[key] for r in compare if not r["errors"]])
            for key in ("firstEvidenceMs", "allEvidenceMs", "allFinalMs")
        },
    }
    return summary


def paired_results(base, candidate):
    """Keep regressions and gains visible when the overall score is unchanged."""
    groups = {k: [] for k in MODES}
    for left, right in zip(base["rows"], candidate["rows"], strict=True):
        if any(left[k] != right[k] for k in ("repeat", "question", "mode", "kind", "suite")):
            raise FoundryError("Benchmark pairs are out of order.")
        groups[left["mode"]].append((left, right))

    def summary(pairs):
        valid = [
            (a, b)
            for a, b in pairs
            if all(r["status"] not in {"error", "unavailable"} for r in (a, b))
        ]

        def score(row):
            if row["kind"] == "missing":
                return int(row["status"] in {"abstained", "no-evidence"})
            return sum(row["answerCovered"])

        return {
            "pairs": len(pairs),
            "failedPairs": len(pairs) - len(valid),
            "higherScore": sum(score(b) > score(a) for a, b in valid),
            "lowerScore": sum(score(b) < score(a) for a, b in valid),
            "sameScore": sum(score(b) == score(a) for a, b in valid),
            "fasterEvidence": sum(b["evidenceMs"] < a["evidenceMs"] for a, b in valid),
            "fasterFinal": sum(b["finalMs"] < a["finalMs"] for a, b in valid),
            "pairedEvidenceDeltaMs": percentiles(
                [b["evidenceMs"] - a["evidenceMs"] for a, b in valid]
            ),
            "pairedFinalDeltaMs": percentiles([b["finalMs"] - a["finalMs"] for a, b in valid]),
        }

    return {m: summary(pairs) for m, pairs in groups.items()}


def make_state(client, work):
    started = perf_counter()
    search = Search(load_archive(client, work)) if client else Search()
    state = SimpleNamespace(foundry=client, limit=asyncio.Semaphore(3), search=search)
    return state, elapsed(started)


def report_delta(base, candidate):
    def diff(key, section="all"):
        left = base["summary"][section][key]
        right = candidate["summary"][section][key]
        if isinstance(left, dict) or left is None or right is None:
            return {
                name: round(right[name] - left[name], 1) if left and right else None
                for name in ("p50", "p95")
            }
        return right - left

    delta = {
        k: diff(k)
        for k in (
            "errors",
            "available",
            "evidenceCovered",
            "evidenceComplete",
            "answerCovered",
            "answerComplete",
            "abstained",
            "factsPresent",
            "evidenceMs",
            "finalMs",
            "answeredMs",
        )
    }
    delta["compare"] = {
        key: diff(key, "compare")
        for key in ("errors", "firstEvidenceMs", "allEvidenceMs", "allFinalMs")
    }
    delta["paired"] = paired_results(base, candidate)
    return delta


def review(report):
    """Deterministic blind pairs, with the key saved separately from the review."""
    pairs, key = [], {}
    for index, (left, right) in enumerate(
        zip(report["baseline"]["rows"], report["foundry"]["rows"], strict=True)
    ):
        if left["repeat"] != 1:
            continue
        items = []
        for r in (left, right):
            a = r["answer"] or {}
            blocks = a.get("synthesis", {}).get("claims", a.get("blocks", []))
            items.append(
                [{"text": b["text"], "refs": b["refs"]} for b in blocks]
                if r["status"] not in {"error", "unavailable"}
                else None
            )
        swapped = int(digest([index, report["created"]])[:2], 16) % 2
        key[str(index + 1)] = "AB"[1 - swapped]
        pairs.append(
            {
                "id": index + 1,
                "question": left["question"],
                "mode": left["mode"],
                "A": items[swapped],
                "B": items[1 - swapped],
            }
        )
    return pairs, key


async def run(client=None, work=WORK, repeats=1):
    if not 1 <= repeats <= 5:
        raise ValueError("Choose 1 to 5 repetitions.")
    report = {
        "format": FORMAT,
        "created": datetime.now(UTC).isoformat(),
        "fingerprint": fingerprint(),
        "repeats": repeats,
    }
    names = ["baseline", "foundry"] if client else ["baseline"]
    before = client.stats() if client else {}
    states = {}
    for name in names:
        state, load_ms = make_state(client if name == "foundry" else None, work)
        states[name] = state
        report[name] = {"loadIndexMs": load_ms, "rows": [], "comparisons": []}
    rows = panel(states["baseline"].search.archive.units)
    for rep in range(repeats):
        for i, row in enumerate(rows):
            print(f"Panel {rep + 1}/{repeats} · {i + 1}/{len(rows)}", flush=True)
            for offset in range(len(MODES)):
                mode = MODES[(i + rep + offset) % len(MODES)]
                # Balance which backend goes first within every mode. Using
                # the parity of the rotated mode index would couple the two.
                order = names if (offset + i // len(MODES)) % 2 == 0 else names[::-1]
                for name in order:
                    (score,) = await trial(states[name], row, [mode])
                    report[name]["rows"].append({**score, "repeat": rep + 1})
            if row["question"] in COMPARE:
                for name in names if (i + rep) % 2 == 0 else names[::-1]:
                    scores = await trial(states[name], row, MODES)
                    report[name]["comparisons"].append(
                        {
                            "question": row["question"],
                            "repeat": rep + 1,
                            "firstEvidenceMs": min(r["evidenceMs"] for r in scores),
                            "allEvidenceMs": max(r["evidenceMs"] for r in scores),
                            "allFinalMs": max(r["finalMs"] for r in scores),
                            "errors": sum(r["status"] in {"error", "unavailable"} for r in scores),
                            "rows": scores,
                        }
                    )
    for name in names:
        data = report[name]
        data["summary"] = summarize(data["rows"], data["comparisons"])
    if client:
        report["foundry"]["usage"] = client.usage_since(before)
        report["foundry"]["live"] = client.live
        report["foundry"]["models"] = {
            key: client.stats()["models"].get(key) for key in (CHAT, EMBED)
        }
        report["foundry"]["chatDeployment"] = identity(client, chat=True)
        report["foundry"]["index"] = file_hash(work / "vectors.npz")
        report["delta"] = report_delta(report["baseline"], report["foundry"])
        pairs, key = review(report)
        save(work / "blind.json", pairs)
        save(work / "key.json", key)
    save(work / ("benchmark.json" if client else "baseline.json"), report)
    check_baseline(report["baseline"]["rows"])
    return {
        **{k: report[k]["summary"] for k in names},
        "delta": report.get("delta"),
        "benchmark": file_hash(work / "benchmark.json") if client else None,
    }


def check_baseline(rows):
    published = json.loads((PUBLIC / "evaluation.json").read_text(encoding="utf-8"))
    by_question = {r["question"]: r["results"] for r in published["rows"]}
    observed = set()
    for row in rows:
        if row["suite"] != "published":
            continue
        pair = row["question"], row["mode"]
        observed.add(pair)
        expected = by_question[pair[0]][pair[1]]
        if any(row.get(k) != v for k, v in expected.items()):
            raise FoundryError("Baseline failed to reproduce the published evaluation.")
    if len(observed) != len(by_question) * len(MODES):
        raise FoundryError("Incomplete baseline.")
