"""Run native Microsoft GraphRAG searches with local, inspectable adapters."""

from __future__ import annotations

import json
from time import perf_counter

from graphrag.config.models.drift_search_config import DRIFTSearchConfig
from graphrag.data_model.community import Community
from graphrag.data_model.community_report import CommunityReport
from graphrag.data_model.entity import Entity
from graphrag.data_model.relationship import Relationship
from graphrag.data_model.text_unit import TextUnit
from graphrag.query.structured_search.basic_search.basic_context import BasicSearchContext
from graphrag.query.structured_search.basic_search.search import BasicSearch
from graphrag.query.structured_search.drift_search.drift_context import DRIFTSearchContextBuilder
from graphrag.query.structured_search.drift_search.search import DRIFTSearch
from graphrag.query.structured_search.global_search.community_context import GlobalCommunityContext
from graphrag.query.structured_search.global_search.search import GlobalSearch
from graphrag.query.structured_search.local_search.mixed_context import LocalSearchMixedContext
from graphrag.query.structured_search.local_search.search import LocalSearch

from atlas.adapters import BasicCompletion, Embedder, EvidenceModel, Lookup, TokenBudget
from atlas.corpus import report_text
from atlas.modes import MODES
from atlas.ranking import Archive, top


class Search:
    def __init__(self, archive=None):
        self.archive = archive if archive is not None else Archive()
        self.tokenizer = TokenBudget()
        self.embedder = Embedder(self.archive.encoder)
        a = self.archive
        links = {}
        for e in a.edges.values():
            for uid in e["refs"]:
                links.setdefault(uid, []).append(e["id"])
        self.texts = [
            TextUnit(
                id=uid,
                short_id=uid,
                document_id=uid[0],
                text=text,
                relationship_ids=links.get(uid, []),
            )
            for uid, text in a.texts.items()
        ]
        self.entities = [
            Entity(
                id=k,
                short_id=k,
                title=n["name"],
                type=n["type"],
                description=n["description"],
                text_unit_ids=n["refs"],
                rank=n["degree"],
                community_ids=[
                    str(gid) for gid, g in a.groups.items() if not g["level"] and k in g["nodes"]
                ],
            )
            for k, n in a.nodes.items()
        ]
        self.communities = [
            Community(
                id=str(gid),
                short_id=str(gid),
                title=g["title"],
                level="0",
                parent="-1",
                children=[],
                entity_ids=g["nodes"],
                relationship_ids=g["edges"],
                text_unit_ids=g["refs"],
                size=len(g["nodes"]),
            )
            for gid, g in a.groups.items()
            if not g["level"]
        ]

    def reports(self):
        # The library attaches local match counts to reports. Do not share
        # these mutable objects across requests or concurrent visitors.
        a = self.archive
        return [
            CommunityReport(
                id=f"C{gid}",
                short_id=f"C{gid}",
                title=g["title"],
                community_id=str(gid),
                summary=g["summary"],
                full_content=report_text(g, a.edges),
                full_content_embedding=a.vectors["groups"][i].tolist(),
                size=len(g["nodes"]),
                rank=max(a.edges[r]["weight"] for r in g["highlights"]),
            )
            for i, (gid, g) in enumerate(a.groups.items())
            if not g["level"]
        ]

    def engine(self, mode, model):
        if mode == "basic":
            context = BasicSearchContext(
                text_embedder=self.embedder,
                text_unit_embeddings=Lookup(model, "units"),
                text_units=self.texts,
                tokenizer=self.tokenizer,
            )
            return BasicSearch(
                model=BasicCompletion(model),
                tokenizer=self.tokenizer,
                context_builder=context,
                system_prompt="Passages\n{context_data}",
                context_builder_params={"k": 8},
            )
        if mode == "global":
            context = GlobalCommunityContext(
                community_reports=self.reports(),
                communities=self.communities,
                entities=self.entities,
                tokenizer=self.tokenizer,
            )
            # 3.3 already sets response_format_json_object inside the map call.
            return GlobalSearch(
                model=model,
                context_builder=context,
                map_system_prompt="Map reports\n{context_data}",
                reduce_system_prompt="Reduce reports\n{report_data}",
                json_mode=False,
                context_builder_params={
                    "use_community_summary": False,
                    "shuffle_data": False,
                    "max_context_tokens": 625,
                    "include_community_weight": False,
                },
            )
        a = self.archive
        relationships = [
            Relationship(
                id=k,
                short_id=k,
                source=a.nodes[e["source"]]["name"],
                target=a.nodes[e["target"]]["name"],
                weight=e["weight"],
                description=e["description"],
                rank=round(model.main.edges[k] * 100),
                text_unit_ids=e["refs"],
            )
            for k, e in a.edges.items()
        ]
        shared = {
            "entities": self.entities,
            "relationships": relationships,
            "text_units": self.texts,
            "entity_text_embeddings": Lookup(model, "nodes"),
            "text_embedder": self.embedder,
            "tokenizer": self.tokenizer,
        }
        if mode == "local":
            context = LocalSearchMixedContext(community_reports=self.reports(), **shared)
            return LocalSearch(
                model=model,
                context_builder=context,
                system_prompt="Neighborhood\n{context_data}",
                context_builder_params={
                    "top_k_mapped_entities": 4,
                    "top_k_relationships": 4,
                    "max_context_tokens": 14000,
                    "text_unit_prop": 0.5,
                    "community_prop": 0.18,
                },
            )
        if mode == "drift":
            config = DRIFTSearchConfig(
                n_depth=1,
                drift_k_followups=3,
                primer_folds=1,
                local_search_top_k_mapped_entities=3,
                local_search_top_k_relationships=4,
                local_search_max_data_tokens=16000,
                local_search_community_prop=0.16,
                local_search_text_unit_prop=0.46,
            )
            context = DRIFTSearchContextBuilder(
                model=model,
                config=config,
                reports=self.reports(),
                local_system_prompt="Follow up\n{context_data}",
                reduce_system_prompt="Synthesize\n{context_data}",
                **shared,
            )
            return DRIFTSearch(model=model, context_builder=context)
        raise ValueError(f"Unknown search mode: {mode}")

    async def ask(self, question: str, mode: str):
        if mode not in MODES or not question.strip() or len(question) > 400:
            raise ValueError("Provide a search mode and a question of 1–400 characters.")
        started = perf_counter()
        model = EvidenceModel(self.archive, question, self.tokenizer)
        actual = mode if model.main.graph_match else "basic"
        result = await self.engine(actual, model).search(query=question)
        if not result.response:
            raise RuntimeError(f"{actual} returned no response. Check the GraphRAG logs.")
        blocks = json.loads(result.response) if model.main.supported else []
        # An empty evidence set is a valid result. Never fall back to general
        # knowledge when neither the graph nor the source passages support it.
        for block in blocks:
            if not set(block["refs"]) <= self.archive.units.keys():
                raise RuntimeError("Unknown source identifier")
            if "edge" in block:
                edge = self.archive.edges[block["edge"]]
                if (
                    edge["id"] not in model.edges
                    or edge["refs"] != block["refs"]
                    or edge["description"] != block["text"]
                ):
                    raise RuntimeError("Statement inconsistent with retrieved context")
            else:
                (uid,) = block["refs"]
                if (
                    uid not in model.sources
                    or block["text"].removesuffix("…") not in self.archive.texts[uid]
                ):
                    raise RuntimeError("Quote inconsistent with retrieved context")
        return {
            "question": question,
            "mode": mode,
            "engine": actual,
            "blocks": blocks,
            "trace": {
                "scope": model.main.scope,
                "speech": {
                    "words": model.main.original_words,
                    "roles": sorted(model.main.speakers),
                }
                if model.main.quote or model.main.speakers
                else None,
                "topics": model.main.topics if actual != "basic" else [],
                "path": model.main.route
                if model.main.route == [b.get("edge") for b in blocks]
                else [],
                "nodes": top(model.main.nodes, len(model.seeds), model.seeds),
                "edges": top(model.main.edges, len(model.edges), model.edges),
                "units": top(model.main.units, len(model.sources), model.sources),
                "groups": sorted(model.groups),
                "followups": model.followups,
                "steps": model.steps,
                "tokens": int(result.prompt_tokens),
            },
            "elapsed": round((perf_counter() - started) * 1000),
        }
