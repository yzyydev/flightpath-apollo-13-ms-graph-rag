"""Keep Explorer usable while a new worker starts or a single engine fails."""

import asyncio
import json
from threading import Event
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from atlas import server
from atlas.examples import build

QUESTION = "How did duct tape save lives?"


def rows(response):
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "content-encoding" not in response.headers
    events = [json.loads(s.removeprefix("data: ")) for s in response.text.splitlines() if s]
    result = {e["mode"]: e["answer"] for e in events}
    assert len(result) == len(events)
    return result


@pytest.fixture
def private():
    # Exercise exactly the hosted startup policy, without placing the shared
    # ASGI authentication middleware on the process-global app in other tests.
    server.app.state.private = True
    try:
        yield server.app
    finally:
        server.app.state.private = False
        server.app.state.examples = {}


def test_cold_examples_and_live_results_share_the_engine_and_sources(private, monkeypatch):
    example = asyncio.run(build([QUESTION]))
    private.state.examples = example
    unlock = Event()
    starts = []
    real = server.load_index

    def cold(state):
        starts.append(True)
        assert unlock.wait(10)
        real(state)

    monkeypatch.setattr(server, "load_index", cold)
    payload = {"question": QUESTION, "modes": ["drift", "basic", "global"]}
    with (
        patch.object(server, "load_lab", side_effect=AssertionError) as lab,
        TestClient(private) as client,
    ):
        try:
            first = client.post("/api/ask", json={"question": QUESTION})
            assert "example" in first.headers["server-timing"]
            cached = rows(client.post("/api/compare", json=payload))
            assert set(cached) == set(payload["modes"])
            cached["local"] = first.json()
            assert all(r.pop("example") is True for r in cached.values())
            assert cached == example[QUESTION]
            assert "B7367" in {r for b in cached["local"]["blocks"] for r in b["refs"]}
            with patch.object(server, "STARTUP_SECONDS", 0.02):
                # Only exact matches can use the image's saved runs.
                reply = client.post("/api/ask", json={"question": QUESTION[:-1]})
                assert reply.status_code == 503
        finally:
            unlock.set()
        assert client.post("/api/ask", json={"question": QUESTION[:-1]}).status_code == 200
        reply = client.post("/api/ask", json={"question": QUESTION})
        assert "search;dur" in reply.headers["server-timing"]
        live = rows(client.post("/api/compare", json=payload))
        live["local"] = reply.json()
        assert starts == [True]
        assert set(live) == set(cached)
        for mode, answer in live.items():
            assert "example" not in answer
            for key in ["question", "engine", "blocks", "mode"]:
                assert answer[key] == cached[mode][key]
        lab.assert_not_called()


def test_bad_requests_do_not_load_the_private_index(private):
    with (
        patch.object(server, "load_index", side_effect=AssertionError) as load,
        TestClient(private) as client,
    ):
        for modes in [None, [], ["local"] * 2, ["fake"], "basic", [1], ["basic"] * 5]:
            assert (
                client.post("/api/compare", json={"question": QUESTION, "modes": modes}).status_code
                == 422
            )
        assert (
            client.post(
                "/api/compare", json={"question": "x" * 8001, "modes": ["local"]}
            ).status_code
            == 413
        )
        assert (
            client.post("/api/compare", json={"question": " ", "modes": ["local"]}).status_code
            == 422
        )
        load.assert_not_called()


def test_rejected_startup_is_retried_and_method_failure_is_isolated(private, monkeypatch):
    calls = []

    def loader(state):
        calls.append(True)
        if len(calls) == 1:
            raise OSError("Temporary failure")

    async def retrieve(state, question):
        if question.mode == "drift":
            raise RuntimeError("Single engine failure")
        if question.mode == "global":
            await asyncio.sleep(10)
        return {"mode": question.mode, "question": question.question, "elapsed": 0}

    monkeypatch.setattr(server, "load_index", loader)
    monkeypatch.setattr(server, "retrieve", retrieve)
    monkeypatch.setattr(server, "SEARCH_SECONDS", 0.03)
    with TestClient(private) as client:
        assert client.post("/api/ask", json={"question": QUESTION}).status_code == 503
        data = {"question": QUESTION, "modes": ["global", "drift", "local", "basic"]}
        result = rows(client.post("/api/compare", json=data))
        assert result["global"] is result["drift"] is None
        assert result["local"]["mode"] == "local"
        assert result["basic"]["mode"] == "basic"
        assert list(result)[-1] == "global"
        assert (
            client.post("/api/ask", json={"question": QUESTION, "mode": "global"}).status_code
            == 504
        )
        assert len(calls) == 2
