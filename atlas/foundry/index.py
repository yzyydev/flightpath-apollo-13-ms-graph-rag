"""Build a separate, resumable embedding index and serve request-time vectors."""

from __future__ import annotations

import hashlib
import json
import re
import threading
from collections import OrderedDict
from concurrent.futures import Future
from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np

from atlas.corpus import DATA, PUBLIC, ROOT, embedding_inputs, passages
from atlas.foundry.client import CHAT, DIMENSIONS, EMBED, Client, FoundryError
from atlas.modes import MODES

WORK = ROOT / "artifacts" / "foundry"
BUNDLE = DATA / "foundry"
FORMAT = 1
TOUR = "How did duct tape save lives?"


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True).encode()).hexdigest()


def file_hash(path: Path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def identity(client: Client, *, chat=False):
    settings = client.settings
    return digest([settings.base_url, settings.chat if chat else settings.embedding])


@contextmanager
def atomic(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as out:
        temp = Path(out.name)
        try:
            yield out
            out.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def save(path, data):
    with atomic(path) as out:
        out.write((json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode())


def batches(texts):
    # A byte upper bound keeps even non-ASCII inputs within the service token limit.
    batch, size = [], 0
    for t in texts:
        n = len(t.encode())
        if len(batch) == 64 or size + n > 200_000:
            yield batch
            batch, size = [], 0
        batch.append(t)
        size += n
    if batch:
        yield batch


def build_index(client: Client, work: Path = WORK):
    """Probe the deployed revision before reusing a single cached vector."""
    if not client.stats().get("embeddings"):
        client.embed(["Apollo 13"])
    graph = json.loads((PUBLIC / "graph.json").read_text(encoding="utf-8"))
    data = embedding_inputs(graph, passages())
    meta = {
        "format": FORMAT,
        "live": client.live,
        "embedding": client.stats()["models"][EMBED],
        "dimensions": DIMENSIONS,
        "deployment": identity(client),
    }
    arrays = {}
    counts = {}
    for kind, texts in data.items():
        parts = []
        for batch in batches(texts):
            key = digest([meta, batch])
            path = work / "batches" / f"{key}.npy"
            if path.exists():
                vectors = np.load(path, allow_pickle=False)
            else:
                vectors = client.embed(batch).astype(np.float16)
                with atomic(path) as out:
                    np.save(out, vectors, allow_pickle=False)
            if (
                vectors.dtype != np.float16
                or vectors.shape != (len(batch), DIMENSIONS)
                or not np.allclose(
                    np.linalg.norm(vectors.astype(np.float32), axis=1), 1, atol=0.002
                )
            ):
                raise FoundryError(f"Corrupt embedding batch {key}.")
            parts.append(vectors)
        counts[kind] = len(texts)
        arrays[kind] = np.concatenate(parts)
        arrays[kind + "_hash"] = digest(texts)
    target = work / "vectors.npz"
    with atomic(target) as out:
        np.savez_compressed(out, metadata=json.dumps(meta), **arrays)
    return {**meta, "records": counts, "sha256": file_hash(target)}


class Encoder:
    """One in-memory query cache per worker. Share identical in-flight requests."""

    model_name = EMBED
    dimensions = DIMENSIONS

    def __init__(self, client: Client):
        self.client = client
        self._lock = threading.Lock()
        self._cache = OrderedDict()
        self._pending = {}

    def clear(self):
        with self._lock:
            self._cache.clear()

    def vector(self, text):
        return self.prefetch([text])[0]

    def prefetch(self, texts):
        # Never retain visitor text in the cache or on disk. Do not hold the
        # lock during I/O. Unrelated questions can make forward progress.
        keys = [digest(t) for t in texts]
        todo, values = {}, {}
        with self._lock:
            for key, text in zip(keys, texts, strict=True):
                if key in self._cache:
                    self._cache.move_to_end(key)
                    values[key] = self._cache[key]
                elif key not in self._pending:
                    todo[key] = text
                    self._pending[key] = Future()
            waiting = {k: self._pending[k] for k in keys if k not in values}
        if todo:
            try:
                rows = self.client.embed(list(todo.values()))
            except Exception as exc:
                with self._lock:
                    for key in todo:
                        self._pending.pop(key).set_exception(exc)
                raise
            with self._lock:
                for key, row in zip(todo, rows, strict=True):
                    self._cache[key] = row
                    self._pending.pop(key).set_result(row)
                    if len(self._cache) > 256:
                        self._cache.popitem(last=False)
        return [values[k] if k in values else waiting[k].result() for k in keys]


def load_archive(client: Client, directory: Path = WORK):
    from atlas.ranking import Archive

    target = directory / "vectors.npz"
    try:
        with np.load(target, allow_pickle=False) as arrays:
            meta = json.loads(arrays["metadata"].item())
        if (
            meta["format"] != FORMAT
            or meta["live"] != client.live
            or meta["dimensions"] != DIMENSIONS
            or meta["deployment"] != identity(client)
        ):
            raise FoundryError("The Foundry index does not match the embedding deployment.")
        client.pin(EMBED, meta["embedding"])
        return Archive(encoder=Encoder(client), vectors_file=target)
    except (OSError, KeyError, TypeError, ValueError) as error:
        raise FoundryError("Missing or invalid Foundry index. Rebuild before serving.") from error


def fingerprint():
    """Bind the measurements to the questions, graph, model prompts and search code."""
    paths = [
        PUBLIC / "archive.json",
        PUBLIC / "graph.json",
        PUBLIC / "evaluation.json",
        DATA / "vectors.npz",
        DATA / "topics.psv",
        DATA / "evaluation.psv",
        DATA / "foundry_checks.psv",
        ROOT / "uv.lock",
        *(ROOT / "atlas").glob("*.py"),
        *(ROOT / "atlas/foundry").glob("*.py"),
    ]
    return digest({str(p.relative_to(ROOT)): file_hash(p) for p in paths})


def check_tour(answer):
    if (
        answer["synthesis"]["status"] != "ready"
        or not {"R112", "R113", "R115"} <= {b.get("edge") for b in answer["blocks"]}
        or not {"A5934", "B7367"} <= {ref for b in answer["blocks"] for ref in b["refs"]}
    ):
        raise FoundryError("The measured candidate lost guided tour evidence.")


def open_bundle(client, directory=BUNDLE, *, questions=None):
    """Validate all release files before a cold request can be answered."""
    try:
        meta = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
        examples = json.loads((directory / "examples.json").read_text(encoding="utf-8"))
        if (
            meta["format"] != FORMAT
            or not client.live
            or meta["live"] is not True
            or meta["reviewed"] is not True
            or not re.fullmatch(r"[a-f0-9]{64}", meta["benchmark"])
            or any(
                meta["metrics"][backend][section]["errors"] != 0
                for backend in ("baseline", "foundry")
                for section in ("all", "compare")
            )
            or meta["fingerprint"] != fingerprint()
            or meta["chatDeployment"] != identity(client, chat=True)
            or meta["embeddingDeployment"] != identity(client)
            or meta["index"] != file_hash(directory / "vectors.npz")
            or meta["examples"] != digest(examples)
            or meta["questions"] != len(examples)
            or questions is None
            or set(examples) != set(questions)
            or any(set(row) != set(MODES) for row in examples.values())
            or any(
                answer["mode"] != mode
                or answer["question"] != q
                or answer["embedding"] != EMBED
                or answer["synthesis"]["model"] != CHAT
                or answer["synthesis"]["status"] not in {"ready", "abstained", "no-evidence"}
                for q, row in examples.items()
                for mode, answer in row.items()
            )
        ):
            raise FoundryError("The Foundry bundle does not match this server.")
        for model in (CHAT, EMBED):
            client.pin(model, meta["models"][model])
        check_tour(examples[TOUR]["local"])
        return examples
    except (OSError, AttributeError, KeyError, TypeError, ValueError):
        raise FoundryError("No complete, benchmarked Foundry bundle is available.") from None
