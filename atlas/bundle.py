"""Pack both Standard runs as auditable native tables and portable vectors."""

from __future__ import annotations

import io
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import lancedb
import numpy as np
import pandas as pd
import pyarrow.parquet as pq

from atlas.corpus import PUBLIC, ROOT, as_text, passages

BUNDLE = PUBLIC / "standard-indexes.zip"
TABLES = (
    "documents",
    "entities",
    "relationships",
    "text_units",
    "communities",
    "community_reports",
)
VECTORS = {
    "entity_description": "entities",
    "community_full_content": "community_reports",
    "text_unit_text": "text_units",
}
NOTE = """Flightpath | Apollo 13 | Microsoft GraphRAG 3.3.0
Two independent runs of the Standard pipeline. The reports, graph, proposals
and generated answers are unverified model output. They contain known mistakes.
Run 1 allowed 0-3 proposed links per passage. Run 2 required 2-3.

Each output/ contains the original six GraphRAG Parquet tables. Document creation
dates and community periods refer to indexing, not mission times. Each vectors/
holds the id and vector columns from the corresponding LanceDB table. Each
result.json maps native IDs back to archive passages. No model weights included.

Instructions and limitations
https://github.com/yzyydev/flightpath-apollo-13-ms-graph-rag/blob/main/docs/standard.md
Data sources and attribution
https://github.com/yzyydev/flightpath-apollo-13-ms-graph-rag/blob/main/data/README.md
"""


def read_run(bundle: ZipFile, run: int):
    """Read only fixed file names. No unpacking to the server's filesystem."""
    base = f"run-{run}/"

    def read(name):
        return io.BytesIO(bundle.read(base + name))

    tables = {k: pd.read_parquet(read(f"output/{k}.parquet")) for k in TABLES}
    vectors = {k: pq.read_table(read(f"vectors/{k}.parquet")) for k in VECTORS}
    return tables, vectors, json.load(read("result.json"))


def check_run(tables, vectors, run):
    from atlas.standard import STUDY, snapshot

    originals = {p["id"]: as_text(p) for p in passages() if p["id"] in STUDY}
    by_id = {Path(r.title).stem: r.text for r in tables["documents"].itertuples()}
    if by_id != originals:
        raise ValueError("The study documents differ from the original passages.")
    actual = snapshot(tables, [], run["workflows"], {})
    for key in ["version", "model", "sha256", "prompts", "unit_ids", "nodes", "edges", "reports"]:
        if actual[key] != run[key]:
            raise ValueError(f"Native {key} mismatch in the packed index.")
    for name, table in VECTORS.items():
        data = vectors[name]
        ids = data["id"].to_pylist()
        matrix = np.asarray(data["vector"].to_pylist())
        if set(ids) != set(tables[table]["id"]) or len(set(ids)) != len(ids):
            raise ValueError(f"Vectors in {name} refer to the wrong {table}.")
        if matrix.shape != (len(ids), 384) or not np.isfinite(matrix).all():
            raise ValueError(f"Invalid vectors in {name}.")


def pack(output: Path):
    from atlas.standard import DEST

    def put(name: str, data):
        # Keep identical artifacts byte-identical across exports.
        bundle.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)

    data = io.BytesIO()
    with ZipFile(data, "w") as bundle:
        put("README.txt", NOTE)
        for i, folder in enumerate([DEST, DEST.with_name("standard-required")], 1):
            base = f"run-{i}/"
            put(base + "result.json", (folder / "result.json").read_bytes())
            for k in TABLES:
                put(f"{base}output/{k}.parquet", (folder / "output" / f"{k}.parquet").read_bytes())
            database = lancedb.connect(str(folder / "vectors"))
            for k in VECTORS:
                buffer = io.BytesIO()
                rows = database.open_table(k).to_arrow().select(["id", "vector"])
                pq.write_table(rows, buffer, compression="zstd")
                put(f"{base}vectors/{k}.parquet", buffer.getvalue())
    with ZipFile(data) as bundle:
        for i in [1, 2]:
            tables, vectors, run = read_run(bundle, i)
            check_run(tables, vectors, run)
            if output == BUNDLE:
                published = json.loads((PUBLIC / "model-study.json").read_text(encoding="utf-8"))
                if run != published[i - 1]:
                    raise ValueError(f"Run {i} does not match the published study.")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(data.getvalue())
    print(f"Verified both sets of tables and vectors. Saved {output}")


if __name__ == "__main__":
    pack(ROOT / "artifacts" / BUNDLE.name)
