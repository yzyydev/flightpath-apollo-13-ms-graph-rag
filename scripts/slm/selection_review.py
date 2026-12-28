"""Replay choices and grade anonymous drafts separately from exact evidence selection."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

from atlas import excerpts
from atlas.corpus import ROOT
from scripts.slm.selection import DATA, FIELDS, SETS, cases, pack, run, schedule

REPORT = ROOT / "docs/selection"
METHODS = ("current", "proposed", "same_rules", "control")


def restore(case, trial, choice):
    """Translate a chosen set from display order to the original evidence order."""
    if choice in ("X", ""):
        return choice
    _, mapping = case.reordered(trial)
    return "".join(sorted(mapping[excerpts.LETTERS.index(c)] for c in choice))


def draft(case, method, choice):
    lines = case.lines()
    evidence = "\n\n".join(case.blocks)
    if method == "control":
        return excerpts.assemble(case.question, evidence, lines, None)
    if not choice:
        raise ValueError("A failed call has no draft")
    if method == "proposed":
        if choice == "X":
            return excerpts.MISSING
        return " ".join(lines[excerpts.LETTERS.index(c)].display() for c in sorted(choice))
    if method == "same_rules" and len(choice) > 1:
        raise ValueError("Single-anchor assembly is only defined for one letter")
    if method not in ("current", "same_rules"):
        raise ValueError("Unknown draft method")
    return excerpts.assemble(case.question, evidence, lines, choice)


def ticket(key, text):
    return hashlib.sha256(f"{key}\n{text}".encode()).hexdigest()[:12]


def read_rows(corpus, trial, directory, *, probe=False):
    path = directory / ("format.csv" if probe else f"run{trial}.csv")
    expected = schedule(corpus, trial)
    if probe:
        expected = ((case, method) for case, method in expected if method == "multi")
    with path.open(encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != FIELDS:
            raise ValueError(f"{path} has unexpected columns")
        for (case, method), row in zip(expected, reader, strict=True):
            if (row["id"], row["run"], row["method"]) != (case.key, str(trial), method):
                raise ValueError(f"Bad schedule in {path}")
            if row["status"] != "stop" or row["cache"] != "0":
                raise ValueError(f"Failure or cache reuse on {case.key} in {path}")
            if (
                not math.isfinite(float(row["ms"]))
                or float(row["ms"]) <= 0
                or not 1 <= int(row["tokens"]) <= (4 if method == "single" else 12)
            ):
                raise ValueError(f"Invalid timing or budget for {case.key}")
            choice = row["choice"]
            limit = 1 if method == "single" else 3
            if choice != "X" and not (
                1 <= len(choice) <= limit
                and len(set(choice)) == len(choice)
                and set(choice) <= set(excerpts.LETTERS[: len(case.lines())])
            ):
                raise ValueError(f"Invalid label on {case.key} in {path}")
            yield case, row


def variants(method, choice):
    if method == "single":
        return ("current", "control")
    return ("proposed", "same_rules") if len(choice) == 1 else ("proposed",)


def collect(corpus, trials, directory):
    drafts = {}
    raw = []
    for trial in trials:
        for case, row in read_rows(corpus, trial, directory):
            choice = row["choice"]
            row["letters"] = restore(corpus[case.key], trial, choice)
            for method in variants(row["method"], choice):
                text = draft(case, method, choice)
                code = ticket(case.key, text)
                if drafts.setdefault(code, (case.key, text)) != (case.key, text):
                    raise ValueError("Review ticket collision")
                row[method] = code
            raw.append(row)
    return raw, drafts


def packet(corpus, drafts):
    with (ROOT / "docs/small-models-review.csv").open(encoding="utf-8", newline="") as stream:
        criteria = {row["ID"]: row["Review criterion"] for row in csv.DictReader(stream)}
    for name in list(SETS)[1:]:
        for raw in (DATA / f"{name}.jsonl").read_text(encoding="utf-8").splitlines():
            item = json.loads(raw)
            criteria[item["id"]] = item["criterion"]
    for key, case in corpus.items():
        answers = {code: text for code, (k, text) in sorted(drafts.items()) if k == key}
        if answers:
            yield {
                "id": key,
                "question": case.question,
                "criterion": criteria[key],
                "evidence": case.blocks,
                "drafts": answers,
            }


def read_grades(path, drafts=None):
    with path.open(encoding="utf-8", newline="") as stream:
        grades = {}
        for r in csv.DictReader(stream):
            if r["ticket"] in grades or any(
                r[col] not in ("G", "P", "U") for col in ("primary", "second", "grade") if col in r
            ):
                raise ValueError(f"Invalid grade at {r}")
            if drafts is not None and r["ticket"] in drafts and r["id"] != drafts[r["ticket"]][0]:
                raise ValueError("Grade references the wrong question")
            grades[r["ticket"]] = r["grade"]
        return grades


def export_pairs(path, corpus, raw, drafts, labels, grades):
    """Make paired choices and drafts inspectable without running an LLM."""
    names = {p: name for name, p in SETS.items()}
    with path.open("x", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(
            [
                "set",
                "id",
                "run",
                "question",
                "accepted_sets",
                "single",
                "multi",
                "single_ms",
                "multi_ms",
                *[col for method in METHODS for col in (method + "_grade", method + "_draft")],
                "original_evidence",
            ]
        )
        for i in range(0, len(raw), 2):
            pair = {r["method"]: r for r in raw[i : i + 2]}
            key = pair["single"]["id"]
            case = corpus[key]
            row = [
                names[key[0]],
                key,
                pair["single"]["run"],
                case.question,
                " | ".join(labels[key]),
            ]
            for field in ("letters", "ms"):
                row.extend(pair[m][field] for m in ("single", "multi"))
            for method in METHODS:
                code = pair["single"].get(method) or pair["multi"].get(method)
                row.extend((grades[code], drafts[code][1]) if code else ("n/a", ""))
            row.append(
                "\n".join(
                    f"{letter}. {line.display()}"
                    for letter, line in zip(excerpts.LETTERS, case.lines())
                )
            )
            writer.writerow(
                ["'" + v if v.lstrip().startswith(("=", "+", "-", "@")) else v for v in row]
            )


def paired_results(corpus, raw, grades):
    """Equal weight per question, then per distinct passage order. Pair within display."""
    groups = defaultdict(lambda: defaultdict(list))
    for r in raw:
        key = r["id"]
        order = corpus[key].reordered(int(r["run"]))[0].blocks
        for m in METHODS:
            if m in r:
                groups[key, m][order].append(int(grades[r[m]] == "G"))
    rates = {}
    for key in corpus:
        rates[key] = {}
        expected = groups[key, "current"]
        for m in METHODS:
            orders = groups[key, m]
            if any(len(orders.get(order, ())) != len(v) for order, v in expected.items()):
                continue
            rates[key][m] = statistics.mean(statistics.mean(v) for v in orders.values())
    return rates


def interval(differences):
    """Resample whole questions, keeping each pair and its evidence orders together."""
    import numpy as np

    rng = np.random.default_rng(84291)
    sample = np.array(differences)
    means = [rng.choice(sample, size=(1000, len(sample))).mean(axis=1) for _ in range(50)]
    return np.percentile(np.concatenate(means), [2.5, 97.5]) * 100


def compare(corpus, raw, grades):
    scores = paired_results(corpus, raw, grades)
    for group in ("all", "new"):
        subset = [v for k, v in scores.items() if group == "all" or not k.startswith("q")]
        for m in METHODS:
            if any(m not in v for v in subset):
                print(group, m, "unavailable on some responses")
                continue
            rate = 100 * statistics.mean(v[m] for v in subset)
            print(group, m, f"{rate:.2f}%", end="")
            if m != "current":
                delta = [v[m] - v["current"] for v in subset]
                lo, hi = interval(delta)
                print(
                    f" vs current {100 * statistics.mean(delta):+.2f} pp [{lo:+.2f}, {hi:+.2f}]",
                    end="",
                )
            print()


def summary(raw, labels, grades):
    for trial in sorted({r["run"] for r in raw}):
        rows = [r for r in raw if r["run"] == trial]
        for name, prefix in [*SETS.items(), ("all", "")]:
            subset = [r for r in rows if r["id"].startswith(prefix)]
            exact = Counter(r["method"] for r in subset if r["letters"] in labels[r["id"]])
            passes = Counter(m for r in subset for m in METHODS if m in r and grades[r[m]] == "G")
            print(
                trial,
                name,
                len(subset) // 2,
                *[exact[k] for k in ("single", "multi")],
                *[
                    passes[m] if sum(m in r for r in subset) == len(subset) // 2 else "n/a"
                    for m in METHODS
                ],
            )
    for method in ("single", "multi"):
        data = [r for r in raw if r["method"] == method]
        timing = sorted(float(r["ms"]) for r in data)
        print(
            method,
            "median/p95 ms",
            round(statistics.median(timing), 2),
            timing[math.ceil(0.95 * len(timing)) - 1],
            "counts",
            Counter(0 if r["choice"] == "X" else len(r["choice"]) for r in data),
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--panel", type=Path, default=run.WORK / "panel.json")
    parser.add_argument("--results", type=Path, default=REPORT)
    output = parser.add_mutually_exclusive_group()
    output.add_argument("--csv", type=Path, help="Export scored pairs in original evidence order")
    output.add_argument(
        "--packet", type=Path, help="Create a blind review packet instead of scoring"
    )
    parser.add_argument(
        "--trials", type=int, choices=range(1, 6), default=5, help="Number of completed runs"
    )
    args = parser.parse_args()
    corpus, labels = cases(args.panel)
    frozen = args.results / "inputs.sha256"
    if hashlib.sha256(pack(corpus).encode()).hexdigest() != frozen.read_text().strip():
        raise ValueError("Questions or evidence differ from the recorded benchmark")
    raw, drafts = collect(corpus, range(1, args.trials + 1), args.results)
    if args.packet:
        with args.packet.open("x", encoding="utf-8") as file:
            for row in packet(corpus, drafts):
                print(json.dumps(row, ensure_ascii=False), file=file)
        print(len(drafts), "distinct question/draft pairs")
        return
    grades = read_grades(args.results / "review.csv", drafts)
    if set(drafts) - set(grades) or (args.trials == 5 and set(grades) != set(drafts)):
        raise ValueError("Grades and drafts differ")
    if args.csv:
        export_pairs(args.csv, corpus, raw, drafts, labels, grades)
    print("run set n exact_single exact_multi", *METHODS)
    summary(raw, labels, grades)
    compare(corpus, raw, grades)
    if (args.results / "format.csv").exists():
        probe = [row for _, row in read_rows(corpus, 1, args.results, probe=True)]
        print(
            "Separate format probe",
            len(probe),
            "questions,",
            sum(len(row["choice"]) > 1 for row in probe),
            "multiple,",
            sum("".join(sorted(row["choice"])) in labels[row["id"]] for row in probe),
            "exact",
        )


if __name__ == "__main__":
    main()
