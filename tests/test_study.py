"""Portable index, browser API and optional generation boundary."""

import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Event

import pytest
from fastapi.testclient import TestClient

from atlas import llama
from atlas.corpus import PUBLIC
from atlas.server import app
from atlas.standard import QUESTION
from atlas.synthesis import new_numbers

WEB = "http://127.0.0.1:3000"
RUNS = json.loads((PUBLIC / "model-study.json").read_text(encoding="utf-8"))
TAPE = {"question": "How did duct tape save lives?", "mode": "local"}
PRESSURE = "What was the maximum allowable carbon dioxide partial pressure?"


@pytest.fixture
def web():
    with TestClient(app, base_url=WEB) as client:
        yield client


@pytest.mark.parametrize("kind", ["query", "lookup"])
@pytest.mark.parametrize("run", [1, 2])
def test_native_retrieval_matches_frozen_search_records(web, run, kind):
    expected = RUNS[run - 1][kind]
    result = web.post("/api/study", json={"question": expected["question"], "run": run})
    assert result.status_code == 200
    data = result.json()
    assert data["answer"] is data["model"] is data["tokens"] is None
    assert data["seeds"] == 5 and data["tokenizer"] == "MiniLM"
    assert data["records"] == expected["records"]
    assert data["sources"] == expected["sources"]
    assert all(
        f"-----{section}-----" in data["context"]
        for section in ["Reports", "Entities", "Relationships", "Sources"]
    )


def test_study_inputs_are_bounded_and_generation_is_opt_in(web):
    health = web.get("/api/health").json()
    assert health["languageModel"] is None
    assert health["studyRuns"] == [1, 2]
    question = {"question": PRESSURE, "run": 1}
    for params in [
        {"run": True},
        {"run": 0},
        {"run": 3},
        {"seeds": 9},
        {"seeds": 0},
        {"seeds": "1"},
        {"generate": "no"},
        {"question": " "},
        {"model": "other"},
    ]:
        assert web.post("/api/study", json={**question, **params}).status_code == 422
    assert web.post("/api/study", json={**question, "generate": True}).status_code == 404
    assert web.post("/api/draft", json=TAPE).status_code == 404
    assert web.post("/api/model-method", json=TAPE).status_code == 404
    for update in [{"run": 3}, {"run": True}, {"mode": "other"}, {"messages": []}]:
        assert web.post("/api/model-method", json={**TAPE, **update}).status_code == 422
    assert web.post("/api/ask", content=b"q").status_code == 415
    for route in ["ask", "study", "draft", "radio", "model-method"]:
        reply = web.post(
            "/api/" + route,
            content=iter([b" " * 4000, b" " * 4001]),
            headers={"content-type": "application/json; charset=utf-8"},
        )
        assert reply.status_code == 413


def test_parallel_contexts_are_isolated_and_the_setting_changes_the_search(web):
    def records(key):
        n, seeds = key
        body = {"question": PRESSURE, "seeds": seeds, "run": n}
        answer = web.post("/api/study", json=body)
        assert answer.status_code == 200
        return answer.json()["records"]

    inputs = [(1, 1), (2, 5), (2, 1), (1, 5)]
    originals = [records(k) for k in inputs]
    assert len(originals[0]["relationships"]) < len(originals[3]["relationships"])
    assert len(originals[2]["sources"]) < len(originals[1]["sources"])
    with ThreadPoolExecutor(max_workers=4) as pool:
        assert list(pool.map(records, inputs * 3)) == originals * 3


def test_number_review_is_a_literal_match():
    assert new_numbers("0.1 to 7.5 mm Hg at 090:09:17", "7.5, 0.1 and 090:09:17") == []
    assert new_numbers("7.50 or 19,000 or 7.50", "7.5, 19, 000") == ["7.50", "19,000"]


def test_model_lifecycle_isolation_busy_response_and_cited_inputs(monkeypatch):
    # Exercise HTTP through the real retrievers. Keep the default test suite
    # free of the optional model download and llama.cpp executable.
    calls = []
    waiting, release, closed = Event(), Event(), Event()

    class TestModel:
        def chat(self, messages, schema=None, max_tokens=0):
            calls.append(messages)
            if len(calls) == 1:
                waiting.set()
                assert release.wait(10)
            return "A draft with 9876 in it.", {"prompt_tokens": 38, "completion_tokens": 6}

        def request(self, route, body):
            assert route == "/tokenize"
            return {"tokens": list(body["content"].split())}

    @contextmanager
    def serve(log):
        try:
            yield TestModel()
        finally:
            closed.set()

    monkeypatch.setattr(llama, "serve", serve)
    monkeypatch.setattr(app.state, "use_model", True)
    with TestClient(app, base_url=WEB) as client:
        assert client.get("/api/health").json()["languageModel"] == llama.NAME
        for headers in [
            {"origin": "http://another.example"},
            {"host": "another.example"},
            {"sec-fetch-site": "cross-site"},
        ]:
            assert client.post("/api/draft", json=TAPE, headers=headers).status_code == 403
            assert client.post("/api/model-method", json=TAPE, headers=headers).status_code == 403
        assert client.post("/api/draft", json={**TAPE, "blocks": []}).status_code == 422
        assert (
            client.post("/api/draft", json={"question": "Who won the World Cup?"}).status_code
            == 422
        )
        assert calls == []
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(client.post, "/api/draft", json=TAPE, headers={"origin": WEB})
            try:
                assert waiting.wait(10)
                assert client.post("/api/draft", json=TAPE).status_code == 429
                assert client.post("/api/model-method", json=TAPE).status_code == 429
                assert (
                    client.post(
                        "/api/study", json={"question": QUESTION, "run": 2, "generate": True}
                    ).status_code
                    == 429
                )
                answer = client.post("/api/ask", json=TAPE).json()
            finally:
                release.set()
            result = future.result()
        assert result.status_code == 200
        data = result.json()
        assert data["blocks"] == answer["blocks"]
        assert all(block["text"] in calls[0][0]["content"] for block in data["blocks"])
        assert calls[0][1] == {"role": "user", "content": TAPE["question"]}
        assert data["newNumbers"] == ["9876"]
        assert data["tokens"] == {"prompt": 38, "output": 6}
        reply = client.post("/api/study", json={"question": QUESTION, "run": 2, "generate": True})
        assert reply.status_code == 200
        value = reply.json()
        assert value["answer"] == data["draft"]
        assert value["context"] in calls[1][0]["content"]
        assert value["tokenizer"] == "Qwen3"
        assert value["sources"]
        method = client.post("/api/model-method", json={"question": QUESTION})
        assert method.status_code == 200
        trace = method.json()
        assert trace["mode"] == "local" and trace["run"] == 2
        assert trace["answer"] == value["answer"]
        assert len(trace["calls"]) == 1
        trace_call = trace["calls"][0]
        assert trace_call["messages"] == calls[1] == calls[2]
        assert trace_call["records"] == value["records"]
        assert trace_call["sources"] == value["sources"]
        assert trace_call["output"] == 6 and trace_call["prompt"] == 38
    assert closed.is_set()
