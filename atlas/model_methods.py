"""Audit model calls made by four Microsoft query engines on one Standard index."""

from __future__ import annotations

import argparse
import asyncio
import json
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from graphrag.config.models.drift_search_config import DRIFTSearchConfig
from graphrag.query.indexer_adapters import (
    read_indexer_communities,
    read_indexer_report_embeddings,
    read_indexer_reports,
)
from graphrag.query.structured_search.basic_search.basic_context import BasicSearchContext
from graphrag.query.structured_search.basic_search.search import BasicSearch
from graphrag.query.structured_search.drift_search.drift_context import DRIFTSearchContextBuilder
from graphrag.query.structured_search.drift_search.primer import PrimerResponse
from graphrag.query.structured_search.drift_search.search import DRIFTSearch
from graphrag.query.structured_search.global_search.community_context import GlobalCommunityContext
from graphrag.query.structured_search.global_search.search import GlobalSearch
from graphrag_llm.utils import create_completion_response
from pydantic import BaseModel, ConfigDict, Field

from atlas import llama
from atlas.adapters import BasicCompletion
from atlas.bundle import BUNDLE
from atlas.corpus import ROOT
from atlas.embeddings import Encoder
from atlas.standard import QUESTION, LlamaTokenizer, as_stream, context_ids
from atlas.study import StudyIndex

METHODS = ("basic", "local", "global", "drift")
LENGTH = "two short sentences"
MAP = """Read the Apollo 13 reports below. Return points from these reports that
address the user's question. For each point, write one short description and a
score from 0 to 100 for relevance. Give score 0 if the evidence is missing.
Use only these reports and do not invent facts.

{context_data}"""
REDUCE = """Answer the Apollo 13 question in {response_type}. Use only these
ranked findings. If details are missing, say so. Do not invent details.

{report_data}"""
FOLLOW = """Answer the follow-up question using the Apollo 13 records below.
Write a short response. Score how well it answers the main question from 0 to
100. Suggest one further question. Prefer original Sources to summaries. If
the information is missing say so. Never invent details.

Main question
{global_query}

{context_data}"""
FINAL = """Answer the user's Apollo 13 question in {response_type}. Use only
these intermediate answers. If information is missing or contradictory, say so.
Never invent details.

{context_data}"""


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid")
    description: str
    score: int = Field(ge=0, le=100)


class Points(BaseModel):
    model_config = ConfigDict(extra="forbid")
    points: list[Point] = Field(min_length=1, max_length=3)


class FollowUp(BaseModel):
    model_config = ConfigDict(extra="forbid")
    response: str
    score: int = Field(ge=0, le=100)
    follow_up_queries: list[str] = Field(min_length=1, max_length=1)


def protocol(method, messages, response_format, json_object):
    """Distinguish GraphRAG's completion protocols without parsing the question."""
    if method in {"basic", "local"}:
        return "answer", None
    if method == "global":
        return ("map", Points) if json_object else ("reduce", None)
    if response_format is PrimerResponse:
        return "primer", PrimerResponse
    if isinstance(messages, str):
        return "expand", None
    return ("follow", FollowUp) if json_object else ("reduce", None)


def schema_for(model):
    if model is None:
        return None
    schema = model.model_json_schema()
    if model is PrimerResponse:
        # The native primer requests at least five follow-up suggestions. Bound
        # its output to five before DRIFT selects three local searches.
        schema["properties"]["follow_up_queries"].update(minItems=5, maxItems=5)
        schema["properties"]["score"].update(minimum=0, maximum=100)
    return schema


class TraceCompletion:
    """Record actual messages and replies. The llama.cpp slot handles one call at a time."""

    def __init__(self, server, method):
        self.server = server
        self.method = method
        self.tokenizer = LlamaTokenizer(server)
        self.calls = []
        self.errors = []
        self.slot = asyncio.Lock()

    async def completion_async(
        self,
        *,
        messages,
        response_format=None,
        response_format_json_object=False,
        stream=False,
        **kwargs,
    ):
        stage, model = protocol(self.method, messages, response_format, response_format_json_object)
        if isinstance(messages, str):
            messages = [{"role": "user", "content": messages}]
        schema = schema_for(model)
        try:
            async with self.slot:
                reply, tokens = await asyncio.to_thread(
                    self.server.chat, messages, schema, 1280 if stage == "primer" else 640
                )
                if not reply:
                    raise RuntimeError(f"No response during {self.method} {stage}.")
                parsed = model.model_validate_json(reply) if model else None
                self.calls.append(
                    {
                        "stage": stage,
                        "messages": messages,
                        "reply": reply,
                        "prompt": tokens["prompt_tokens"],
                        "output": tokens["completion_tokens"],
                    }
                )
        except Exception as error:
            self.errors.append(error)
            raise
        if stream:
            return as_stream(reply)
        result = create_completion_response(reply)
        result.model = llama.NAME
        if response_format:
            result.formatted_response = parsed
        return result


def build_engine(index, completion, reports):
    method = completion.method
    if method == "local":
        return index.local_engine(completion, seeds=5)
    if method == "basic":
        return BasicSearch(
            model=BasicCompletion(completion),
            tokenizer=index.tokenizer,
            context_builder=BasicSearchContext(
                text_embedder=index.embedder,
                text_unit_embeddings=index.text_store,
                text_units=index.units_table,
                tokenizer=index.tokenizer,
            ),
            context_builder_params={"k": 5, "max_context_tokens": 4500},
            system_prompt=index.prompt,
            response_type=LENGTH,
        )
    if method == "global":
        return GlobalSearch(
            model=completion,
            tokenizer=index.tokenizer,
            context_builder=GlobalCommunityContext(
                community_reports=reports,
                entities=index.entities,
                communities=read_indexer_communities(index.groups, index.reports),
                tokenizer=index.tokenizer,
            ),
            context_builder_params={
                "use_community_summary": False,
                "shuffle_data": False,
                "max_context_tokens": 500,
                "include_community_weight": False,
            },
            # 3.3 passes response_format_json_object inside the map call too.
            json_mode=False,
            concurrent_coroutines=1,
            response_type=LENGTH,
            map_system_prompt=MAP,
            reduce_system_prompt=REDUCE,
        )
    if method == "drift":
        read_indexer_report_embeddings(reports, index.report_store)
        return DRIFTSearch(
            model=completion,
            tokenizer=index.tokenizer,
            context_builder=DRIFTSearchContextBuilder(
                model=completion,
                tokenizer=index.tokenizer,
                text_embedder=index.embedder,
                entity_text_embeddings=index.store,
                entities=index.entities,
                relationships=index.relationships,
                text_units=index.units_table,
                reports=reports,
                local_system_prompt=FOLLOW,
                reduce_system_prompt=FINAL,
                response_type=LENGTH,
                config=DRIFTSearchConfig(
                    n_depth=1,
                    drift_k_followups=3,
                    primer_folds=1,
                    local_search_top_k_mapped_entities=5,
                    local_search_top_k_relationships=4,
                    local_search_max_data_tokens=4500,
                    local_search_community_prop=0.2,
                    local_search_text_unit_prop=0.55,
                ),
            ),
        )
    raise ValueError(f"Unknown method {method}.")


def report_ids(text, reports):
    """Find complete reports in a template, primer prompt or quoted CSV field."""
    included = []
    for r in reports:
        if not r.full_content:
            continue
        positions = [
            text.find(variant) for variant in (r.full_content, r.full_content.replace('"', '""'))
        ]
        found = [i for i in positions if i >= 0]
        if found:
            included.append((min(found), str(r.short_id)))
    return [uid for _, uid in sorted(included)]


async def run_method(index: StudyIndex, server, method: str, question: str):
    if not question.strip() or len(question) > 400:
        raise ValueError("Provide a question of 1–400 characters.")
    started = perf_counter()
    reports = read_indexer_reports(index.reports, index.groups, 0)
    completion = TraceCompletion(server, method)
    engine = build_engine(index, completion, reports)
    result = await engine.search(query=question)
    # Some upstream methods return a partial result on a failed model call.
    if completion.errors:
        raise RuntimeError("The model failed to finish a step.") from completion.errors[0]
    if not result.response or not completion.calls:
        raise RuntimeError(f"Empty {method} result.")
    for call in completion.calls:
        stage = call["stage"]
        prompt = call["messages"][0]["content"]
        records = {}
        if stage == "answer":
            records = context_ids(result.context_data)
        elif stage == "follow":
            probe = call["messages"][-1]["content"]
            records = context_ids(result.context_data[probe])
        elif stage in {"map", "expand", "primer"}:
            records["reports"] = report_ids(prompt, reports)
        call["records"] = records
        call["sources"] = [index.units[k] for k in records.get("sources", [])]
    return {
        "mode": method,
        "question": question,
        "run": index.number,
        "model": llama.NAME,
        "graphrag": version("graphrag"),
        "index": sha256(BUNDLE.read_bytes()).hexdigest(),
        "answer": result.response,
        "calls": completion.calls,
        "elapsed": round((perf_counter() - started) * 1000),
    }


async def compare(server, folder, args):
    index = StudyIndex(args.run, folder, Encoder(), LlamaTokenizer(server), full=True)
    results = []
    methods = METHODS if args.mode == "all" else (args.mode,)
    for method in methods:
        print(f"Running {method} on index {args.run}…", flush=True)
        result = await run_method(index, server, method, args.question)
        print(f"{len(result['calls'])} model calls. {result['answer']}", flush=True)
        results.append(result)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--question", default=QUESTION)
    parser.add_argument("--run", type=int, default=2, choices=[1, 2])
    parser.add_argument("--mode", default="all", choices=[*METHODS, "all"])
    args = parser.parse_args()
    args.question = args.question.strip()
    if not 1 <= len(args.question) <= 400:
        parser.error("Provide a question of 1–400 characters.")
    dest = ROOT / "artifacts"
    dest.mkdir(exist_ok=True)
    with TemporaryDirectory() as folder, llama.serve(dest / "model-methods.log") as server:
        results = asyncio.run(compare(server, Path(folder), args))
    path = dest / "model-methods.json"
    path.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved unverified model output to {path}")


if __name__ == "__main__":
    main()
