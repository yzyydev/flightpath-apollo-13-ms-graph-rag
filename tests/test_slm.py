"""Offline contracts for the optional CPU comparison. No weights or ports required."""

import asyncio
import csv
import hashlib
import io
import json
from types import SimpleNamespace

import pytest

from atlas import excerpts, llama, standard, synthesis
from atlas.corpus import ROOT
from atlas.foundry.index import TOUR
from scripts.slm import download, prepare, results, run, tune
from scripts.slm import selection as bench
from scripts.slm import selection_review as review


@pytest.fixture(scope="module")
def panel():
    return asyncio.run(prepare.prepare())


def test_five_set_review_matches_the_frozen_inputs_and_saved_drafts(panel, tmp_path):
    source = tmp_path / "panel.json"
    source.write_text(json.dumps(panel))
    corpus, labels = bench.cases(source)
    packed = bench.pack(corpus)
    fingerprint = (review.REPORT / "inputs.sha256").read_text().strip()
    assert hashlib.sha256(packed.encode()).hexdigest() == fingerprint
    inputs = tmp_path / "questions.jsonl"
    inputs.write_text(packed, encoding="utf-8")
    assert bench.unpack(inputs) == corpus
    assert len(corpus) == 200 and list(corpus) == list(labels)
    raw, drafts = review.collect(corpus, range(1, 6), review.REPORT)
    grades = review.read_grades(review.REPORT / "review.csv", drafts)
    assert len(raw) == 2000 and len(drafts) == 709 and drafts.keys() == grades.keys()
    assert [sum(grades[r[m]] == "G" for r in raw if m in r) for m in review.METHODS] == [
        623,
        262,
        578,
        586,
    ]
    assert [
        sum(r["letters"] in labels[r["id"]] for r in raw if r["method"] == m)
        for m in ("single", "multi")
    ] == [255, 262]
    assert all(len(r["choice"]) == 1 for r in raw)
    review.export_pairs(tmp_path / "pairs.csv", corpus, raw, drafts, labels, grades)
    with (tmp_path / "pairs.csv").open(encoding="utf-8-sig", newline="") as stream:
        pairs = list(csv.DictReader(stream))
    assert len({(r["id"], r["run"]) for r in pairs}) == len(pairs) == 1000
    for pair in pairs:
        assert pair["question"] == corpus[pair["id"]].question
        assert pair["accepted_sets"].split(" | ") == labels[pair["id"]]
        for method in review.METHODS:
            code = review.ticket(pair["id"], pair[method + "_draft"])
            assert grades[code] == pair[method + "_grade"]
    probe = list(review.read_rows(corpus, 1, review.REPORT, probe=True))
    assert len(probe) == 200 and all(len(r["choice"]) == 1 for _, r in probe)
    assert sum(r["choice"] in labels[c.key] for c, r in probe) == 47


def test_frozen_panel_exposes_only_the_seven_deliberate_distractions(panel):
    assert len(panel) == 50
    assert {k for k, v in panel.items() if v.get("distraction")} == {
        "q25",
        "q26",
        "q27",
        "q28",
        "q29",
        "q30",
        "q39",
    }
    question = panel["q11"]["request"]
    assert question["messages"][1]["content"] == TOUR
    assert question["max_tokens"] == synthesis.DRAFT_TOKENS
    assert "B7367" in panel["q11"]["refs"]
    for key, case in panel.items():
        req = case["request"]
        if key in standard.STUDY:
            assert req["schema"] == standard.Extraction.model_json_schema()
            assert req["max_tokens"] == 768 and case["refs"] == [key]
        elif case["distraction"]:
            assert case["kind"] == "missing" and req["messages"][0] == question["messages"][0]
    assert set(panel) == {f"q{n:02}" for n in range(1, 41)} | set(standard.STUDY) | {
        "drift",
        "global",
        "basic",
    }
    lookups = {
        v["request"]["messages"][1]["content"]
        for k, v in panel.items()
        if v["kind"] == "lookup" and k != "q37"
    }
    assert lookups == results.lookup_checks().keys()
    assert run.order(panel, 0) == run.order(panel, 0) != run.order(panel, 1)


def test_recorded_choices_reproduce_the_reviewed_drafts(panel):
    """Detect stale grades after a change in retrieval or excerpt assembly."""
    with (ROOT / "docs/draft-review.csv").open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    assert [r["ID"] for r in rows] == [f"q{i:02}" for i in range(1, 41)]
    # Digests cover the actual drafts before qualitative review, never the grades.
    digests = {
        "q_select": "3f09b848c8b80b26eeb40fc610b8d59bdcf3a2292b2fb0955bcf22ac6db2f5bf",
        "l_select": "ff3b0517835c9a08b79f9b79b0b3ad0f7911c2836e3d475f7d2a7d9b3279273d",
        "q_reverse": "dd963309a36a7909e55ebc06c6bd06dac2dafcc1389f138ec62470df9b54070d",
        "l_reverse": "aef0d204e985b8271d387219fadc55212e28f1a0cbcc2e9ab8adc8abafec7201",
        "control": "7ed4e3f4420e6efa1b37c6edd13704724caac59d7453e95684508b3cf3eca26b",
    }
    for trial, digest in digests.items():
        drafts = []
        for row in rows:
            question, evidence = tune.inputs(panel[row["ID"]]["request"])
            if trial.endswith("reverse"):
                evidence = "\n\n".join(reversed(evidence.split("\n\n")))
            choice = None if trial == "control" else row[trial + "_choice"]
            answer = excerpts.assemble(question, evidence, excerpts.sentences(evidence), choice)
            drafts.append((row["ID"], "stop", answer))
        assert hashlib.sha256(json.dumps(drafts).encode()).hexdigest() == digest, trial


def test_draft_prompt_keeps_the_same_quote_evidence_and_limit():
    answer = {
        "question": TOUR,
        "engine": "local",
        "blocks": [{"text": "Tape.", "quote": "Gray."}, {"text": "Filters."}],
    }
    messages, evidence = synthesis.draft_prompt(answer)
    assert evidence == "Gray.\nTape.\n\nFilters."
    assert messages[0]["content"] == synthesis.INSTRUCTION + evidence

    def chat(sent, max_tokens):
        assert sent == messages and max_tokens == 240
        return "Filters.", {"prompt_tokens": 2, "completion_tokens": 1}

    draft = synthesis.summarize(SimpleNamespace(chat=chat, model="trial"), answer)
    assert draft["model"] == "trial" and draft["draft"] == "Filters."
    assert draft["blocks"] == answer["blocks"]
    with pytest.raises(ValueError, match="No evidence"):
        synthesis.draft_prompt({"blocks": []})


def test_downloader_resolves_only_the_exact_revision_and_verifies_bytes(tmp_path, monkeypatch):
    assert run.MODELS[llama.NAME.removesuffix("-Q4_K_M")]["sha256"] == llama.DIGEST
    assert all(not name.endswith(run.DRAFTERS) for name in run.TARGETS)
    name = "LFM3-1.7B"
    digest = hashlib.sha256(b"demo").hexdigest()
    pin = {"sha256": digest, "bytes": 4, "revision": "a" * 40}
    monkeypatch.setitem(run.MODELS, name, pin)
    monkeypatch.setattr(download, "WORK", tmp_path / "slm")
    urls = []
    data = b"demo"

    def fetch(url, timeout):
        urls.append(url)
        if "/api/models/" in url:
            return io.BytesIO(
                json.dumps(
                    {
                        "sha": pin["revision"],
                        "siblings": [
                            {"rfilename": "LICENSE"},
                            {"rfilename": "weights here.gguf", "lfs": {"sha256": digest}},
                        ],
                    }
                ).encode()
            )
        return io.BytesIO(data)

    monkeypatch.setattr(download, "urlopen", fetch)
    path = download.download(name)
    assert path == run.weights(tmp_path, name) and path.read_bytes() == b"demo"
    assert download.download(name) == path and len(urls) == 2
    assert (
        urls[1]
        == f"https://huggingface.co/LiquidAI/{name}-GGUF/resolve/{pin['revision']}/weights%20here.gguf"
    )
    path.write_bytes(b"oops")
    with pytest.raises(ValueError, match="checksum"):
        download.download(name)
    monkeypatch.setattr(download, "WORK", tmp_path / "next" / "slm")
    data = b"extra"
    with pytest.raises(ValueError, match="size"):
        download.download(name)
    assert not list((tmp_path / "next").iterdir())


def test_server_defaults_and_opt_in_reasoning_template(monkeypatch):
    server = llama.Llama(7654, "test", "trial")
    monkeypatch.setattr(server, "request", lambda route, args: args)
    defaults = server.generate([])
    assert (defaults["model"], defaults["temperature"], defaults["seed"]) == ("trial", 0, 13)
    assert not defaults["chat_template_kwargs"]["enable_thinking"]
    assert "reasoning_budget_tokens" not in defaults and "response_format" not in defaults
    changed = server.generate([], run.ANSWER, reasoning_budget=0)
    assert changed["chat_template_kwargs"]["enable_thinking"]
    assert changed["reasoning_budget_tokens"] == 0
    assert changed["response_format"]["json_schema"]["schema"] == run.ANSWER


@pytest.mark.parametrize(
    ("stop", "text", "status"),
    [
        ("length", "cut off", "length"),
        ("stop", "<think>discarded</think> final", "reasoning"),
        ("stop", "  ", "empty"),
        ("stop", " filter ", "stop"),
    ],
)
def test_failure_never_exports_partial_text_or_reasoning(stop, text, status):
    def generate():
        return {
            "choices": [
                {
                    "finish_reason": stop,
                    "message": {"content": text, "reasoning_content": "discarded"},
                }
            ],
            "usage": {"prompt_tokens": 22, "completion_tokens": 5},
            "timings": {"cache_n": 0},
        }

    row = run.measure(SimpleNamespace(generate=generate), {})
    assert row["status"] == status and row["text"] == ("filter" if status == "stop" else "")
    assert row["cached"] == 0 and "discarded" not in json.dumps(row)


def test_transport_errors_omit_diagnostics():
    def generate():
        raise TimeoutError("do not retain this body")

    row = run.measure(SimpleNamespace(generate=generate), {})
    assert row["status"] == "TimeoutError" and set(row) == {"ms", "status"}
    assert run.measure(SimpleNamespace(generate=lambda: {"choices": []}), {})["status"] == "invalid"


def test_invalid_structured_drafts_count_as_misses():
    for value in [
        "broken",
        "{}",
        "[]",
        '{"answer":42}',
        '{"answer":"ok","other":1}',
        '{"answer":"  "}',
        '{"answer":"</think>"}',
    ]:
        assert not results.answer({"status": "stop", "text": value}, True)


def test_summary_counts_failures_and_rejects_stale_cached_or_incomplete_panels(tmp_path):
    name = "Qwen3-0.6B"
    header = {
        "model": name,
        "sha256": llama.DIGEST,
        "panel": "frozen",
        "threads": 1,
        "readyMs": 5,
        "jsonAnswer": True,
    }
    path = tmp_path / "run.jsonl"
    panel = {
        "q01": {
            "kind": "lookup",
            "request": {"messages": [{"content": "\nEvidence\n7.5 mm Hg"}, {"content": "Limit?"}]},
        },
        "q02": {
            "kind": "missing",
            "request": {"messages": [{"content": "\nEvidence\nNo price"}, {"content": "Price?"}]},
        },
    }
    first = {
        "pass": 1,
        "key": "q01",
        "ms": 10,
        "peakMiB": 500,
        "status": "stop",
        "text": '{"answer":"7.5 mm Hg"}',
        "cached": 0,
    }
    second = {"pass": 1, "key": "q02", "ms": 100, "peakMiB": 501, "status": "length"}

    def summary(*rows):
        path.write_text("\n".join(map(json.dumps, rows)))
        return results.summarize(path, panel, "frozen", {"Limit?": "7.5"})

    valid = summary(header, first, second)
    assert valid["latencyMs"] == {"n": 2, "p50": 55, "p95": 100}
    assert valid["lookupHits"] == valid["completed"] == 1 and valid["peakMiB"] == 501
    for bad in [
        (header, first),
        (header, first, first),
        (header, dict(first, cached=3), second),
        (dict(header, panel="other"), first, second),
        (dict(header, sha256="other"), first, second),
    ]:
        with pytest.raises(ValueError):
            summary(*bad)
