"""Local MiniLM embeddings used by both indexing and live retrieval.

The ONNX weights and WordPiece vocabulary are fetched once, by digest. No
JavaScript from the mirror is installed or run. Prompts stay on this machine.
"""

from __future__ import annotations

import hashlib
import io
import os
import tarfile
from functools import lru_cache
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "artifacts" / "minilm"
SOURCE = "https://registry.npmjs.org/@ryanstark24/sfgraph-models/-/sfgraph-models-1.10.0.tgz"
ARCHIVE_HASH = "81a1b7306ded1750e31325f02349c249fca34e4a65024164dc3c07ca7fd8550b"
FILES = {
    "tokenizer.json": "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
    "onnx/model_quantized.onnx": "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
}
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")


def verify(data: bytes, digest: str) -> bytes:
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("MiniLM checksum mismatch. The download has not been used.")
    return data


def prepare():
    if all((MODEL / name).is_file() for name in FILES):
        for name, checksum in FILES.items():
            verify((MODEL / name).read_bytes(), checksum)
        return
    print("Setting up the local MiniLM encoder (23 MB, one time)…", flush=True)
    with urlopen(SOURCE, timeout=90) as response:
        raw = verify(response.read(26_000_000), ARCHIVE_HASH)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
        for name, checksum in FILES.items():
            source = archive.extractfile("package/data/Xenova/all-MiniLM-L6-v2/" + name)
            if source is None:
                raise ValueError(f"Missing file in archive: {name}")
            path = MODEL / name
            path.parent.mkdir(exist_ok=True, parents=True)
            data = verify(source.read(), checksum)
            path.write_bytes(data)
        for name in ["NOTICE", "THIRD_PARTY_LICENSES/all-MiniLM-L6-v2/LICENSE"]:
            notice = archive.extractfile("package/" + name)
            if notice:
                (MODEL / Path(name).name).write_bytes(notice.read())


class Encoder:
    model_name = "all-MiniLM-L6-v2"
    dimensions = 384

    def __init__(self, *, threads=None):
        ort.disable_telemetry_events()
        prepare()
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads or min(os.cpu_count() or 1, 3)
        options.inter_op_num_threads = 1
        self.model = ort.InferenceSession(
            str(MODEL / "onnx/model_quantized.onnx"), options, providers=["CPUExecutionProvider"]
        )
        self.tokenizer = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256)
        self.tokenizer.enable_padding()
        self.vector = lru_cache(maxsize=256)(self._vector)

    def encode(self, texts: list[str], batch_size=16) -> np.ndarray:
        # Sort by length to minimize padding. Use attention-mask mean pooling
        # and normalize vectors so that the dot product gives cosine similarity.
        order = np.argsort([len(t) for t in texts], kind="stable")
        vectors = np.empty((len(texts), 384), dtype=np.float32)
        for start in range(0, len(texts), batch_size):
            ids = order[start : start + batch_size]
            tokens = self.tokenizer.encode_batch([texts[i] for i in ids])
            mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
            features = {
                "input_ids": np.array([t.ids for t in tokens], dtype=np.int64),
                "attention_mask": mask,
                "token_type_ids": np.zeros_like(mask),
            }
            hidden = self.model.run(None, features)[0]
            pooled = (hidden * mask[:, :, None]).sum(axis=1)
            vectors[ids] = pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12)
        return vectors

    def _vector(self, text: str) -> np.ndarray:
        return self.encode([text])[0]


if __name__ == "__main__":
    print("Encoder ready", Encoder().vector("Apollo 13").shape)
