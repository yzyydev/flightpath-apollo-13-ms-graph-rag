import json
from types import SimpleNamespace

import pytest

from atlas.corpus import PUBLIC, passages
from atlas.evaluate import audit, cases, summarize
from atlas.search import MODES


def test_evaluation_snapshot_has_valid_references_and_totals():
    dataset = json.loads((PUBLIC / "evaluation.json").read_text(encoding="utf-8"))
    units = {p["id"] for p in passages()}
    rows = dataset["rows"]
    assert len(rows) == 30
    assert dataset["version"] == "3.3.0"
    assert [{k: v for k, v in row.items() if k != "results"} for row in rows] == list(cases(units))
    for mode in MODES:
        assert dataset["summary"][mode] == summarize(rows, mode)
        for row in rows:
            score = row["results"][mode]
            assert score["engine"] in (mode, "basic")
            assert set(score["cited"]) <= units
            assert score["covered"] == [
                bool(set(anchor) & set(score["cited"])) for anchor in row["anchors"]
            ]
            assert all(
                not covered or available
                for covered, available in zip(score["covered"], score["available"], strict=True)
            )
    assert all(m["abstained"] == 6 for m in dataset["summary"].values())


def test_untraceable_quotes_and_links_fail_the_audit():
    archive = SimpleNamespace(
        units={"B1": {"text": "A passage."}},
        edges={"R1": {"description": "A claim.", "refs": ["B1"]}},
    )
    response = {
        "blocks": [{"text": "A passage.", "refs": ["B1"]}],
        "trace": {"edges": [], "units": ["B1"]},
    }
    assert audit(response, archive) == ({"B1"}, {"B1"})
    response["blocks"][0]["text"] = "Invented quote"
    with pytest.raises(ValueError, match="excerpt"):
        audit(response, archive)
    response["blocks"] = [{"text": "A claim.", "refs": ["B1"], "edge": "R1"}]
    with pytest.raises(ValueError, match="Statement"):
        audit(response, archive)
    response["trace"]["edges"] = ["R1"]
    assert audit(response, archive) == ({"B1"}, {"B1"})
