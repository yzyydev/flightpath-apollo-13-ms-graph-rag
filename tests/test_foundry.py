"""Offline Foundry contract tests. All transport responses here are synthetic."""

import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from types import SimpleNamespace

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from atlas import server
from atlas.corpus import DATA, PUBLIC, embedding_inputs, passages
from atlas.embeddings import Encoder as MiniLM
from atlas.foundry import answers, index
from atlas.foundry.__main__ import probe
from atlas.foundry.answers import Summaries, Summary, preview, validate
from atlas.foundry.benchmark import (
    aggregate,
    facts,
    paired_results,
    panel,
    percentiles,
    quality,
    trial,
)
from atlas.foundry.client import (
    CHAT,
    DIMENSIONS,
    EMBED,
    Client,
    FoundryError,
    Settings,
    check_model,
)
from atlas.foundry.index import TOUR, Encoder, build_index, load_archive
from atlas.foundry.release import check_run, package
from atlas.search import MODES, Search

ENDPOINT = "https://fixture.services.ai.azure.com"
KEY = "offline-transport-fixture"
SETTINGS = Settings(ENDPOINT, "luna-deployment", "vector-deployment", KEY)
SAMPLE = {
    "question": "What was the intended landing site?",
    "blocks": [
        {"text": "The intended landing site was the Fra Mauro highlands.", "refs": ["B4465"]}
    ],
}
CLAIM = {
    "text": "The crew planned to land at Fra Mauro.",
    "supports": [{"item": 1, "fragment": "Fra Mauro"}],
}


def client(handler, **kw):
    return Client(SETTINGS, transport=httpx.MockTransport(handler), **kw)


def chat_response(claims=None, *, model=CHAT, finish="stop"):
    return httpx.Response(
        200,
        json={
            "model": model,
            "choices": [
                {
                    "finish_reason": finish,
                    "message": {
                        "content": json.dumps({"claims": claims if claims is not None else [CLAIM]})
                    },
                }
            ],
            "usage": {"prompt_tokens": 8, "completion_tokens": 19},
        },
    )


def vector(i):
    row = [0] * DIMENSIONS
    row[i] = 3
    return row


def vectors(payload, model=EMBED):
    return httpx.Response(200, json={"data": payload, "model": model})


@pytest.mark.parametrize("suffix", ["", "/", "/openai/v1", "/models/", "/api/projects/moon-demo_2"])
def test_accept_only_foundry_resources(suffix):
    settings = Settings(ENDPOINT + suffix, "chat", "embedding", KEY)
    assert settings.base_url == ENDPOINT + "/openai/v1/"
    assert KEY not in str(settings) and KEY not in repr(settings)


@pytest.mark.parametrize(
    "bad",
    [
        "https://fixture.openai.azure.com",
        "https://api.openai.com/v1",
        "https://fixture.services.ai.azure.com.example.org",
        "https://fixture.services.ai.azure.com@somewhere.invalid",
        "http://fixture.services.ai.azure.com",
        "http://127.0.0.1:8080",
        ENDPOINT + "/models?key=oops",
        ENDPOINT + "/api/projects/../../admin",
        ENDPOINT + "/openai/deployments",
        ENDPOINT + "#private",
    ],
)
def test_bad_endpoint_fails_before_network(bad):
    with pytest.raises(FoundryError, match="Microsoft Foundry"):
        Settings(bad, "chat", "embed", KEY)


def configure(monkeypatch, tmp_path):
    path = tmp_path / "key"
    path.write_text(KEY + "\n", encoding="utf-8")
    monkeypatch.setenv("FOUNDRY_ENDPOINT", ENDPOINT)
    monkeypatch.setenv("FOUNDRY_CHAT_DEPLOYMENT", SETTINGS.chat)
    monkeypatch.setenv("FOUNDRY_EMBEDDING_DEPLOYMENT", SETTINGS.embedding)
    monkeypatch.setenv("FOUNDRY_API_KEY_FILE", str(path))
    monkeypatch.delenv("FOUNDRY_API_KEY", raising=False)


def test_settings_secret_file_and_no_implicit_provider(monkeypatch, tmp_path):
    configure(monkeypatch, tmp_path)
    assert Settings.from_env() == SETTINGS
    monkeypatch.setenv("FOUNDRY_API_KEY", KEY)
    with pytest.raises(FoundryError, match="one source"):
        Settings.from_env()
    monkeypatch.delenv("FOUNDRY_API_KEY_FILE")
    assert Settings.from_env() == SETTINGS
    monkeypatch.delenv("FOUNDRY_API_KEY")
    monkeypatch.setenv("AZURE_OPENAI_API_KEY", KEY)
    monkeypatch.setenv("OPENAI_API_KEY", KEY)
    with pytest.raises(FoundryError, match="Foundry key"):
        Settings.from_env()


@pytest.mark.parametrize(
    "bad", ["gpt-6-luna", "gpt-6.1-sol", "luna-deployment", "gpt-6.1-luna-x", None]
)
def test_require_actual_model(bad):
    assert check_model(CHAT + "-2026-11-04", CHAT).startswith(CHAT)
    with pytest.raises(FoundryError, match="confirm"):
        check_model(bad, CHAT)


def test_foundry_roundtrip_and_pinning():
    seen = []

    def handler(request):
        assert request.headers["authorization"] == "Bearer " + KEY
        assert request.url.host == "fixture.services.ai.azure.com"
        assert not request.url.query
        assert KEY not in request.content.decode()
        body = json.loads(request.content)
        seen.append(request.url.path)
        if request.url.path.endswith("embeddings"):
            assert body["model"] == SETTINGS.embedding and body["dimensions"] == DIMENSIONS
            return vectors([{"index": i, "embedding": vector(i)} for i in [1, 0]])
        assert body["model"] == SETTINGS.chat
        assert body["store"] is False
        assert body["response_format"]["json_schema"]["strict"]
        assert [m["role"] for m in body["messages"]] == ["system", "user"]
        return chat_response(
            [
                {
                    "text": "USS Iwo Jima was the recovery ship.",
                    "supports": [{"item": 1, "fragment": "USS Iwo Jima"}],
                }
            ]
        )

    with client(handler) as c:
        assert probe(c)["models"] == {CHAT: CHAT, EMBED: EMBED}
        start = c.stats()
        assert seen == ["/openai/v1/chat/completions", "/openai/v1/embeddings"]
        rows = c.embed(["a", "b"])
        assert c.usage_since(start) == {"embeddings": 1}
        assert rows.shape == (2, DIMENSIONS)
        assert rows[0, 0] == 1 and rows[1, 1] == 1
        assert KEY not in json.dumps(c.stats())
        with pytest.raises(FoundryError, match="revision"):
            c.pin(CHAT, CHAT + "-2026-12-01")


@pytest.mark.parametrize("code", [301, 302, 307, 400, 401, 403, 429, 503])
def test_no_live_retries_or_redirects_and_no_provider_body(code):
    calls = []

    def handler(req):
        calls.append(req.url)
        return httpx.Response(code, headers={"Location": "https://example.org"}, text=KEY)

    with client(handler) as c, pytest.raises(FoundryError, match=f"HTTP {code}") as exc:
        c.embed(["Apollo"])
    assert KEY not in str(exc.value)
    assert len(calls) == 1


def test_offline_retry_and_worker_budget():
    replies = iter(
        [
            httpx.Response(429, headers={"retry-after": "0"}),
            vectors([{"index": 0, "embedding": vector(0)}]),
        ]
    )
    with client(lambda _: next(replies), offline_job=True, per_minute=2) as c:
        assert c.embed(["a"])[0, 0] == 1.0
        with pytest.raises(FoundryError, match="limit"):
            c.embed(["b"])


@pytest.mark.parametrize(
    "bad",
    [
        [],
        [{"index": 0, "embedding": [0] * DIMENSIONS}],
        [{"index": False, "embedding": vector(0)}],
        [{"index": 0, "embedding": vector(0)[:-1]}],
        [{"index": 0, "embedding": ["1"] * DIMENSIONS}],
        [{"index": 1, "embedding": vector(0)}],
    ],
)
def test_bad_vector_is_never_indexed(bad):
    with client(lambda req: vectors(bad)) as c, pytest.raises(FoundryError):
        c.embed(["a"])


def test_repeated_vector_index_and_nonfinite_response():
    row = {"index": 0, "embedding": vector(0)}
    with client(lambda req: vectors([row, row])) as c, pytest.raises(FoundryError):
        c.embed(["a", "b"])
    body = json.dumps(
        {"model": EMBED, "data": [{"index": 0, "embedding": [float("nan")] * DIMENSIONS}]}
    )
    with client(lambda req: httpx.Response(200, content=body)) as c, pytest.raises(FoundryError):
        c.embed(["a"])


def test_share_query_and_retry_failed_call():
    ready, release = Event(), Event()
    calls = []

    def handler(req):
        words = json.loads(req.content)["input"]
        calls.append(words)
        if len(calls) == 1:
            raise httpx.ReadTimeout(KEY)
        if "slow" in words:
            ready.set()
            assert release.wait(5)
        return vectors([{"index": i, "embedding": vector(i)} for i in range(len(words))])

    with client(handler) as c, ThreadPoolExecutor(max_workers=5) as pool:
        encoder = Encoder(c)
        with pytest.raises(FoundryError) as exc:
            encoder.vector("slow")
        assert KEY not in str(exc.value)
        jobs = [pool.submit(encoder.vector, "slow") for _ in range(4)]
        assert ready.wait(2)
        try:
            assert len(encoder.prefetch(["other", "third", "third"])) == 3
        finally:
            release.set()
        assert all(j.result()[0] == 1 for j in jobs)
        assert calls == [["slow"], ["slow"], ["other", "third"]]
        assert "slow" not in encoder._cache


@pytest.mark.parametrize(
    "change",
    [
        {"text": "They landed on the Moon in 1986."},
        {"text": 'Read "Fra Mauro".'},
        {"text": "<script>fake</script>"},
        {"text": "https://example.com"},
        {"supports": []},
        {"supports": [{"item": 0, "fragment": "Fra Mauro"}]},
        {"supports": [{"item": 1, "fragment": "Not in this source"}]},
        {"supports": [{"item": 1, "fragment": "Fra Mauro"}] * 2},
    ],
)
def test_bad_claim_cannot_be_cited(change):
    with pytest.raises(FoundryError):
        validate(Summary(claims=[{**CLAIM, **change}]), SAMPLE)


def test_summary_failure_and_abstention_are_distinct():
    async def exercise(c):
        return await Summaries(c).finish(preview(SAMPLE))

    for reply, status in (
        (chat_response(), "ready"),
        (chat_response([]), "abstained"),
        (chat_response(finish="length"), "unavailable"),
        (chat_response([{"text": KEY}]), "unavailable"),
        (httpx.Response(401, text=KEY), "unavailable"),
    ):
        with client(lambda req, response=reply: response) as c:
            result = asyncio.run(exercise(c))
            assert result["synthesis"]["status"] == status
            assert result["blocks"] == SAMPLE["blocks"]
            assert KEY not in json.dumps(result)
            if status == "ready":
                assert result["synthesis"]["claims"][0]["refs"] == ["B4465"]


def test_no_chat_for_abstentions_and_shared_work(monkeypatch):
    async def exercise(c):
        pool = Summaries(c)
        skip = await pool.finish(preview({**SAMPLE, "blocks": []}))
        assert skip["synthesis"]["status"] == "no-evidence"
        return await asyncio.gather(*(pool.finish(preview(SAMPLE)) for _ in range(3)))

    with client(lambda req: chat_response()) as c:
        results = asyncio.run(exercise(c))
        assert all(r["synthesis"]["status"] == "ready" for r in results)
        assert c.stats()["chat/completions"] == 1
    monkeypatch.setattr(answers, "ANSWER_SECONDS", 0)
    with client(lambda req: chat_response()) as c:
        assert asyncio.run(exercise(c))[0]["synthesis"]["status"] == "unavailable"


@pytest.fixture(scope="module")
def fixture_index(tmp_path_factory):
    """Use padded local vectors to test wiring only. Never publish these as Foundry results."""
    directory = tmp_path_factory.mktemp("synthetic-vectors")
    graph = json.loads((PUBLIC / "graph.json").read_text())
    inputs = embedding_inputs(graph, passages())
    encoder = MiniLM(threads=1)
    with np.load(DATA / "vectors.npz", allow_pickle=False) as arrays:
        lookup = {
            text: row.astype(np.float32)
            for name, texts in inputs.items()
            for text, row in zip(texts, arrays[name], strict=True)
        }

    def offline_embed(texts):
        rows = np.stack(
            [lookup[text] if text in lookup else encoder.vector(text) for text in texts]
        )
        return np.pad(rows, ((0, 0), (0, DIMENSIONS - 384)))

    def respond(request):
        body = json.loads(request.content)
        if request.url.path.endswith("embeddings"):
            rows = offline_embed(body["input"])
            return vectors([{"index": i, "embedding": row.tolist()} for i, row in enumerate(rows)])
        inputs = json.loads(body["messages"][1]["content"])
        block = inputs["evidence"][0]["text"]
        return chat_response(
            [
                {
                    "text": "The evidence describes the crew’s work.",
                    "supports": [{"item": 1, "fragment": block[:44]}],
                }
            ]
        )

    with client(respond) as c:
        c.pin(EMBED, EMBED)
        # Keep the 8.5 million test floats out of JSON. Runtime queries below
        # exercise the wire adapter with the real dimensionality.
        c.embed = offline_embed
        out = build_index(c, directory)
        assert out["records"] == {"units": 2545, "nodes": 65, "edges": 144, "groups": 14}
        c.embed = lambda texts: (
            offline_embed(texts) if texts == ["Apollo 13"] else pytest.fail("cache miss")
        )
        assert build_index(c, directory)["sha256"] == out["sha256"]
    return directory, respond


def test_reject_stale_deployment_wrong_dimensions_and_mock(fixture_index, tmp_path):
    directory, handler = fixture_index
    with Client(SETTINGS) as real, pytest.raises(FoundryError, match="deployment"):
        load_archive(real, directory)
    changed = Settings(ENDPOINT, SETTINGS.chat, "another-alias", KEY)
    with (
        Client(changed, transport=httpx.MockTransport(handler)) as c,
        pytest.raises(FoundryError, match="deployment"),
    ):
        load_archive(c, directory)
    with client(handler) as c:
        with np.load(directory / "vectors.npz", allow_pickle=False) as arrays:
            rows = dict(arrays)
        rows["units"] = rows["units"][:, :384]
        np.savez(tmp_path / "vectors.npz", **rows)
        with pytest.raises(RuntimeError, match="Invalid units"):
            load_archive(c, tmp_path)
        with pytest.raises(FoundryError, match="live"):
            check_run({"foundry": {"live": False}}, SimpleNamespace(foundry=c), directory)
        with pytest.raises(FoundryError, match="paired benchmark"):
            asyncio.run(package(c, "", directory, tmp_path))
        with pytest.raises(FoundryError, match="benchmarked"):
            index.open_bundle(c, tmp_path)


def test_native_foundry_compare_call_counts_and_metrics(fixture_index):
    directory, handler = fixture_index
    with client(handler) as c:
        a = load_archive(c, directory)
        rows = panel(a.units)
        assert len(rows) == 40
        row = next(r for r in rows if r["question"] == TOUR)
        state = SimpleNamespace(foundry=c, search=Search(a), limit=asyncio.Semaphore(3))
        scores = asyncio.run(trial(state, row, MODES))
        assert [s["mode"] for s in scores] == list(MODES)
        assert all(s["status"] == "ready" for s in scores)
        assert all(0 < s["evidenceMs"] <= s["finalMs"] for s in scores)
        assert scores[0]["covered"] == [True, True]
        assert scores[0]["answerCovered"] == [True, False]
        assert c.stats()["embeddings"] == 3
        assert c.stats()["chat/completions"] == 2
        assert aggregate(scores)["errors"] == 0
        assert percentiles([1, 2, 100]) == {"n": 3, "p50": 2, "p95": 100}
        assert quality(row, None, a, True)["status"] == "error"
        with pytest.raises(ValueError, match="saved answer"):
            quality(row, {**scores[0]["answer"], "example": True}, a, True)


def test_missing_or_unreviewed_bundle_refuses_private_startup(fixture_index, tmp_path):
    directory, handler = fixture_index
    with client(handler) as c:
        index.save(tmp_path / "benchmark.json", {"foundry": {"live": False}})
        with pytest.raises(FoundryError, match="digest"):
            asyncio.run(package(c, "0" * 64, tmp_path, directory))
        assert not (directory / "manifest.json").exists()
        index.save(tmp_path / "manifest.json", {"format": index.FORMAT, "reviewed": True})
        index.save(tmp_path / "examples.json", {})
        with pytest.raises(FoundryError, match="match this server"):
            index.open_bundle(c, tmp_path, questions=[TOUR])


def test_private_preflight_does_not_eagerly_import_graphrag():
    import subprocess
    import sys

    check = """
import sys
from pathlib import Path
from atlas.server import app
from atlas.foundry.index import open_bundle, FoundryError
try:
    open_bundle(None, Path('/nonexistent/flightpath'))
except FoundryError:
    pass
assert 'atlas.search' not in sys.modules and 'graphrag' not in sys.modules
"""
    subprocess.run([sys.executable, "-c", check], cwd=index.ROOT, check=True)


def test_distinct_source_ids_in_full_graph_keep_the_seven_original_inputs():
    from atlas.corpus import as_text
    from atlas.standard import STUDY, input_bodies

    raw = {p["id"]: as_text(p) for p in passages()}
    bodies = input_bodies(raw)
    assert len(set(bodies.values())) == len(raw) == 2545
    assert all(text.removeprefix(f"[Source {uid}]\n") == raw[uid] for uid, text in bodies.items())
    assert input_bodies(STUDY) == {uid: raw[uid] for uid in STUDY}


def test_supplemental_measurement_targets_require_passages_with_the_actual_numbers():
    from atlas.corpus import as_text

    units = {unit["id"]: unit for unit in passages()}
    for row in panel(units):
        if row["suite"] == "supplemental" and row["kind"] == "lookup":
            (alternatives,) = row["anchors"]
            for uid in alternatives:
                assert all(facts(as_text(units[uid]), row["facts"])), uid
    assert facts("14:17:23 7.55 0.11 1,000", "17 7.5 0.1 1,000/1000") == [False, False, False, True]


def test_paired_summary_keeps_gains_losses_and_failures_separate():
    current = {
        "question": "Test",
        "mode": "local",
        "suite": "published",
        "kind": "linked",
        "status": "extractive",
        "evidenceMs": 100,
        "finalMs": 100,
        "answerCovered": [True, False],
    }
    original = [{**current, "repeat": i + 1} for i in range(5)]
    original[1]["kind"] = "missing"
    other = [{**a, "status": "ready", "evidenceMs": 70, "finalMs": 400} for a in original]
    other[0]["answerCovered"] = [False, False]
    other[1]["status"] = "abstained"
    other[2]["status"] = "unavailable"
    other[3]["status"] = "error"
    result = paired_results({"rows": original}, {"rows": other})["local"]
    assert result["pairs"] == 5 and result["failedPairs"] == 2
    assert result["higherScore"] == result["lowerScore"] == result["sameScore"] == 1
    assert result["pairedEvidenceDeltaMs"]["p50"] == -30 and result["fasterEvidence"] == 3
    assert result["pairedFinalDeltaMs"]["p50"] == 300 and result["fasterFinal"] == 0
    with pytest.raises(FoundryError, match="order"):
        paired_results({"rows": original}, {"rows": other[::-1]})


def test_cli_redacts_failed_preflight(monkeypatch, tmp_path, capsys):
    import sys

    from atlas.foundry import __main__ as cli

    configure(monkeypatch, tmp_path)
    monkeypatch.setattr(sys, "argv", ["atlas.foundry", "probe"])
    monkeypatch.setattr(
        cli, "Client", lambda *a, **k: client(lambda _: httpx.Response(403, text=KEY))
    )
    with pytest.raises(SystemExit) as exc:
        cli.main()
    assert exc.value.code == 1
    captured = capsys.readouterr()
    assert "HTTP 403" in captured.err
    assert all(
        item not in captured.err + captured.out
        for item in (KEY, ENDPOINT, SETTINGS.chat, SETTINGS.embedding)
    )


def test_server_foundry_mode_and_isolation(fixture_index, monkeypatch, tmp_path):
    directory, handler = fixture_index
    configure(monkeypatch, tmp_path)
    # State forwards attributes to a mapping. Patch the complete state so
    # closing a candidate cannot leak its encoder or mutate the local service.
    state = State(
        {
            "foundry_dir": directory,
            "use_model": False,
            "examples": {TOUR: {"local": {"example": True}}},
        }
    )
    monkeypatch.setattr(server.app, "state", state)
    c = client(handler)
    monkeypatch.setattr("atlas.foundry.client.Client", lambda *args, **kwargs: c)
    with TestClient(server.app, base_url="http://127.0.0.1:3000") as web:
        health = web.get("/api/health").json()
        assert health["completion"] == CHAT and health["embedding"] == EMBED
        assert not health["languageModel"] and not health["savedQuestions"]
        if (index.ROOT / "dist" / "index.html").exists():
            assert web.get("/graph.json").headers["x-flightpath-search"] == "foundry"
        question = {"question": TOUR}
        for path, data in [
            ("/api/ask", question),
            ("/api/compare", {**question, "modes": list(MODES)}),
        ]:
            for headers in [
                {"Host": "outside.invalid"},
                {"Origin": "https://outside.invalid"},
                {"Sec-Fetch-Site": "cross-site"},
            ]:
                assert web.post(path, json=data, headers=headers).status_code == 403
        assert web.post("/api/ask", json={"question": ""}).status_code == 422
        assert web.post("/api/ask", json={"question": TOUR, "model": CHAT}).status_code == 422
        assert c.stats() == {"models": {EMBED: EMBED}}
        assert web.post("/api/study", json={**question, "run": 1}).json()["tokenizer"] == "MiniLM"
        assert web.post("/api/radio", json={**question, "until": 3600}).status_code == 200
        assert c.stats() == {"models": {EMBED: EMBED}}
        stream = {"accept": "text/event-stream"}
        response = web.post("/api/ask", json=question, headers=stream)
        assert "content-encoding" not in response.headers
        assert KEY not in response.text and ENDPOINT not in response.text
        events = [json.loads(line[5:]) for line in response.iter_lines() if line]
        assert [e["answer"]["synthesis"]["status"] for e in events] == ["pending", "ready"]
        assert events[0]["answer"]["blocks"] == events[1]["answer"]["blocks"]
        assert web.post("/api/ask", json=question).json()["synthesis"]["status"] == "ready"
        payload = {**question, "modes": list(MODES)}
        group = web.post("/api/compare", json=payload, headers=stream)
        records = [json.loads(line[5:]) for line in group.iter_lines() if line]
        assert all(
            [e["answer"]["synthesis"]["status"] for e in records if e["mode"] == m]
            == ["pending", "ready"]
            for m in MODES
        )
        assert (
            len([line for line in web.post("/api/compare", json=payload).iter_lines() if line]) == 4
        )
        c.generate = lambda *a, **k: (_ for _ in ()).throw(FoundryError(KEY))
        failed = web.post("/api/ask", json=question)
        assert failed.json()["synthesis"]["status"] == "unavailable"
        assert failed.json()["blocks"] and KEY not in failed.text
        c.embed = lambda *a: (_ for _ in ()).throw(FoundryError(KEY))
        missing = web.post("/api/ask", json={"question": "A new question"})
        assert missing.status_code == 503 and KEY not in missing.text
    assert server.app.state.foundry is None


def test_full_standard_graph_workflow_uses_both_foundry_deployments(tmp_path, monkeypatch):
    from graphrag_llm.completion.completion_factory import completion_factory
    from graphrag_llm.embedding.embedding_factory import embedding_factory
    from graphrag_llm.tokenizer.tokenizer_factory import tokenizer_factory

    from atlas.foundry.standard import audit
    from atlas.standard import STUDY

    # The CLI owns its own process. Restore upstream's global factories after
    # running the CLI code in this test process.
    for factory in (completion_factory, embedding_factory, tokenizer_factory):
        monkeypatch.setattr(factory, "_service_initializers", factory._service_initializers.copy())
    monkeypatch.setenv("TIKTOKEN_CACHE_DIR", str(tmp_path))

    with client(standard_fixture) as c:
        c.pin(CHAT, CHAT)
        summary = asyncio.run(audit(c, tmp_path))
        data = json.loads((tmp_path / "standard-foundry.json").read_text())
        assert not data["live"] and data["embedding"] == EMBED
        assert data["result"]["passages"] == list(STUDY)
        assert data["result"]["calls"]["extract"] == len(STUDY)
        assert summary["model"] == CHAT and summary["reports"] >= 1
        assert summary["query"]["sources"] and summary["lookup"]["sources"]
        assert c.stats()["embeddings"] >= 3
        assert not any(
            token in json.dumps(data)
            for token in (KEY, ENDPOINT, SETTINGS.chat, SETTINGS.embedding)
        )


def standard_fixture(request):
    body = json.loads(request.content)
    if request.url.path.endswith("embeddings"):
        assert body["model"] == SETTINGS.embedding
        return vectors([{"index": i, "embedding": vector(i)} for i in range(len(body["input"]))])
    assert body["model"] == SETTINGS.chat
    spec = body.get("response_format", {}).get("json_schema")
    content = "The crew used tape to attach the filter."
    if spec:
        assert spec["schema"]["additionalProperties"] is False
        if spec["name"] == "Extraction":
            content = json.dumps(
                {"claims": [{"source": "tape", "target": "filter", "description": content}]}
            )
        else:
            assert spec["name"] == "CommunityReportResponse"
            content = json.dumps(
                {
                    "title": "Filter assembly",
                    "summary": "An emergency adaptation.",
                    "findings": [{"summary": "Tape", "explanation": "The crew used tape."}],
                    "rating": 7.0,
                    "rating_explanation": "The filter was needed.",
                }
            )
    return httpx.Response(
        200,
        json={
            "model": CHAT,
            "choices": [{"finish_reason": "stop", "message": {"content": content}}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 9},
        },
    )
