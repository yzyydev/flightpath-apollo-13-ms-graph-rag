import hashlib
import json
from collections import Counter

import numpy as np

from atlas.corpus import DATA, PUBLIC, embedding_inputs, load_reviewed_graph, passages

UNITS = passages()
GRAPH = json.loads((PUBLIC / "graph.json").read_text())


def test_complete_archive():
    assert len(UNITS) == len({row["id"] for row in UNITS}) == GRAPH["units"] == 2545
    assert Counter(row["id"][0] for row in UNITS) == {"A": 1736, "F": 389, "B": 420}
    assert [sum(len(u["rows"]) for u in UNITS if u["id"][0] == k) for k in "AF"] == [10876, 4267]
    assert UNITS[0]["rows"][0][2] == "The clock is running."
    telemetry = json.loads((PUBLIC / "telemetry.json").read_text())
    assert len(telemetry) == 247 and all(len(r) == 8 for r in telemetry)
    assert [r[0] for r in telemetry] == sorted(set(r[0] for r in telemetry))


def test_reviewed_evidence_and_native_memberships():
    nodes, edges = load_reviewed_graph(UNITS)
    assert nodes == GRAPH["nodes"] and edges == GRAPH["edges"]
    assert GRAPH["version"] == "3.3.0"
    groups = GRAPH["groups"]
    assert len(groups) == 14
    assert sorted(n for g in groups if g["level"] == 0 for n in g["nodes"]) == sorted(
        n["id"] for n in nodes
    )
    for group in groups:
        members = set(group["nodes"])
        if group["level"] > 0:
            parent = next(g for g in groups if g["id"] == group["parent"])
            assert members < set(parent["nodes"])
        links = [e for e in edges if {e["source"], e["target"]} <= members]
        assert group["edges"] == [e["id"] for e in links]
        assert set(group["highlights"]) <= set(group["edges"])
        assert set(group["refs"]) == {uid for e in links for uid in e["refs"]}


def test_vectors_match_their_inputs():
    with np.load(DATA / "vectors.npz", allow_pickle=False) as vectors:
        for key, texts in embedding_inputs(GRAPH, UNITS).items():
            assert (
                vectors[key + "_hash"].item()
                == hashlib.sha256(json.dumps(texts).encode()).hexdigest()
            )
            assert vectors[key].shape == (len(texts), 384)
            np.testing.assert_allclose(
                np.linalg.norm(vectors[key].astype(np.float32), axis=1), 1, atol=0.001
            )
