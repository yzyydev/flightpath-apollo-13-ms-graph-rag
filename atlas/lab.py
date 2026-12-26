"""Reproduce the two unreviewed FastGraphRAG radio indexes for the Index lab.

We keep the same words and parser, changing only the unit boundaries.
The normal web server reads the checked-in JSON. It never loads spaCy.
"""

import asyncio
import json
import os
from collections import Counter
from hashlib import sha256
from importlib.metadata import version
from itertools import combinations
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")

import pandas as pd
from graphrag.api import build_index
from graphrag.config.models.graph_rag_config import GraphRagConfig

from atlas.corpus import PUBLIC, ROOT, passages

MODEL = "en_core_web_sm-3.8.0"
WHEEL = f"{MODEL}-py3-none-any.whl"
URL = f"https://github.com/explosion/spacy-models/releases/download/{MODEL}/{WHEEL}"
DIGEST = "1932429db727d4bff3deed6b34cfc05df17794f4a52eeb26cf8928f7c1a0fb85"
LAB = ROOT / "artifacts" / "lab"


def prepare_parser() -> Path:
    LAB.mkdir(parents=True, exist_ok=True)
    path = LAB.parent / WHEEL
    if not path.exists():
        with urlopen(URL, timeout=90) as response:
            data = response.read(15_000_000)
        if sha256(data).hexdigest() != DIGEST:
            raise ValueError(f"{MODEL} download checksum mismatch")
        path.write_bytes(data)
    if sha256(path.read_bytes()).hexdigest() != DIGEST:
        raise ValueError(f"{MODEL} archive checksum mismatch")
    # Load the model directly from its data files, without installing wheel code.
    folder = f"en_core_web_sm/{MODEL}"
    with ZipFile(path) as wheel:
        wheel.extractall(
            LAB, members=[name for name in wheel.namelist() if name.startswith(folder + "/")]
        )
    return LAB / folder


def text_units(data):
    """IDs always refer to the unmodified records in the source reader."""
    turns = {}
    groups = {}
    for passage in data:
        if "rows" not in passage:
            continue
        uid = passage["id"]
        lines = [r[2] for r in passage["rows"]]
        groups[uid] = "\n".join(lines)
        for i, line in enumerate(lines):
            turns[f"{uid}.{i}"] = line
    return {"turns": turns, "passages": groups}


async def extract(kind, records, model):
    dest = LAB / kind
    dest.mkdir(exist_ok=True)
    pd.DataFrame(records.items(), columns=["id", "text"]).to_parquet(
        dest / "text_units.parquet", index=False
    )
    config = GraphRagConfig(
        workflows=["extract_graph_nlp"],
        extract_graph_nlp={
            "text_analyzer": {
                "extractor_type": "syntactic_parser",
                "model_name": str(model),
                "include_named_entities": True,
            },
            "normalize_edge_weights": False,
        },
        input_storage={"type": "file", "base_dir": str(ROOT / "data")},
        output_storage={"type": "file", "base_dir": str(dest)},
        reporting={"base_dir": str(LAB / "logs")},
        cache={"type": "memory"},
    )
    print(f"Extracting FastGraphRAG noun phrases from {len(records):,} {kind}…", flush=True)
    runs = await build_index(config)
    if len(runs) != 1 or runs[0].error:
        raise RuntimeError(f"FastGraphRAG workflow failed: {runs!r}")
    return pack(
        records,
        pd.read_parquet(dest / "entities.parquet"),
        pd.read_parquet(dest / "relationships.parquet"),
    )


def pack(records, nodes, edges):
    """Lossless incidence list. Verify all pairs and origins against both Parquets."""
    mapping = {key: [] for key in records}
    phrases = sorted(nodes.title)
    index = {name: i for i, name in enumerate(phrases)}
    if len(index) != len(nodes) or "" in index:
        raise ValueError("Duplicate or empty noun phrase")
    for node in nodes.itertuples():
        assert node.frequency == len(node.text_unit_ids)
        for uid in node.text_unit_ids:
            mapping[uid].append(index[node.title])
    pairs = {}
    for uid, values in mapping.items():
        values.sort()
        for pair in combinations(values, 2):
            pairs.setdefault(pair, []).append(uid)
    assert len(edges) == len(pairs)
    for edge in edges.itertuples():
        key = index[edge.source], index[edge.target]
        assert edge.weight == len(pairs[key])
        assert set(edge.text_unit_ids) == set(pairs[key])
    print(f"{len(nodes):,} phrases, {len(edges):,} pairs", flush=True)
    return {
        "phrases": phrases,
        "records": len(mapping),
        "pairs": len(edges),
        "units": {key: values for key, values in mapping.items() if values},
    }


async def main():
    model = prepare_parser()
    sets = text_units(passages())
    output = {"version": version("graphrag"), "model": MODEL}
    for key in ("passages", "turns"):
        output[key] = await extract(key, sets[key], model)
    print("Most common phrases:")
    for key in ("passages", "turns"):
        data = output[key]
        print(
            key,
            Counter(data["phrases"][i] for row in data["units"].values() for i in row).most_common(
                20
            ),
        )
    (PUBLIC / "phrases.json").write_text(
        json.dumps(output, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    asyncio.run(main())
