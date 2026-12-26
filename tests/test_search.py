import pytest
from fastapi.testclient import TestClient

from atlas.server import app


@pytest.fixture(scope="module")
def web():
    with TestClient(app) as client:
        yield client


def ask(web, q, mode="local"):
    response = web.post("/api/ask", json={"question": q, "mode": mode})
    assert response.status_code == 200
    data = response.json()
    assert data["question"] == q
    assert data["mode"] == mode
    return data


@pytest.mark.parametrize(
    ("question", "required"),
    [
        ("What caused the oxygen tank to explode?", ["B5623"]),
        ("Who said Houston we have a problem?", ["A2197"]),
        ("How did duct tape save three astronauts?", ["A5934", "B7367"]),
        ("What is the connection between oxygen and power?", ["B3534", "B5216"]),
        ("Why did Aquarius become a lifeboat?", ["B7284", "B4645"]),
        ("Who was on Apollo 13?", ["B4490"]),
        ("How did the astronauts get home?", ["B7186", "B3993", "B4032"]),
        ("What did the investigation recommend?", ["B7681", "B7723"]),
        ("Who needed an income tax extension?", ["A829"]),
        ("Where did Apollo 13 land?", ["B4041"]),
        ("What day did Apollo 13 splash down?", ["B4041"]),
        ("Why did the crew get so cold?", ["A9795"]),
        ("What was the original landing site?", ["B4465"]),
    ],
)
def test_local_source_recall(web, question, required):
    answer = ask(web, question)
    evidence = {uid for block in answer["blocks"] for uid in block["refs"]}
    assert set(required) <= evidence, answer["blocks"]


@pytest.mark.parametrize("mode", ["basic", "local", "global", "drift"])
def test_query_engines(web, mode):
    answer = ask(web, "How did the astronauts get home?", mode)
    assert answer["engine"] == mode
    trace = answer["trace"]
    assert answer["blocks"] and trace["tokens"] > 0
    assert all(
        block.get("edge") in trace["edges"] or block["refs"][0] in trace["units"]
        for block in answer["blocks"]
    )
    if mode == "basic":
        assert len(trace["units"]) == 8 and not trace["edges"]
    if mode == "local":
        assert trace["nodes"] and trace["units"] and trace["edges"]
    if mode == "global":
        assert len(trace["groups"]) == 7
        assert trace["steps"][-1]["phase"] == "Reduce reports"
    if mode == "drift":
        assert len(trace["followups"]) == 3
        assert len([p for p in trace["steps"] if p["phase"] == "Follow up"]) == 3


@pytest.mark.parametrize(
    "q",
    [
        "Who won the World Cup?",
        "What is the capital of Italy?",
        "Who is Taylor Swift?",
        "Where did Apollo 13 land on Mars?",
        "How do I bake a cheesecake?",
    ],
)
def test_abstain(web, q):
    assert not ask(web, q)["blocks"]


def test_bounded_inputs(web):
    for body in [
        {"question": "   "},
        {"question": "a" * 401},
        {"question": "test", "mode": "unknown"},
        {"question": "test", "url": "not permitted"},
    ]:
        assert web.post("/api/ask", json=body).status_code == 422
    assert web.get("/api/health").json()["graphrag"] == "3.3.0"
