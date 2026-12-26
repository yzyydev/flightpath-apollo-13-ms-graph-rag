"""Build the Microsoft GraphRAG 3.3 Bring Your Own Graph index."""

import asyncio
import hashlib
import json
import os
from collections import defaultdict
from importlib.metadata import version

os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")

import numpy as np
import pandas as pd
from graphrag.api import build_index
from graphrag.config.models.graph_rag_config import GraphRagConfig
from graphrag.data_model import schemas
from tokenizers import Tokenizer

from atlas.corpus import (
    DATA,
    DOCUMENTS,
    OUTPUT,
    PUBLIC,
    ROOT,
    as_text,
    embedding_inputs,
    load_reviewed_graph,
    passages,
    report_text,
    table,
)
from atlas.embeddings import MODEL, Encoder, prepare


def write_tables(units, nodes, edges):
    """Emit the four source tables with the exact upstream column order."""
    OUTPUT.mkdir(exist_ok=True, parents=True)
    titles = {n["id"]: n["name"] for n in nodes}
    degrees = {n["id"]: n["degree"] for n in nodes}
    units_to_entities = defaultdict(list)
    units_to_edges = defaultdict(list)
    documents, entities, relationships, text_units = [], [], [], []
    for n, (key, title) in enumerate(DOCUMENTS.items()):
        group = [u for u in units if u["id"][0] == key]
        documents.append(
            [key, n, title, "\n\n".join(map(as_text, group)), [u["id"] for u in group], None, None]
        )
    for n, node in enumerate(nodes):
        entities.append(
            [
                node["id"],
                n,
                node["name"],
                node["type"],
                node["description"],
                node["refs"],
                len(node["refs"]),
                node["degree"],
            ]
        )
        for uid in node["refs"]:
            units_to_entities[uid].append(node["id"])
    for n, edge in enumerate(edges):
        a, b = edge["source"], edge["target"]
        relationships.append(
            [
                edge["id"],
                n,
                titles[a],
                titles[b],
                edge["description"],
                edge["weight"],
                degrees[a] + degrees[b],
                edge["refs"],
            ]
        )
        for uid in edge["refs"]:
            units_to_edges[uid].append(edge["id"])
    prepare()
    tokenizer = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
    tokenizer.no_truncation()
    for n, unit in enumerate(units):
        uid, text = unit["id"], as_text(unit)
        text_units.append(
            [
                uid,
                n,
                text,
                len(tokenizer.encode(text).ids),
                uid[0],
                units_to_entities[uid],
                units_to_edges[uid],
                [],
            ]
        )
    for name, rows in [
        ("documents", documents),
        ("entities", entities),
        ("relationships", relationships),
        ("text_units", text_units),
    ]:
        frame = pd.DataFrame(rows, columns=getattr(schemas, name.upper() + "_FINAL_COLUMNS"))
        frame.to_parquet(OUTPUT / f"{name}.parquet", index=False)


async def cluster():
    """Run Microsoft's complete create_communities workflow over the BYOG tables."""
    config = GraphRagConfig(
        workflows=["create_communities"],
        cluster_graph={"max_cluster_size": 11, "use_lcc": False, "seed": 13},
        input_storage={"type": "file", "base_dir": str(ROOT / "data")},
        output_storage={"type": "file", "base_dir": str(OUTPUT)},
        reporting={"base_dir": str(OUTPUT.parent / "logs")},
        cache={"type": "memory"},
    )
    runs = await build_index(config)
    if len(runs) != 1 or runs[0].error:
        raise RuntimeError(f"Community workflow failed: {runs!r}")
    communities = pd.read_parquet(OUTPUT / "communities.parquet")
    return [
        {
            "id": int(r.community),
            "parent": int(r.parent),
            "level": int(r.level),
            "nodes": sorted(r.entity_ids),
            "edges": sorted(r.relationship_ids, key=lambda x: int(x[1:])),
            "refs": sorted(r.text_unit_ids),
        }
        for r in communities.sort_values("community").itertuples()
    ]


def create_reports(groups, edges):
    """Attach reviewed summaries to Leiden groups by membership, never by ordinal."""
    descriptions = table("reports")
    edge_map = {r["id"]: r for r in edges}
    rows = []
    for group in groups:
        gid = group["id"]
        matches = [
            r
            for r in descriptions
            if r["anchor"] in group["nodes"] and set(r["highlights"].split()) <= set(group["edges"])
        ]
        if not matches:
            raise ValueError(f"No reviewed report matches group {gid}. Review data/reports.psv.")
        # Larger groups can contain entire subgroups. The broadest summary is
        # listed first and has more supporting edges.
        report = max(matches, key=lambda r: len(r["highlights"].split()))
        group.update(
            title=report["title"],
            summary=report["summary"],
            highlights=report["highlights"].split(),
        )
        findings = [
            {"summary": edge_map[r]["relation"], "explanation": edge_map[r]["description"]}
            for r in group["highlights"]
        ]
        rank = max(edge_map[r]["weight"] for r in group["highlights"])
        why = "Highest reviewed relationship weight in the report"
        children = [g["id"] for g in groups if g["parent"] == gid]
        full = report_text(group, edge_map)
        details = {
            "title": group["title"],
            "summary": group["summary"],
            "findings": findings,
            "rating": rank,
            "rating_explanation": why,
        }
        rows.append(
            [
                f"C{gid}",
                gid,
                gid,
                group["level"],
                group["parent"],
                children,
                group["title"],
                group["summary"],
                full,
                rank,
                why,
                findings,
                json.dumps(details),
                "1970-06-15",
                len(group["nodes"]),
            ]
        )
    if len({g["title"] for g in groups}) != len(groups):
        raise ValueError("Ambiguous report mapping. Review the community assignments.")
    pd.DataFrame(rows, columns=schemas.COMMUNITY_REPORTS_FINAL_COLUMNS).to_parquet(
        OUTPUT / "community_reports.parquet", index=False
    )


def embed(graph, units):
    model = Encoder()
    inputs = embedding_inputs(graph, units)
    vectors = {}
    for kind, texts in inputs.items():
        key = hashlib.sha256(json.dumps(texts).encode()).hexdigest()
        cache = OUTPUT.parent / f"{kind}-{key}.npy"
        if not cache.exists():
            print(f"Embedding {len(texts)} {kind} locally…", flush=True)
            np.save(cache, model.encode(texts))
        vectors[kind] = np.load(cache, allow_pickle=False).astype(np.float16)
        vectors[kind + "_hash"] = key
    np.savez_compressed(DATA / "vectors.npz", **vectors)


def main():
    units = passages()
    nodes, edges = load_reviewed_graph(units)
    write_tables(units, nodes, edges)
    groups = asyncio.run(cluster())
    for g in groups:
        print(g["id"], g["parent"], " ".join(g["nodes"]))
    create_reports(groups, edges)
    graph = {
        "version": version("graphrag"),
        "nodes": nodes,
        "edges": edges,
        "groups": groups,
        "units": len(units),
    }
    embed(graph, units)
    (PUBLIC / "graph.json").write_text(
        json.dumps(graph, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
