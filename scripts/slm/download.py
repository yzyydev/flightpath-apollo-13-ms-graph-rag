"""Fetch only the requested public GGUFs after reviewing their model licenses."""

import argparse
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import quote
from urllib.request import urlopen

from atlas import llama
from atlas.corpus import ROOT

MODELS = json.loads(Path(__file__).with_name("models.json").read_text(encoding="utf-8"))
WEIGHTS_DIR = ROOT / "artifacts"


def verify(path, name):
    pin = MODELS[name]
    with path.open("rb") as stream:
        if (
            path.stat().st_size != pin["bytes"]
            or hashlib.file_digest(stream, "sha256").hexdigest() != pin["sha256"]
        ):
            raise ValueError(f"{name} checksum mismatch")


def source(name):
    """Match by digest since file names can differ across model repositories."""
    pin = MODELS[name]
    repo = f"LiquidAI/{name}-GGUF"
    revision = pin["revision"]
    url = f"https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true"
    with urlopen(url, timeout=30) as response:
        meta = json.load(response)
    if meta["sha"] == revision:
        for entry in meta["siblings"]:
            path = entry["rfilename"]
            if path.endswith(".gguf") and (entry.get("lfs") or {}).get("sha256") == pin["sha256"]:
                return f"https://huggingface.co/{repo}/resolve/{revision}/{quote(path)}"
    raise ValueError(f"No matching public GGUF at the pinned revision of {repo}")


def download(name):
    target = WEIGHTS_DIR / f"{name}-Q4_K_M.gguf"
    if target == llama.WEIGHTS:
        llama.prepare()
    if target.exists():
        verify(target, name)
        return target
    url = source(name)
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as file:
        pending = Path(file.name)
        try:
            with urlopen(url, timeout=120) as response:
                while chunk := response.read(1024 * 1024):
                    if file.tell() + len(chunk) > MODELS[name]["bytes"]:
                        raise ValueError(f"Unexpected size for {name}")
                    file.write(chunk)
            file.flush()
            verify(pending, name)
            target.hardlink_to(pending)
        finally:
            pending.unlink(missing_ok=True)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", nargs="+", choices=list(MODELS))
    for model in parser.parse_args().models:
        print(download(model), flush=True)
