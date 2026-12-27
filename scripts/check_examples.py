"""Compare every saved prompt to live GraphRAG results through the streaming API."""

import asyncio
import json
import subprocess

from fastapi.testclient import TestClient

from atlas import server
from atlas.corpus import ROOT
from atlas.examples import build
from atlas.search import MODES


def compare(client, question, expected):
    payload = {"question": question, "modes": list(MODES)}
    response = client.post("/api/compare", json=payload)
    response.raise_for_status()
    assert response.headers["content-type"].startswith("text/event-stream")
    entries = [json.loads(line.removeprefix("data: ")) for line in response.iter_lines() if line]
    assert len(entries) == len(MODES)
    assert {row["mode"] for row in entries} == set(expected) == set(MODES)
    for row in entries:
        mode = row["mode"]
        live = row["answer"]
        saved = expected[mode]
        assert live and not live.get("example"), (question, mode)
        assert live["mode"] == saved["mode"] == mode
        assert live["question"] == saved["question"] == question
        # The complete blocks include quotations, edges and ordered citations.
        for key in ("engine", "blocks"):
            assert live[key] == saved[key], (question, mode, key)
        for key in ("scope", "speech", "topics", "path"):
            assert live["trace"][key] == saved["trace"][key], (question, mode, key)
        # DRIFT can finish different follow-ups first. Keep timing, internal
        # steps and prompt token counts out of the evidence comparison.
        for key in ("nodes", "edges", "units", "groups", "followups"):
            assert sorted(live["trace"][key]) == sorted(saved["trace"][key]), (question, mode, key)
    return sum(not row["answer"]["blocks"] for row in entries)


def main():
    if not __debug__:
        raise RuntimeError("Run without Python optimization to enable all assertions.")
    prompts = json.loads(subprocess.check_output(["node", "scripts/examples.mjs"], cwd=ROOT))
    assert prompts and len(prompts) == len(set(prompts))
    # Round-trip the build output exactly as in the private image. The API
    # runs in a separate app lifespan, with a new index and no examples.
    saved = json.loads(json.dumps(asyncio.run(build(prompts))))
    assert not server.app.state.examples
    with TestClient(server.app) as client:
        empty = sum(compare(client, q, saved[q]) for q in prompts)
    print(
        f"{len(prompts)} questions, {len(MODES)} methods, {empty} abstentions. All evidence matched."
    )


if __name__ == "__main__":
    main()
