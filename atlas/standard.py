"""Run Microsoft's full standard pipeline on the seven filter rescue passages."""

from __future__ import annotations

import argparse
import asyncio
import json
from collections import Counter
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from time import perf_counter

import pandas as pd
from graphrag import api
from graphrag.config.models.graph_rag_config import GraphRagConfig
from graphrag_llm.completion import register_completion
from graphrag_llm.config import TokenizerType
from graphrag_llm.embedding import register_embedding
from graphrag_llm.tokenizer import Tokenizer, register_tokenizer
from graphrag_llm.types import LLMCompletionChunk
from graphrag_llm.utils import create_completion_response
from pydantic import BaseModel, ConfigDict, Field

from atlas import llama
from atlas.adapters import Embedder, TokenBudget
from atlas.corpus import DATA, ROOT, as_text, passages
from atlas.embeddings import Encoder

STUDY = ("A5934", "A5995", "A6017", "A7597", "B5328", "B7354", "B7367")
DEST = ROOT / "artifacts" / "standard"
PROMPTS = DATA / "prompts"
QUESTION = "How did the crew use tape and a cue card to adapt the carbon dioxide filters?"
LOOKUP = "At what hour did the crew make the modification to the filters?"


class Claim(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: str
    target: str
    description: str


class Extraction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    claims: list[Claim] = Field(max_length=3)


def clean(value: str) -> str:
    # Preserve the model's words while escaping GraphExtractor's record syntax.
    text = value.replace("##", " ").replace("<|>", " ").replace("<|COMPLETE|>", " ")
    return " ".join(text.split()).strip('"')


def records(extraction: Extraction) -> str:
    """Convert model-generated JSON triples to the 3.3 GraphExtractor wire format."""
    entities = {}
    pairs = {}
    for claim in extraction.claims:
        source = clean(claim.source).upper()
        target = clean(claim.target).upper()
        fact = clean(claim.description)
        if not source or not target or not fact or source == target:
            continue
        if (source, target) in pairs:
            continue
        for key in (source, target):
            entities.setdefault(key, []).append(fact)
        pairs[source, target] = fact
    nodes = [
        f'("entity"<|>{name}<|>CONCEPT<|>{" ".join(facts)})' for name, facts in entities.items()
    ]
    edges = [f'("relationship"<|>{a}<|>{b}<|>{text}<|>1)' for (a, b), text in pairs.items()]
    return "##".join(nodes + edges + ["<|COMPLETE|>"])


class LlamaTokenizer(Tokenizer):
    def __init__(self, server, **kwargs):
        self.server = server

    def encode(self, text):
        return self.server.request("/tokenize", {"content": text, "add_special": False})["tokens"]

    def decode(self, tokens):
        return self.server.request("/detokenize", {"tokens": tokens})["content"]


class LocalEmbeddings(Embedder):
    def __init__(self, encoder):
        super().__init__(encoder)
        self.tokenizer = TokenBudget()

    async def embedding_async(self, **params):
        return self.embedding(**params)


async def as_stream(text, model=llama.NAME):
    yield LLMCompletionChunk(
        id="local",
        model=model,
        created=0,
        object="chat.completion.chunk",
        choices=[{"index": 0, "delta": {"content": text}, "finish_reason": "stop"}],
    )


class LocalCompletion:
    """Use a constrained schema for extraction and GraphRAG's report model for summaries."""

    model_name = llama.NAME
    revision = llama.DIGEST

    def __init__(self, server, folder, minimum):
        self.minimum = minimum
        self.server = server
        self.tokenizer = LlamaTokenizer(server)
        self.calls = []
        self.folder = folder
        self.errors = []

    async def completion_async(self, *, messages, response_format=None, stream=False, **kwargs):
        try:
            return await asyncio.to_thread(self._complete, messages, response_format, stream)
        except Exception as error:
            self.errors.append(error)
            raise

    def _complete(self, messages, response_format, stream):
        schema = None
        is_text_prompt = isinstance(messages, str)
        if is_text_prompt:
            messages = [{"role": "user", "content": messages}]
        if stream:
            stage = "answer"
        elif response_format:
            stage = "report"
            schema = response_format.model_json_schema()
            schema["properties"]["findings"].update(minItems=1, maxItems=2)
        elif not is_text_prompt:
            stage = "extract"
            schema = Extraction.model_json_schema()
            if self.minimum:
                schema["properties"]["claims"]["minItems"] = self.minimum
        else:
            stage = "describe"
        args = {"model": self.revision, "messages": messages, "schema": schema, "stage": stage}
        key = sha256(json.dumps(args, sort_keys=True).encode()).hexdigest()
        # CLI rebuilds opt into the cache. Interactive questions are never
        # written to the CLI cache or to the published study.
        file = self.folder / f"{key}.json" if self.folder is not None else None
        if file is not None and file.is_file():
            cached = json.loads(file.read_text(encoding="utf-8"))
            content, usage = cached["content"], cached["usage"]
        else:
            if file is not None:
                print(f"{self.model_name} · {stage}", flush=True)
            content, usage = self.server.chat(messages, schema, 768 if schema else 300)
            if not content:
                raise ValueError(f"No text in {stage} response")
            if file is not None:
                file.write_text(
                    json.dumps(
                        {**args, "content": content, "usage": usage}, ensure_ascii=False, indent=2
                    )
                    + "\n",
                    encoding="utf-8",
                )
        self.calls.append(
            {
                "stage": stage,
                "prompt": usage["prompt_tokens"],
                "output": usage["completion_tokens"],
                "id": key,
            }
        )
        if stream:
            return as_stream(content, self.model_name)
        if stage == "extract":
            content = records(Extraction.model_validate_json(content))
        result = create_completion_response(content)
        result.model = self.model_name
        if response_format:
            result.formatted_response = response_format.model_validate_json(content)
        return result


def input_bodies(selection):
    wanted = set(selection)
    bodies = {p["id"]: as_text(p) for p in passages() if p["id"] in wanted}
    # Native GraphRAG hashes the text to identify a unit. Seven pairs of
    # report passages contain identical prose at distinct source locations.
    counts = Counter(bodies.values())
    return {
        uid: text if counts[text] == 1 else f"[Source {uid}]\n{text}"
        for uid, text in bodies.items()
    }


def prepare_inputs(dest: Path, reuse: bool, selection=STUDY):
    bodies = input_bodies(selection)
    input_dir = dest / "input"
    input_dir.mkdir(parents=True, exist_ok=True)
    expected = {input_dir / f"{uid}.txt" for uid in selection}
    if any(p not in expected or p.is_symlink() for p in input_dir.iterdir()):
        raise ValueError(f"Unexpected input documents in {input_dir}.")
    for uid in selection:
        path = input_dir / f"{uid}.txt"
        if reuse:
            if not path.is_file() or path.read_text(encoding="utf-8") != bodies[uid]:
                raise ValueError(f"Input {uid} has changed. Rebuild the Standard index.")
        else:
            path.write_text(bodies[uid], encoding="utf-8", newline="\n")


def setup(server, dest: Path, minimum: int):
    cache = dest / "model-calls"
    cache.mkdir(exist_ok=True)
    completion = LocalCompletion(server, cache, minimum)
    embedding = LocalEmbeddings(Encoder())
    # This dedicated CLI process uses llama.cpp for both chunk and query tokens.
    # GraphRAG selects one of these two factory slots before creating the model.
    for slot in (TokenizerType.Tiktoken, TokenizerType.LiteLLM):
        register_tokenizer(slot, lambda **kw: LlamaTokenizer(server))
    register_completion("flightpath-llama", lambda **kw: completion)
    register_embedding("flightpath-minilm", lambda **kw: embedding)
    config = make_config(dest)
    return config, completion


def make_config(dest, *, completion=None, embedding=None, dimensions=384):
    return GraphRagConfig(
        completion_models={
            "default_completion_model": completion
            or {
                "type": "flightpath-llama",
                "model_provider": "local",
                "model": llama.NAME,
            }
        },
        embedding_models={
            "default_embedding_model": embedding
            or {
                "type": "flightpath-minilm",
                "model_provider": "local",
                "model": "MiniLM",
            }
        },
        concurrent_requests=1,
        chunking={"size": 1024, "overlap": 0},
        input={"type": "text"},
        input_storage={"type": "file", "base_dir": str(dest / "input")},
        output_storage={"type": "file", "base_dir": str(dest / "output")},
        cache={"type": "memory"},
        reporting={"base_dir": str(dest / "logs")},
        snapshots={"raw_graph": True},
        vector_store={
            "type": "lancedb",
            "vector_size": dimensions,
            "db_uri": str(dest / "vectors"),
        },
        extract_graph={
            "prompt": str(PROMPTS / "extract.txt"),
            "max_gleanings": 0,
            "entity_types": ["concept"],
        },
        summarize_descriptions={"prompt": str(PROMPTS / "describe.txt")},
        cluster_graph={"seed": 13, "use_lcc": False, "max_cluster_size": 8},
        community_reports={"graph_prompt": str(PROMPTS / "report.txt"), "max_input_length": 4000},
        local_search={
            "prompt": str(PROMPTS / "answer.txt"),
            "max_context_tokens": 4500,
            "top_k_entities": 5,
            "top_k_relationships": 4,
            "text_unit_prop": 0.55,
            "community_prop": 0.20,
        },
    )


def context_ids(context):
    return {
        kind: list(map(str, data["id"]))
        for kind, data in context.items()
        if not data.empty and "id" in data
    }


def snapshot(
    tables, calls, workflows, responses, *, selection=STUDY, model=llama.NAME, weights=llama.DIGEST
):
    documents = {r.id: Path(r.title).stem for r in tables["documents"].itertuples()}
    if set(documents.values()) != set(selection):
        raise ValueError(f"Incorrect study documents {list(documents.values())}.")
    units = {r.id: documents[r.document_id] for r in tables["text_units"].itertuples()}
    if len(units) != len(selection) or set(units.values()) != set(selection):
        raise ValueError("Expected one text unit per passage.")

    def origins(row):
        return sorted({units[k] for k in row.text_unit_ids})

    source_numbers = {
        str(r.human_readable_id): units[r.id] for r in tables["text_units"].itertuples()
    }
    communities = {int(r.community): r for r in tables["communities"].itertuples()}
    entity_numbers = {r.id: int(r.human_readable_id) for r in tables["entities"].itertuples()}
    relationships = [
        {
            "id": int(r.human_readable_id),
            "source": r.source,
            "target": r.target,
            "description": r.description,
            "refs": origins(r),
        }
        for r in tables["relationships"].itertuples()
    ]
    reports = [
        {
            "community": int(r.community),
            "title": r.title,
            "summary": r.summary,
            "level": int(r.level),
            "members": sorted(entity_numbers[i] for i in communities[int(r.community)].entity_ids),
            "refs": origins(communities[int(r.community)]),
        }
        for r in tables["community_reports"].itertuples()
    ]
    nodes = [
        {
            "id": entity_numbers[r.id],
            "name": r.title,
            "refs": origins(r),
            "description": r.description,
        }
        for r in tables["entities"].itertuples()
    ]
    if not reports or not relationships or not nodes:
        raise ValueError("Incomplete native indexing or query output")

    queries = {}
    for label, (question, answer, context) in responses.items():
        records = context_ids(context)
        sources = [source_numbers[k] for k in records.get("sources", [])]
        if not sources or not answer.strip():
            raise ValueError(f"No answer or source in local query. Check records {records}.")
        queries[label] = {
            "question": question,
            "answer": answer,
            "sources": sources,
            "records": records,
        }
    return {
        "version": version("graphrag"),
        "model": model,
        **({"sha256": weights} if weights else {}),
        "passages": list(selection),
        "unit_ids": source_numbers,
        "workflows": workflows,
        "prompts": {
            p.stem: sha256(p.read_bytes()).hexdigest() for p in sorted(PROMPTS.glob("*.txt"))
        },
        "calls": dict(Counter(entry["stage"] for entry in calls)),
        "tokens": {kind: sum(entry[kind] for entry in calls) for kind in ("prompt", "output")},
        "nodes": nodes,
        "edges": relationships,
        "reports": reports,
        **queries,
    }


def proposals(model, selection=STUDY):
    """Match each call to the actual input text before duplicate/self-link filtering."""
    prompt = (PROMPTS / "extract.txt").read_text(encoding="utf-8")
    index = {
        prompt.format(input_text=text.strip(), entity_types="concept"): uid
        for uid, text in input_bodies(selection).items()
    }
    items = {}
    for call in model.calls:
        if call["stage"] != "extract":
            continue
        file = model.folder / (call["id"] + ".json")
        payload = json.loads(file.read_text(encoding="utf-8"))
        uid = index[payload["messages"][0]["content"]]
        items[uid] = Extraction.model_validate_json(payload["content"]).model_dump()["claims"]
    if set(items) != set(selection):
        raise ValueError(f"Missing extraction calls: {set(selection) - set(items)}")
    return {uid: items[uid] for uid in selection}


async def run(server, dest, question, reuse, minimum, *, factory=setup, selection=STUDY):
    prepare_inputs(dest, reuse, selection)
    config, model = factory(server, dest, minimum)
    started = perf_counter()
    if reuse:
        summary = json.loads((dest / "result.json").read_text(encoding="utf-8"))
        workflows = summary["workflows"]
    else:
        results = await api.build_index(config)
        if model.errors:
            raise RuntimeError("One or more model calls failed") from model.errors[0]
        for result in results:
            if result.error:
                raise RuntimeError(f"GraphRAG failed at {result.workflow}") from result.error
        workflows = [r.workflow for r in results]
    timings = {"indexMs": round((perf_counter() - started) * 1000)} if not reuse else {}
    tables = {
        k: pd.read_parquet(dest / "output" / (k + ".parquet"))
        for k in [
            "documents",
            "entities",
            "relationships",
            "text_units",
            "communities",
            "community_reports",
        ]
    }
    print(", ".join(f"{len(t)} {name}" for name, t in tables.items()), flush=True)
    questions = {"query": question}
    if not reuse and question == QUESTION:
        questions["lookup"] = LOOKUP
    responses = {}
    for label, prompt in questions.items():
        started = perf_counter()
        answer, context = await api.local_search(
            config=config,
            community_level=0,
            query=prompt,
            covariates=None,
            response_type="two short sentences",
            **{k: v for k, v in tables.items() if k != "documents"},
        )
        timings[label + "Ms"] = round((perf_counter() - started) * 1000)
        print(f"Local search: {prompt}\n{answer}", flush=True)
        responses[label] = (prompt, answer, context)
    data = snapshot(
        tables,
        model.calls,
        workflows,
        responses,
        selection=selection,
        model=model.model_name,
        weights=llama.DIGEST if model.model_name == llama.NAME else None,
    )
    data["minimum"] = minimum
    data["proposals"] = summary["proposals"] if reuse else proposals(model, selection)
    out = dest / ("query.json" if reuse else "result.json")
    out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {out}")
    return data, timings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--question", default=QUESTION)
    parser.add_argument("--query-only", action="store_true", help="Reuse the last generated index")
    parser.add_argument(
        "--require-pairs",
        action="store_true",
        help="Require at least two proposed relationships per passage",
    )
    args = parser.parse_args()
    minimum = 2 if args.require_pairs else 0
    dest = DEST.with_name("standard-required") if minimum else DEST
    if args.query_only and not (dest / "result.json").exists():
        parser.error("Build the standard index first.")
    if not args.question.strip() or len(args.question) > 400:
        parser.error("A question must have 1–400 characters.")
    dest.mkdir(parents=True, exist_ok=True)
    with llama.serve(dest / "llama.log") as server:
        asyncio.run(run(server, dest, args.question, args.query_only, minimum))


if __name__ == "__main__":
    main()
