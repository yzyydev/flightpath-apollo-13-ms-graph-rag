"""Private, temporary llama.cpp processes for the model lab and benchmarks."""

from __future__ import annotations

import hashlib
import io
import json
import os
import secrets
import shutil
import socket
import subprocess
import tarfile
import time
from contextlib import contextmanager
from http.client import HTTPConnection
from pathlib import Path
from urllib.request import urlopen

from atlas.corpus import ROOT

NAME = "Qwen3-0.6B-Q4_K_M"
DRAFT_MODEL = "LFM2.5-230M"
DIGEST = "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a"
WEIGHTS = ROOT / "artifacts" / f"{NAME}.gguf"
# The Unsloth GGUF is split into five npm data archives. Verify all bytes, never
# install or execute code from a mirror, and retain its license and notice.
PARTS = [
    "79cdb8b5a9289d809a115dbb7438b99323b958a143a594a85c1f503c78366995",
    "ae1fe1632f35dfd5f6faacf260ec8b970bfbec6c86224d7d992270ed05faeaf9",
    "54f4278690385e5727083e2785b0a48fb586c1c7da73443dee2fd433e6485284",
    "275e558514f9760af4d5c3d6aba695387d4a9b2bec2c241e31bd861a8c288b0d",
    "4797e05d23ab6796132b092f6c16fad8bd8184340cb3b159f7cfffefd814a7c9",
]


def verify(path: Path):
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != DIGEST:
            raise ValueError(f"{path} does not match the pinned Qwen3 model.")


def prepare():
    if WEIGHTS.is_file():
        verify(WEIGHTS)
        return
    WEIGHTS.parent.mkdir(parents=True, exist_ok=True)
    pending = WEIGHTS.with_suffix(".partial")
    with pending.open("wb") as file:
        for i, digest in enumerate(PARTS, 1):
            print(f"Downloading Qwen3 weights ({i}/{len(PARTS)})…", flush=True)
            pkg = f"tripilot-model-qwen-part-{i}"
            url = f"https://registry.npmjs.org/{pkg}/-/{pkg}-0.1.0-alpha.1.tgz"
            with urlopen(url, timeout=120) as response:
                raw = response.read(85_000_000)
            with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:

                def contents(name: str, limit: int) -> bytes:
                    entry = archive.getmember("package/" + name)
                    if not entry.isfile() or not 0 < entry.size <= limit:
                        raise ValueError(f"Unexpected {name} in model package.")
                    source = archive.extractfile(entry)
                    if not source:
                        raise ValueError(f"Missing file {name}")
                    return source.read(limit)

                data = contents("artifacts/weights.part", 80_000_000)
                if hashlib.sha256(data).hexdigest() != digest:
                    raise ValueError(f"Qwen model part {i} checksum mismatch.")
                if i == 1:
                    for name in ("NOTICE", "LICENSE"):
                        WEIGHTS.with_suffix("." + name).write_bytes(contents(name, 40_000))
                file.write(data)
    verify(pending)
    pending.replace(WEIGHTS)


class Llama:
    def __init__(self, port: int, token: str, model: str = NAME):
        self.port = port
        self.token = token
        self.model = model

    def request(self, route: str, body=None):
        # This connection never consults proxy settings or follows redirects.
        http = HTTPConnection("127.0.0.1", self.port, timeout=180)
        try:
            http.request(
                "POST" if body is not None else "GET",
                route,
                json.dumps(body) if body is not None else None,
                {"Content-Type": "application/json", "Authorization": "Bearer " + self.token},
            )
            response = http.getresponse()
            text = response.read().decode()
            if response.status != 200:
                raise RuntimeError(f"llama-server {route} ({response.status}) {text[:300]}")
            return json.loads(text)
        finally:
            http.close()

    def generate(
        self,
        messages,
        schema=None,
        max_tokens=512,
        *,
        reasoning_budget=None,
        temperature=0,
        seed=13,
        top_k=None,
        top_p=None,
        min_p=None,
        repeat_penalty=None,
        choices=None,
    ):
        """Return the full response, including stop reason and llama.cpp timings."""
        args = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "seed": seed,
            "max_tokens": max_tokens,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        for key, value in (
            ("top_k", top_k),
            ("top_p", top_p),
            ("min_p", min_p),
            ("repeat_penalty", repeat_penalty),
        ):
            if value is not None:
                args[key] = value
        if choices is not None:
            if (
                schema is not None
                or not choices
                or any(
                    not isinstance(label, str) or len(label) != 1 or not "A" <= label <= "Z"
                    for label in choices
                )
            ):
                raise ValueError("Expected single uppercase choice labels and no other schema.")
            args["grammar"] = "root ::= " + " | ".join(json.dumps(label) for label in choices)
        if reasoning_budget is not None:
            args["chat_template_kwargs"]["enable_thinking"] = True
            args["reasoning_budget_tokens"] = reasoning_budget
        if schema:
            args["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "result", "strict": True, "schema": schema},
            }
        return self.request("/v1/chat/completions", args)

    def chat(self, messages, schema=None, max_tokens=512):
        result = self.generate(messages, schema, max_tokens)
        choice = result["choices"][0]
        if choice["finish_reason"] == "length":
            raise ValueError("A local generation exceeded its token limit. Inspect the model log.")
        return choice["message"]["content"].strip(), result["usage"]


@contextmanager
def serve(log: Path):
    with launch(log) as (server, _):
        yield server


@contextmanager
def serve_drafts(log: Path):
    """Only the opt-in source checkout includes the pinned GGUF downloader."""
    from scripts.slm.download import download

    with launch(log, download(DRAFT_MODEL), context=2048, threads=1) as (server, _):
        yield server


@contextmanager
def launch(log: Path, weights: Path | None = None, *, threads=3, context=8192, options=()):
    """Run the pinned lab model or a benchmark's pre-verified GGUF on loopback."""
    binary = shutil.which("llama-server")
    if not binary:
        raise RuntimeError(
            "Install llama.cpp and put llama-server on PATH for the optional model run. "
            "See docs/standard.md."
        )
    if weights is None:
        prepare()
        weights = WEIGHTS
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = Llama(port, secrets.token_urlsafe(24), weights.stem)
    args = [
        binary,
        "--model",
        str(weights),
        "--alias",
        server.model,
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--no-webui",
        "--reasoning",
        "off",
        "--parallel",
        "1",
        "--threads",
        str(threads),
        "--ctx-size",
        str(context),
        "--n-gpu-layers",
        "0",
        *options,
    ]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("LLAMA_ARG_", "FOUNDRY_"))}
    env["LLAMA_API_KEY"] = server.token
    with log.open("w", encoding="utf-8") as file:
        process = subprocess.Popen(
            args, stdin=subprocess.DEVNULL, stdout=file, stderr=file, env=env
        )
        try:
            deadline = time.monotonic() + 90
            while process.poll() is None and time.monotonic() < deadline:
                try:
                    if server.request("/health").get("status") == "ok":
                        break
                except (OSError, RuntimeError):
                    pass
                time.sleep(0.05)
            else:
                raise RuntimeError(f"The local model failed to start. See {log}.")
            yield server, process
        finally:
            if process.poll() is None:
                process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
