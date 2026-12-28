"""Run a paired LFM sentence-selection benchmark. Only questions and evidence enter inference."""

from __future__ import annotations

import argparse
import csv
import json
import random
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from time import perf_counter

from atlas import excerpts, llama
from atlas.corpus import ROOT, table
from scripts.slm import run, tune

SETS = {"original": "q", "facts": "f", "links": "l", "transfer": "t", "gaps": "g"}
SEEDS = (13, 41, 97, 137, 211)
PROMPT = (
    "Select all sentences needed to answer the question.\n"
    "Return only their letters. Return X if insufficient."
)
FORMAT_HINT = "\nUse commas between letters. Example output: A,C"
DATA = ROOT / "data/selection"
WORK = ROOT / "artifacts/selection"
FIELDS = ["id", "run", "method", "choice", "ms", "tokens", "cache", "status"]


@dataclass(frozen=True)
class Case:
    key: str
    question: str
    blocks: tuple[str, ...]

    def lines(self):
        return excerpts.sentences("\n\n".join(self.blocks))

    def reordered(self, trial):
        """Keep intra-passage sentence order, including speaker and pronoun context."""
        if trial not in range(1, 6):
            raise ValueError("Expected trial 1–5.")
        order = list(range(len(self.blocks)))
        if trial == 3:
            order.reverse()
        elif trial > 3:
            random.Random(f"{self.key}-{SEEDS[trial - 1]}").shuffle(order)
        case = Case(self.key, self.question, tuple(self.blocks[i] for i in order))
        # Track line identity even when two passages have identical sentences.
        original = {
            (line.block, line.position): letter
            for line, letter in zip(self.lines(), excerpts.LETTERS)
        }
        mapping = "".join(original[order[line.block], line.position] for line in case.lines())
        return case, mapping


def cases(panel_path):
    """Build the public fixtures and validate labels without passing them to the runner."""
    panel = tune.panel(panel_path)
    relations = table("relationships")
    result, labels, questions = {}, {}, set()
    for name, prefix in SETS.items():
        rows = (DATA / f"{name}.jsonl").read_text(encoding="utf-8").splitlines()
        if len(rows) != 40:
            raise ValueError(f"Expected 40 items in {name}")
        for i, raw in enumerate(rows, 1):
            item = json.loads(raw)
            key = item["id"]
            if key != f"{prefix}{i:02}":
                raise ValueError(f"Out-of-order case {key}")
            if name == "original":
                question, evidence = tune.inputs(panel[key])
                blocks = evidence.split("\n\n")
            else:
                question, blocks = item["question"], item["blocks"]
                refs = item["refs"]
                if not item["criterion"].strip() or not 2 <= len(refs) == len(blocks) <= 4:
                    raise ValueError(f"Invalid sources for {key}")
                for j, (ref, block) in enumerate(zip(refs, blocks, strict=True), 1):
                    if name in ("facts", "links"):
                        if (
                            not re.fullmatch(r"R[1-9]\d*", ref)
                            or relations[int(ref[1:]) - 1]["description"] != block
                        ):
                            raise ValueError(f"Source mismatch in {key}")
                    elif ref != f"synthetic:{key}:{j}":
                        raise ValueError(f"Wrong synthetic reference for {key}")
            case = Case(key, question, tuple(blocks))
            if question.casefold() in questions or not question.strip():
                raise ValueError(f"Missing or duplicate question in {key}")
            questions.add(question.casefold())
            gold = item["gold"]
            valid = set(excerpts.LETTERS[: len(case.lines())])
            if (
                not gold
                or len(set(gold)) != len(gold)
                or gold != ["X"]
                and any(
                    not s
                    or set(s) - valid
                    or "".join(sorted(set(s))) != s
                    or any(set(other) < set(s) for other in gold)
                    for s in gold
                )
            ):
                raise ValueError(f"Invalid reference labels for {key}")
            result[key] = case
            labels[key] = gold
    return result, labels


def pack(corpus):
    """Portable input. No labels, rubrics, reference IDs or other metadata."""
    return "".join(
        json.dumps([c.key, c.question, c.blocks], ensure_ascii=False) + "\n"
        for c in corpus.values()
    )


def unpack(path):
    data = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        key, question, blocks = json.loads(raw)
        if key in data:
            raise ValueError("Repeated input")
        data[key] = Case(key, question, tuple(blocks))
    if set(data) != {f"{p}{i:02}" for p in SETS.values() for i in range(1, 41)}:
        raise ValueError("Incomplete panel")
    return data


def grammar(labels):
    """One to three distinct labels in any order, comma-separated, or X alone."""
    rules = []

    def alternatives(remaining, depth):
        parts = []
        for label in remaining:
            part = f'"{label}"'
            if depth and len(remaining) > 1:
                rest = remaining.replace(label, "")
                name = f"more{depth}{rest}"
                if name not in defined:
                    defined.add(name)
                    rules.append(f"{name} ::= " + alternatives(rest, depth - 1))
                part += f' ("," {name})?'
            parts.append(part)
        return " | ".join(parts)

    defined = set()
    root = alternatives(labels, 2)
    return "\n".join([f'root ::= {root} | "X"', *rules])


def payload(case, model, method, seed, *, hint=False):
    request = excerpts.selection_request(case.question, case.lines())
    choices = request["choices"]
    if method == "multi":
        request["messages"][0]["content"] = PROMPT + (FORMAT_HINT if hint else "")
        rule = grammar(choices[:-1])
    elif method == "single":
        rule = "root ::= " + " | ".join(json.dumps(letter) for letter in choices)
    else:
        raise ValueError("Unknown selector")
    return {
        "model": model,
        "messages": request["messages"],
        "temperature": 0,
        "seed": seed,
        "max_tokens": 12 if method == "multi" else 4,
        "chat_template_kwargs": {"enable_thinking": False},
        "grammar": rule,
    }


def valid(choice, method, count):
    if choice == "X":
        return True
    parts = choice.split(",")
    return (
        len(parts) <= (3 if method == "multi" else 1)
        and len(set(parts)) == len(parts)
        and all(len(p) == 1 and p in excerpts.LETTERS[:count] for p in parts)
    )


def infer(server, case, trial, method, *, hint=False):
    start = perf_counter()
    data = payload(case, server.model, method, SEEDS[trial - 1], hint=hint)
    choice, tokens, cache, status = "", 0, -1, "invalid"
    try:
        response = server.request("/v1/chat/completions", data)
        first = response["choices"][0]
        status = first["finish_reason"]
        cache = response["timings"]["cache_n"]
        tokens = response["usage"]["completion_tokens"]
        value = first["message"]["content"].strip()
        if (
            status == "stop"
            and valid(value, method, len(case.lines()))
            and 0 < tokens <= data["max_tokens"]
        ):
            choice = value.replace(",", "")
        elif status == "stop":
            status = "invalid"
    except (KeyError, AttributeError, IndexError, TypeError, ValueError, OSError, RuntimeError):
        status = "error"
    return (case.key, trial, method, choice, run.elapsed(start), tokens, cache, status)


def schedule(corpus, trial):
    keys = sorted(corpus)
    random.Random(SEEDS[trial - 1]).shuffle(keys)
    pair = ("single", "multi")
    for i, key in enumerate(keys):
        case, _ = corpus[key].reordered(trial)
        for method in pair if (i + trial) % 2 else pair[::-1]:
            yield case, method


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--panel", type=Path, default=run.WORK / "panel.json")
    parser.add_argument("--out", type=Path, default=WORK)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--prepare", action="store_true", help="Freeze prompts only")
    mode.add_argument(
        "--format-probe", action="store_true", help="Separate diagnostic with a comma example"
    )
    mode.add_argument(
        "--trials", type=int, nargs="+", choices=range(1, 6), default=list(range(1, 6))
    )
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    inputs = args.out / "questions.jsonl"
    if args.prepare:
        content = pack(cases(args.panel)[0])
        with inputs.open("x", encoding="utf-8") as file:
            file.write(content)
        fingerprint = run.digest(inputs)
        (args.out / "inputs.sha256").write_text(fingerprint + "\n", encoding="utf-8")
        print("Inputs", fingerprint)
        return
    if (args.out / "inputs.sha256").read_text().strip() != run.digest(inputs):
        parser.error("Prepared questions have changed")
    corpus = unpack(inputs)
    weights = run.weights(run.WORK.parent, tune.LIQUID)
    trials = [1] if args.format_probe else args.trials
    paths = [
        args.out / ("format.csv" if args.format_probe else f"run{trial}.csv") for trial in trials
    ]
    if any(p.exists() for p in paths) or len(set(paths)) != len(paths):
        parser.error("Use a fresh output directory for each experiment")
    print("Inputs", run.digest(inputs), "model", run.digest(weights), flush=True)
    print(
        subprocess.run(
            ["llama-server", "--version"], capture_output=True, text=True, check=True
        ).stderr[:200]
    )
    with llama.launch(
        args.out / ("format.log" if args.format_probe else "selector.log"),
        weights,
        threads=1,
        context=2048,
        options=run.NO_CACHE,
    ) as (server, process):
        for trial, path in zip(trials, paths, strict=True):
            started = perf_counter()
            failures = 0
            with path.open("x", encoding="utf-8", newline="") as stream:
                writer = csv.writer(stream, lineterminator="\n")
                writer.writerow(FIELDS)
                pairs = schedule(corpus, trial)
                if args.format_probe:
                    pairs = ((case, method) for case, method in pairs if method == "multi")
                for i, (case, method) in enumerate(pairs, 1):
                    row = infer(server, case, trial, method, hint=args.format_probe)
                    writer.writerow(row)
                    failures += row[-1] != "stop" or row[-2] != 0
                    if i % 40 == 0:
                        stream.flush()
                        print(
                            trial,
                            i,
                            "elapsedMs",
                            run.elapsed(started),
                            "failures",
                            failures,
                            flush=True,
                        )
            print(path, run.digest(path), "peakMiB", run.peak_mib(process.pid), flush=True)


if __name__ == "__main__":
    main()
