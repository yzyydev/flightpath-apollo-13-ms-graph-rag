"""Audit generated examples against real Standard tables, independent of llama.cpp."""

import asyncio
import json
from hashlib import sha256
from importlib.metadata import version
from zipfile import ZipFile

import pytest

from atlas import llama
from atlas.adapters import TokenBudget
from atlas.bundle import BUNDLE, read_run
from atlas.corpus import PUBLIC, as_text, passages
from atlas.embeddings import Encoder
from atlas.model_methods import METHODS, FollowUp, Points, PrimerResponse, run_method
from atlas.standard import QUESTION
from atlas.study import StudyIndex


def test_prompt_archive_contains_the_records_it_claims():
    results = json.loads((PUBLIC / "model-methods.json").read_text())
    assert [r["mode"] for r in results] == list(METHODS)
    with ZipFile(BUNDLE) as bundle:
        tables, _, run = read_run(bundle, 2)
    texts = {p["id"]: as_text(p) for p in passages() if p["id"] in run["passages"]}
    reports = {str(r.community): r.full_content for r in tables["community_reports"].itertuples()}
    schema = {"map": Points, "primer": PrimerResponse, "follow": FollowUp}

    def present(text, prompt):
        return text in prompt or text.replace('"', '""') in prompt

    for result in results:
        assert result["index"] == sha256(BUNDLE.read_bytes()).hexdigest()
        assert result["model"] == llama.NAME
        assert result["graphrag"] == version("graphrag")
        assert result["run"] == 2 and result["question"] == QUESTION
        assert result["answer"] == result["calls"][-1]["reply"]
        for call in result["calls"]:
            stage = call["stage"]
            assert call["output"] > 0 and call["prompt"] > 0
            assert call["reply"].strip()
            assert call["messages"][-1]["role"] == "user"
            if stage in schema:
                schema[stage].model_validate_json(call["reply"])
            if stage not in {"expand", "primer", "follow"}:
                assert call["messages"][-1]["content"] == result["question"]
            records = call["records"]
            prompt = call["messages"][0]["content"]
            assert call["sources"] == [run["unit_ids"][i] for i in records.get("sources", [])]
            assert set(call["sources"]) == {
                uid for uid, text in texts.items() if present(text, prompt)
            }
            assert set(records.get("reports", [])) == {
                uid for uid, text in reports.items() if present(text, prompt)
            }
            for kind in ("entities", "relationships"):
                assert set(records.get(kind, [])) <= set(
                    tables[kind]["human_readable_id"].astype(str)
                )
    basic, local, global_result, drift = results
    assert len(basic["calls"]) == len(local["calls"]) == 1
    assert len(basic["calls"][0]["sources"]) == 5
    assert set(basic["calls"][0]["sources"]) == set(local["calls"][0]["sources"])
    assert basic["calls"][0]["sources"] != local["calls"][0]["sources"]
    assert local["calls"][0]["records"] == run["query"]["records"]
    assert local["answer"] == run["query"]["answer"]
    assert "A5995" in basic["calls"][0]["sources"] and "arch" in basic["answer"]
    assert "communication tool" in local["answer"]
    assert "reentry" in global_result["answer"]
    global_calls = global_result["calls"]
    assert global_calls[-1]["stage"] == "reduce"
    assert all(c["stage"] == "map" for c in global_calls[:-1])
    assert sorted(k for c in global_calls[:-1] for k in c["records"]["reports"]) == sorted(reports)
    assert [c["stage"] for c in drift["calls"]] == [
        "expand",
        "primer",
        "follow",
        "follow",
        "follow",
        "reduce",
    ]
    assert len(drift["calls"][0]["records"]["reports"]) == 1
    assert len(drift["calls"][1]["records"]["reports"]) == 3
    proposed = json.loads(drift["calls"][1]["reply"])["follow_up_queries"]
    assert len(proposed) == 5
    for follow in drift["calls"][2:-1]:
        assert follow["messages"][-1]["content"] in proposed
        assert follow["sources"]
        assert "A5995" not in follow["sources"]


class ControlledModel:
    """Supply protocol-valid responses to test real retrieval without an LLM."""

    def __init__(self):
        self.budget = TokenBudget()

    def request(self, route, body):
        assert route == "/tokenize"
        return {"tokens": self.budget.encode(body["content"])}

    def chat(self, messages, schema, max_tokens):
        title = schema and schema["title"]
        response = {
            "Points": {"points": [{"description": "Test finding", "score": 85}]},
            "PrimerResponse": {
                "intermediate_answer": "Test overview",
                "score": 66,
                "follow_up_queries": [
                    f"What did they do with the {item}?"
                    for item in ["tape", "bag", "card", "filter", "cartridge"]
                ],
            },
            "FollowUp": {
                "response": "Test follow-up answer",
                "score": 81,
                "follow_up_queries": ["When did the crew complete it?"],
            },
            None: "Test response",
        }[title]
        return (
            response if title is None else json.dumps(response),
            {"prompt_tokens": 321, "completion_tokens": 9},
        )


@pytest.fixture(scope="module")
def index(tmp_path_factory):
    return StudyIndex(1, tmp_path_factory.mktemp("comparison"), Encoder(), TokenBudget(), full=True)


@pytest.mark.parametrize("method", METHODS)
def test_four_native_engines_on_the_other_index(method, index):
    question = "Which materials could be used?"
    result = asyncio.run(run_method(index, ControlledModel(), method, question))
    assert result["mode"] == method and result["run"] == 1
    assert result["question"] == question
    assert result["answer"] == "Test response"
    calls = result["calls"]
    assert all(c["prompt"] == 321 and c["output"] == 9 for c in calls)
    if method == "global":
        assert "Test finding" in calls[-1]["messages"][0]["content"]
        assert not any(c["sources"] for c in calls)
    elif method == "drift":
        assert len(calls) == 6
        assert "Test follow-up answer" in calls[-1]["messages"][0]["content"]
        assert calls[2]["records"]["entities"]
    else:
        assert len(calls) == 1
        assert calls[0]["sources"]
        assert ("entities" in calls[0]["records"]) == (method == "local")


def test_failed_calls_cannot_be_published_as_a_success(index):
    class Broken(ControlledModel):
        def chat(self, messages, schema, max_tokens):
            raise RuntimeError("model stopped")

    with pytest.raises(RuntimeError, match="failed to finish"):
        asyncio.run(run_method(index, Broken(), "basic", QUESTION))


def test_prompt_variants_change_only_the_selected_blocks():
    from atlas.variants import select_blocks, split_prompt

    original = json.loads((PUBLIC / "model-methods.json").read_text())[1]
    result = json.loads((PUBLIC / "prompt-variants.json").read_text())
    for name in ("model", "index", "question", "run"):
        assert result[name] == original[name]
    call = original["calls"][0]
    assert result["sources"] == call["sources"]
    parts = split_prompt(call["messages"])
    assert "communication tool" in parts["reports"]
    assert "Take a cue card, form an arch" in parts["sources"]
    assert len(result["variants"]) == 4
    pairs = set()
    for trial in result["variants"]:
        reports, graph = trial["reports"], trial["graph"]
        pairs.add((reports, graph))
        system = select_blocks(parts, reports, graph)
        assert system.startswith(parts["instructions"])
        assert system.endswith(parts["sources"])
        assert ("-----Reports-----" in system) == reports
        assert ("-----Entities-----" in system) == graph
        assert ("-----Relationships-----" in system) == graph
        assert sha256(system.encode()).hexdigest() == trial["sha256"]
        assert trial["answer"].strip() and trial["output"] > 0 and trial["prompt"] > 0
        assert ("communication tool" in trial["answer"]) == reports
        assert "arch" not in trial["answer"]
        if reports and graph:
            assert system == call["messages"][0]["content"]
            assert trial["answer"] == call["reply"]
    assert len(pairs) == 4


def test_reject_incomplete_or_reordered_prompt_sections():
    from atlas.variants import split_prompt

    with pytest.raises(ValueError):
        split_prompt([])
    for text in [
        "-----Sources-----",
        "-----Sources----------Entities----------Reports-----",
        "-----Reports----------Entities----------Sources-----",
    ]:
        with pytest.raises(ValueError):
            split_prompt([{"role": "system", "content": text}, {"role": "user", "content": "Q"}])
