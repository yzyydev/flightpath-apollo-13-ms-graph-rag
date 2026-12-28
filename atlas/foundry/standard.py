"""Isolated Standard GraphRAG comparison against the original Qwen3/MiniLM lab."""

from __future__ import annotations

import asyncio
import os
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory

from graphrag_llm.completion import register_completion
from graphrag_llm.config import TokenizerType
from graphrag_llm.embedding import register_embedding
from graphrag_llm.tokenizer import register_tokenizer
from graphrag_llm.tokenizer.tiktoken_tokenizer import TiktokenTokenizer

from atlas import llama, standard
from atlas.corpus import passages
from atlas.foundry.client import CHAT, DIMENSIONS, EMBED, FoundryError
from atlas.foundry.index import WORK, Encoder, digest, identity, save


def strict_schema(schema):
    """GraphRAG's report type permits extra properties by default. Foundry requires closed objects."""
    if isinstance(schema, dict):
        if schema.get("type") == "object":
            schema["additionalProperties"] = False
        for child in schema.values():
            strict_schema(child)
    elif isinstance(schema, list):
        for child in schema:
            strict_schema(child)


class Completion(standard.LocalCompletion):
    """Use the original extraction schema, native report format and prompts."""

    def __init__(self, client, tokenizer, folder, minimum):
        self.model_name = client.stats()["models"][CHAT]
        self.revision = digest([identity(client, chat=True), self.model_name, client.live])
        self.client = client
        self.folder = folder
        self.minimum = minimum
        self.calls = []
        self.errors = []
        self.server = self
        self.tokenizer = tokenizer

    def chat(self, messages, schema, max_tokens):
        if schema:
            strict_schema(schema)
        content, usage = self.client.chat(messages, schema, max_tokens=max(2048, max_tokens))
        if (
            not isinstance(usage, dict)
            or not {"prompt_tokens", "completion_tokens"} <= usage.keys()
        ):
            raise FoundryError("Missing usage in Standard GraphRAG response.")
        return content, usage


class Embeddings(standard.LocalEmbeddings):
    def __init__(self, client, tokenizer):
        self.encoder = Encoder(client)
        self.tokenizer = tokenizer

    async def embedding_async(self, *, input, **kwargs):
        await asyncio.to_thread(self.encoder.prefetch, input)
        return self.embedding(input=input, **kwargs)


def setup(client, dest, minimum):
    """Use native GraphRAG's model factory in a dedicated CLI process only."""
    # The locked LiteLLM wheel includes this tokenizer asset. Do not fetch a
    # vocabulary or send a request to another provider during the comparison.
    cache = Path(find_spec("litellm").origin).parent / "litellm_core_utils/tokenizers"
    if not (cache / "fb374d419588a4632f3f557e76b4b70aebbca790").is_file():
        raise FoundryError("Missing bundled o200k_base tokenizer.")
    os.environ["TIKTOKEN_CACHE_DIR"] = str(cache)
    tokenizer = TiktokenTokenizer(encoding_name="o200k_base")
    folder = dest / "model-calls"
    folder.mkdir(exist_ok=True)
    model = Completion(client, tokenizer, folder, minimum)
    embedding = Embeddings(client, tokenizer)
    for slot in (TokenizerType.Tiktoken, TokenizerType.LiteLLM):
        register_tokenizer(slot, lambda **kw: tokenizer)
    register_completion("flightpath-foundry-chat", lambda **kw: model)
    register_embedding("flightpath-foundry-embed", lambda **kw: embedding)
    return standard.make_config(
        dest,
        completion={"type": "flightpath-foundry-chat", "model_provider": "foundry", "model": CHAT},
        embedding={"type": "flightpath-foundry-embed", "model_provider": "foundry", "model": EMBED},
        dimensions=DIMENSIONS,
    ), model


def metrics(data, timing):
    return {
        "model": data["model"],
        **timing,
        "tokens": data["tokens"],
        "entities": len(data["nodes"]),
        "relationships": len(data["edges"]),
        "reports": len(data["reports"]),
        "proposed": sum(len(items) for items in data["proposals"].values()),
        "emptyExtractions": sum(not items for items in data["proposals"].values()),
        **{
            key: {"answer": data[key]["answer"], "sources": data[key]["sources"]}
            for key in ("query", "lookup")
        },
    }


async def audit(client=None, work=WORK, *, full=False):
    """Fresh seven-document timing by default. The opt-in full build is resumable and unreviewed."""
    work.mkdir(parents=True, exist_ok=True)
    before = client.stats() if client else {}
    if full:
        if client is None:
            raise FoundryError("Full Standard extraction requires Foundry.")
        selection = tuple(u["id"] for u in passages())
        dest = work / "standard-archive"
        dest.mkdir(exist_ok=True)
        data, timing = await standard.run(
            client, dest, standard.QUESTION, False, 0, factory=setup, selection=selection
        )
        result = {
            **metrics(data, timing),
            "passages": len(selection),
            "live": client.live,
            "usage": client.usage_since(before),
        }
        save(dest / "metrics.json", result)
        return result

    label = "foundry" if client else "qwen"
    with TemporaryDirectory(prefix=label + "-", dir=work) as folder:
        dest = Path(folder)
        if client:
            data, timing = await standard.run(
                client, dest, standard.QUESTION, False, 0, factory=setup
            )
        else:
            with llama.serve(dest / "qwen.log") as local:
                data, timing = await standard.run(local, dest, standard.QUESTION, False, 0)
    result = {
        "metrics": metrics(data, timing),
        "embedding": EMBED if client else "all-MiniLM-L6-v2",
        "tokenizer": "o200k_base" if client else "Qwen3",
        "result": data,
    }
    if client:
        result.update(live=client.live, usage=client.usage_since(before))
    save(work / f"standard-{label}.json", result)
    return result["metrics"]
