"""Ask fresh questions of the two published Standard GraphRAG indexes."""

from __future__ import annotations

from pathlib import Path
from time import perf_counter
from zipfile import ZipFile

import lancedb
from graphrag.config.embeddings import (
    community_full_content_embedding,
    entity_description_embedding,
    text_unit_text_embedding,
)
from graphrag.query.indexer_adapters import (
    read_indexer_entities,
    read_indexer_relationships,
    read_indexer_reports,
    read_indexer_text_units,
)
from graphrag.query.structured_search.local_search.mixed_context import LocalSearchMixedContext
from graphrag.query.structured_search.local_search.search import LocalSearch
from graphrag.utils.api import get_embedding_store, load_search_prompt

from atlas import llama
from atlas.adapters import TokenBudget
from atlas.bundle import BUNDLE, read_run
from atlas.standard import (
    LlamaTokenizer,
    LocalCompletion,
    LocalEmbeddings,
    context_ids,
    make_config,
)


class StudyIndex:
    """One read-only table set with ephemeral LanceDB collections."""

    def __init__(self, number: int, folder: Path, encoder, tokenizer, full=False):
        self.number = number
        self.tokenizer = tokenizer
        self.embedder = LocalEmbeddings(encoder)
        with ZipFile(BUNDLE) as bundle:
            tables, vectors, result = read_run(bundle, number)
        self.units = result["unit_ids"]
        self.minimum = result["minimum"]
        config = make_config(folder)
        self.settings = config.local_search
        self.prompt = load_search_prompt(self.settings.prompt)
        # Rehydrate the saved vectors once. Neither original transcripts nor
        # model-generated conclusions are embedded again at request time.
        database = lancedb.connect(str(folder / "vectors"))

        def collection(name):
            database.create_table(name, vectors[name])
            return get_embedding_store(config.vector_store, name)

        self.store = collection(entity_description_embedding)
        if full:
            self.text_store = collection(text_unit_text_embedding)
            self.report_store = collection(community_full_content_embedding)
        self.entities = read_indexer_entities(tables["entities"], tables["communities"], 0)
        self.units_table = read_indexer_text_units(tables["text_units"])
        self.relationships = read_indexer_relationships(tables["relationships"])
        self.reports = tables["community_reports"]
        self.groups = tables["communities"]

    def local_context(self, seeds: int):
        settings = self.settings
        # Match the 3.3 Local search factory. Fresh reports isolate GraphRAG's
        # per-query match counts. Avoid modifying process-wide model factories.
        builder = LocalSearchMixedContext(
            entities=self.entities,
            entity_text_embeddings=self.store,
            text_embedder=self.embedder,
            text_units=self.units_table,
            community_reports=read_indexer_reports(self.reports, self.groups, 0),
            relationships=self.relationships,
            covariates={"claims": []},
            tokenizer=self.tokenizer,
        )
        params = {
            "text_unit_prop": settings.text_unit_prop,
            "community_prop": settings.community_prop,
            "top_k_mapped_entities": seeds,
            "top_k_relationships": settings.top_k_relationships,
            "include_entity_rank": True,
            "include_relationship_weight": True,
            "max_context_tokens": settings.max_context_tokens,
        }
        return builder, params

    def local_engine(self, completion, seeds):
        builder, params = self.local_context(seeds)
        return LocalSearch(
            model=completion,
            tokenizer=self.tokenizer,
            context_builder=builder,
            context_builder_params=params,
            system_prompt=self.prompt,
            response_type="two short sentences",
        )

    async def search(self, question: str, seeds: int, server: llama.Llama | None = None):
        started = perf_counter()
        answer = None
        usage = None
        if server is None:
            builder, params = self.local_context(seeds)
            result = builder.build_context(query=question, **params)
            context, text = result.context_records, result.context_chunks
        else:
            completion = LocalCompletion(server, None, self.minimum)
            engine = self.local_engine(completion, seeds)
            result = await engine.search(query=question)
            if completion.errors or not result.response:
                raise RuntimeError("The language model did not return an answer.")
            answer = result.response
            context, text = result.context_data, result.context_text
            usage = {k: completion.calls[0][k] for k in ("prompt", "output")}
        identifiers = context_ids(context)
        return {
            "run": self.number,
            "seeds": seeds,
            "question": question,
            "answer": answer,
            "sources": [self.units[k] for k in identifiers.get("sources", [])],
            "records": identifiers,
            "context": text,
            "model": llama.NAME if server else None,
            "tokenizer": "Qwen3" if isinstance(self.tokenizer, LlamaTokenizer) else "MiniLM",
            "tokens": usage,
            "elapsed": round((perf_counter() - started) * 1000),
        }


def load_studies(folder: Path, encoder, server=None):
    tokenizer = LlamaTokenizer(server) if server else TokenBudget()
    return {
        n: StudyIndex(n, folder / f"study-{n}", encoder, tokenizer, full=server is not None)
        for n in (1, 2)
    }
