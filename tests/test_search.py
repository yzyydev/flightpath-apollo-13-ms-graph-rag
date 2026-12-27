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


@pytest.mark.parametrize("mode", ["local", "global", "drift"])
def test_co2_operating_rule_and_filter_result_are_separate(web, mode):
    limit = ask(web, "What was the maximum allowable carbon dioxide partial pressure?", mode)
    effect = ask(web, "How much did CO2 drop?", mode)
    assert limit["blocks"][0]["edge"] == "R108"
    assert "limited its partial pressure to 7.5 mm Hg" in limit["blocks"][0]["text"]
    assert effect["blocks"][0]["edge"] == "R115"
    assert "0.1 mm Hg" in effect["blocks"][0]["text"]
    oxygen = ask(web, "What was the oxygen pressure limit?", mode)
    assert "Carbon dioxide limit" not in oxygen["trace"]["topics"]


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


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("When did the tank explode?", "R70"),
        ("Why did the tank fail?", "R67"),
        ("Why was the mission aborted?", "R85"),
        ("Describe the Apollo 13 mission", "R30"),
        ("How many astronauts died on Apollo 13?", "R141"),
        ("Who replaced whom on the crew?", "R5"),
        ("How did duct tape save lives?", "R115"),
        ("What was the mission’s goal?", "R31"),
        ("What were the roles of the astronauts?", "R1"),
        ("How did the astronauts return safely to Earth?", "R136"),
        ("What were the main problems and their solutions?", "R85"),
    ],
)
def test_questions_retrieve_the_requested_facet(web, question, expected):
    result = ask(web, question)
    assert expected in [b["edge"] for b in result["blocks"]]


@pytest.mark.parametrize(
    "question",
    [
        "How old was Jim Lovell?",
        "What was Fred Haise's favorite song?",
        "What is the connection between Apollo 13 and the Titanic?",
        "Who stars in the movie Apollo 13?",
        "What was the maximum distance from Earth?",
        "Where did Apollo 13 land on Mars?",
    ],
)
def test_mixed_mission_and_missing_facts_abstain(web, question):
    assert not ask(web, question)["blocks"]


@pytest.mark.parametrize("mode", ["local", "global", "drift", "basic"])
def test_observed_records_in_every_search_phase(web, mode):
    result = ask(web, "How did duct tape save lives?", mode)
    trace = result["trace"]
    for phase in trace["steps"]:
        for qty, name, union in [
            ("relationships", "edgeIds", "edges"),
            ("reports", "groupIds", "groups"),
            ("passages", "passageIds", "units"),
        ]:
            ids = phase.get(name, [])
            assert phase[qty] == len(ids)
            assert set(ids) <= set(trace[union])
    if mode != "basic":
        assert {"A5934", "B7367"} <= {r for b in result["blocks"] for r in b["refs"]}
    else:
        assert all(b["refs"][0] in trace["units"] for b in result["blocks"])


def test_connected_path_uses_only_edges_in_the_retrieved_context(web):
    result = ask(web, "How are duct tape and carbon dioxide connected?")
    assert result["trace"]["path"] == ["R113", "R115"]
    assert result["trace"]["path"] == [b["edge"] for b in result["blocks"]]
    assert set(result["trace"]["path"]) <= set(result["trace"]["edges"])


def test_quote_attribution_preserves_a_retrieved_call(web):
    result = ask(web, "Who said “let’s everybody keep cool”?")
    block = result["blocks"][0]
    assert block["quote"] == "056:10:45 · Flight director"
    assert "let's everybody keep cool" in block["text"]
    assert block["refs"] == ["F850"]
    assert "F850" in result["trace"]["units"]


def test_ship_name_in_answer_not_only_in_citation(web):
    result = ask(web, "Which ship picked up the astronauts?")
    assert any("USS Iwo Jima" in b["text"] for b in result["blocks"])


def test_global_can_abstain_when_a_fact_is_missing_from_group_reports(web):
    q = "Who was asking for an income tax extension?"
    assert ask(web, q, "local")["blocks"]
    result = ask(web, q, "global")
    assert result["trace"]["groups"]
    assert not result["blocks"]


@pytest.mark.parametrize("mode", ["local", "global", "drift", "basic"])
def test_direct_speech_uses_only_the_named_speaker(web, mode):
    answer = ask(web, "What did Houston say about gray tape?", mode)
    blocks = answer["blocks"]
    assert answer["trace"]["speech"]["roles"] == ["CAPCOM", "CC"]
    assert all(b["quote"].endswith(" · Houston") for b in blocks)
    if mode in {"local", "drift"}:
        assert blocks and "gray tape" in blocks[0]["text"].lower()
        assert blocks[0]["refs"] == ["A5934"]
    else:
        assert not blocks


@pytest.mark.parametrize("mode", ["local", "global", "drift", "basic"])
def test_never_substitute_a_similar_sounding_quote(web, mode):
    assert not ask(web, 'Who said "let us go home"?', mode)["blocks"]
    answer = ask(web, "Who said “that roll of gray tape”?", mode)
    assert answer["engine"] == "basic"
    assert answer["trace"]["speech"]["words"] == "that roll of gray tape"
    assert answer["blocks"] == [
        {
            "text": "... that roll of gray tape.",
            "quote": "090:11:28 · Jim Lovell",
            "refs": ["A5940"],
        }
    ]


def test_reports_without_requested_words_are_insufficient(web):
    answer = ask(web, "Who said “let’s everybody keep cool”?", "global")
    assert "R16" in answer["trace"]["edges"]
    assert not answer["blocks"]
    drift = ask(web, answer["question"], "drift")
    assert drift["blocks"][0]["refs"] == ["F850"]
    assert "F850" in drift["trace"]["units"]


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("What happened?", {"R68", "R67"}),
        ("Tell me about the crew", {"R1"}),
        ("Who flew on Apollo 13?", {"R1"}),
        ("Who flew?", {"R1"}),
        ("Did they make it?", {"R141"}),
        ("Compare the two spacecraft", {"R39", "R40", "R136"}),
        ("Compare the LM and CM", {"R39", "R40"}),
        ("Describe the spacecraft", {"R39", "R40", "R41"}),
        ("Which places did Apollo 13 visit?", {"R25", "R124", "R141"}),
        ("Why did they go to the moon?", {"R30", "R31", "R124"}),
        ("Was the return dangerous?", {"R118", "R131"}),
        ("What was it like inside the capsule?", {"R98"}),
        ("What happened to the LM after the accident?", {"R40", "R93"}),
        ("What parts did Houston want for the homemade filter?", {"R111", "R113"}),
    ],
)
def test_short_questions_preserve_the_intent(web, question, expected):
    result = ask(web, question)
    assert result["trace"]["scope"] is None
    assert expected <= {b["edge"] for b in result["blocks"]}


@pytest.mark.parametrize(
    ("question", "lookup"),
    [
        ("How much did the mission cost?", "cost"),
        ("How much money did Apollo 13 spend?", "cost"),
        ("Who was the flight director?", "Flight director"),
        ("What was Fred Haise’s diagnosis?", "medical"),
        ("Which brand of tape did they use?", "gray tape"),
        ("Where was the command module assembled?", "command module"),
        ("How old was Jim Lovell?", "Lovell"),
    ],
)
def test_scope_limits_explain_why_and_open_a_useful_lookup(web, question, lookup):
    result = ask(web, question)
    assert result["blocks"] == []
    assert result["trace"]["scope"]["reason"]
    assert result["trace"]["scope"]["lookup"] == lookup
    assert result["trace"]["steps"]


def test_scope_filter_preserves_resource_questions_and_exact_speech(web):
    for text in [
        "What was the power budget?",
        "What did the flight director do?",
        "What did the flight director say about the cost of the AGS?",
        "Did the backup crew catch measles?",
    ]:
        assert ask(web, text)["trace"]["scope"] is None
    price = ask(web, "Who said “how much does it cost me to keep the AGS up”?")
    assert price["trace"]["scope"] is None
    assert price["blocks"][0]["refs"] == ["F11947"]
    assert price["blocks"][0]["quote"] == "061:36:04 · Flight director"
    parts = ask(web, "Which materials did they use to build the filter?")
    assert {"A5032", "A5934"} <= {r for b in parts["blocks"] for r in b["refs"]}
    assert "gray tape" in " ".join(b["text"] for b in parts["blocks"])
