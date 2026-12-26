"""Radio cutoffs apply to both the source texts and their embeddings."""

from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pytest
from fastapi.testclient import TestClient

from atlas.corpus import as_text, passages
from atlas.radio import elapsed
from atlas.server import app

ALARM = "MAIN B BUS UNDERVOLT"
END = elapsed("142:55:12")
RADIO = {p["id"]: p["rows"] for p in passages() if "rows" in p}


@pytest.fixture(scope="module")
def web():
    with TestClient(app) as client:
        yield client


def retrieve(web, question, time, channel="both"):
    until = elapsed(time)
    data = {"question": question, "until": until, "channel": channel}
    response = web.post("/api/radio", json=data)
    assert response.status_code == 200
    result = response.json()
    assert data.items() <= result.items()
    rows = {
        uid: [r for r in turns if elapsed(r[0]) <= until]
        for uid, turns in RADIO.items()
        if channel == "both" or uid[0] == channel
    }
    assert result["calls"] == sum(map(len, rows.values()))
    assert result["passages"] == sum(bool(r) for r in rows.values())
    assert len(result["results"]) == min(result["passages"], 3)
    scores = []
    for record in result["results"]:
        assert record["rows"] == rows[record["id"]]
        scores.append(record["score"])
    assert sorted(scores, reverse=True) == scores
    return result


def test_stop_before_and_at_the_warning(web):
    before = retrieve(web, ALARM, "055:55:34")
    assert ALARM not in str(before["results"])
    now = retrieve(web, ALARM, "055:55:35")
    assert now["calls"] == before["calls"] + 1
    assert (now["clipped"], now["excluded"]) == (2, 8)
    warning = now["results"][0]
    assert warning["id"] == "A2197"
    assert warning["rows"] == RADIO["A2197"][:4]
    # The next line at 055:55:42 must not enter the ranking calculation.
    encoder = web.app.state.search.archive.encoder
    vector = encoder.vector(as_text(warning))
    expected = vector @ encoder.vector(ALARM)
    assert warning["score"] == pytest.approx(expected, abs=1e-6)


def test_empty_launch_and_complete_window(web):
    empty = retrieve(web, "Apollo", "000:00:00")
    assert empty["results"] == [] and empty["calls"] == empty["excluded"] == 0
    assert retrieve(web, "Apollo", "000:00:02")["calls"] == 1
    full = retrieve(web, "launch", "142:55:12")
    assert (full["calls"], full["passages"], full["clipped"]) == (15143, 2125, 0)
    assert retrieve(web, "launch", "142:55:12", "A")["calls"] == 10876
    assert retrieve(web, "launch", "142:55:12", "F")["calls"] == 4267


@pytest.mark.parametrize(
    "time",
    ["055:50:55", "056:09:07", "056:09:16", "095:00:02", "127:27:00", "142:55:12"],
)
def test_entire_search_window_has_no_future_evidence(web, time):
    until = elapsed(time)
    allowed, _, _ = web.app.state.radio.window(until, "both")
    expected = {
        uid: rows
        for uid, turns in RADIO.items()
        if (rows := [r for r in turns if elapsed(r[0]) <= until])
    }
    assert {s.unit.id: s.rows for s in allowed} == expected
    for s in allowed:
        assert s.unit.text == as_text({"rows": expected[s.unit.id]})
        assert s.unit.relationship_ids is s.unit.entity_ids is None
        if s.rows != RADIO[s.unit.id]:
            vector = web.app.state.search.archive.encoder.vector(s.unit.text)
            np.testing.assert_array_equal(s.vector, vector)
    if time == "055:50:55":
        # A later-stamped TELMU line separates these calls in the source.
        assert expected["F143"] == RADIO["F143"][::2][:2]


def test_simultaneous_channels_and_times_remain_independent(web):
    choices = [
        ("056:09:07", "A"),
        ("056:09:16", "F"),
        ("056:09:07", "both"),
        ("056:09:16", "both"),
    ]

    def run(pair):
        return retrieve(web, "venting something", *pair)

    results = [run(p) for p in choices]
    with ThreadPoolExecutor(max_workers=4) as pool:
        assert list(pool.map(run, choices * 2)) == results * 2


def test_request_validation_and_no_postflight_channel(web):
    for update in [
        {"until": -1},
        {"until": END + 1},
        {"until": True},
        {"until": "555"},
        {"channel": "B"},
        {"question": ""},
        {"question": "x" * 401},
        {"rows": []},
    ]:
        body = {"until": 0, "question": "times", **update}
        assert web.post("/api/radio", json=body).status_code == 422
