"""Server-side Microsoft Foundry Models client with strict deployment checks."""

from __future__ import annotations

import json
import os
import re
import threading
import time
from collections import Counter, deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import TypeVar

import httpx
import numpy as np
from pydantic import BaseModel, ValidationError

CHAT = "gpt-6.1-luna"
EMBED = "text-embedding-3-large"
DIMENSIONS = 3072
T = TypeVar("T", bound=BaseModel)
_RESOURCE = re.compile(
    r"https://([a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.services\.ai\.azure\.com)"
    r"(?:/models|/openai/v1|/api/projects/[A-Za-z0-9_-]+)?/?"
)
_DEPLOYMENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,126}")


class FoundryError(RuntimeError):
    """Only safe, local diagnostics. Provider bodies may echo input or credentials."""


@dataclass(frozen=True, repr=False)
class Settings:
    endpoint: str
    chat: str
    embedding: str
    key: str = field(repr=False)

    def __post_init__(self):
        if not _RESOURCE.fullmatch(self.endpoint):
            raise FoundryError("Expected an HTTPS Microsoft Foundry resource or project endpoint.")
        if not all(_DEPLOYMENT.fullmatch(d) for d in (self.chat, self.embedding)):
            raise FoundryError("Set both Foundry deployment names.")
        if self.chat == self.embedding:
            raise FoundryError("The two deployment names must be distinct.")
        if not re.fullmatch(r"[!-~]{12,2048}", self.key):
            raise FoundryError("Missing or invalid Foundry key.")

    @property
    def base_url(self):
        # Resource keys authenticate Foundry Models at the resource, even when
        # the URL pasted from the Foundry portal is a project or /models URL.
        host = _RESOURCE.fullmatch(self.endpoint).group(1)
        return f"https://{host}/openai/v1/"

    @classmethod
    def from_env(cls):
        key = os.environ.get("FOUNDRY_API_KEY", "")
        path = os.environ.get("FOUNDRY_API_KEY_FILE")
        if path:
            if key:
                raise FoundryError("Set only one source for the Foundry key.")
            try:
                key = Path(path).read_text(encoding="utf-8").strip()
            except (OSError, UnicodeError):
                raise FoundryError("Could not read the Foundry key file.") from None
        return cls(
            os.environ.get("FOUNDRY_ENDPOINT", "").strip(),
            os.environ.get("FOUNDRY_CHAT_DEPLOYMENT", "").strip(),
            os.environ.get("FOUNDRY_EMBEDDING_DEPLOYMENT", "").strip(),
            key,
        )


def check_model(actual: object, expected: str) -> str:
    """Distinguish a deployment alias from the model reported by the service."""
    if not isinstance(actual, str) or not re.fullmatch(
        re.escape(expected) + r"(?:-\d{4}-\d{2}-\d{2})?", actual
    ):
        raise FoundryError(f"Foundry did not confirm {expected}. Check the deployed model version.")
    return actual


class Client:
    """Shared bounded HTTP pool. No SDK discovery, implicit retries or endpoint fallback."""

    def __init__(self, settings: Settings, *, transport=None, offline_job=False, per_minute=None):
        self.settings = settings
        self.live = transport is None
        self._http = httpx.Client(
            base_url=settings.base_url,
            headers={"Authorization": f"Bearer {settings.key}"},
            transport=transport,
            follow_redirects=False,
            limits=httpx.Limits(max_connections=8, max_keepalive_connections=6),
            timeout=httpx.Timeout(45 if offline_job else 8, connect=4, pool=2),
        )
        self._offline_job = offline_job
        self._lock = threading.Lock()
        self._totals = Counter()
        self._models = {}
        self._per_minute = per_minute
        self._recent = deque()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        self._http.close()

    def stats(self):
        with self._lock:
            return {**self._totals, "models": dict(self._models)}

    def usage_since(self, snapshot):
        """Only billable work in the measurement window, excluding the preflight probe."""
        with self._lock:
            return {
                key: value - snapshot.get(key, 0)
                for key, value in self._totals.items()
                if value > snapshot.get(key, 0)
            }

    def pin(self, expected, model):
        revision = check_model(model, expected)
        with self._lock:
            if self._models.setdefault(expected, revision) != revision:
                raise FoundryError(f"Unexpected Foundry model revision for {expected}.")

    def _post(self, path, body, expected):
        for attempt in range(3 if self._offline_job else 1):
            with self._lock:
                if self._per_minute is not None:
                    now = time.monotonic()
                    while self._recent and self._recent[0] <= now - 60:
                        self._recent.popleft()
                    if len(self._recent) >= self._per_minute:
                        raise FoundryError("Foundry request limit reached.")
                    self._recent.append(now)
                self._totals[path] += 1
            try:
                response = self._http.post(path, json=body)
            except httpx.HTTPError:
                raise FoundryError(f"Could not reach Foundry {path}.") from None
            if response.status_code == 200:
                break
            code = response.status_code
            if code in {429, 502, 503, 504} and self._offline_job and attempt < 2:
                retry = response.headers.get("retry-after", str(2**attempt))
                if retry.isdecimal() and len(retry) <= 3 and int(retry) <= 90:
                    time.sleep(int(retry))
                    continue
            raise FoundryError(f"Foundry {path} returned HTTP {code}.")
        try:
            data = response.json()
        except (UnicodeError, ValueError):
            raise FoundryError(f"Malformed Foundry {path} response.") from None
        if not isinstance(data, dict):
            raise FoundryError(f"Invalid Foundry {path} response.")
        self.pin(expected, data.get("model"))
        usage = data.get("usage")
        with self._lock:
            if isinstance(usage, dict):
                for key in ("prompt_tokens", "completion_tokens", "total_tokens"):
                    value = usage.get(key)
                    if type(value) is int and value >= 0:
                        self._totals[path + "_" + key] += value
        return data

    def embed(self, texts: list[str]) -> np.ndarray:
        if not 1 <= len(texts) <= 64 or any(not t.strip() or len(t.encode()) > 8191 for t in texts):
            raise ValueError("Invalid embedding batch.")
        data = self._post(
            "embeddings",
            {
                "model": self.settings.embedding,
                "input": texts,
                "encoding_format": "float",
                "dimensions": DIMENSIONS,
            },
            EMBED,
        )
        rows = data.get("data")
        if not isinstance(rows, list) or len(rows) != len(texts):
            raise FoundryError("Incomplete embedding batch.")
        matrix = np.empty((len(texts), DIMENSIONS), np.float32)
        positions = set(range(len(texts)))
        for row in rows:
            i = row.get("index") if isinstance(row, dict) else None
            if type(i) is not int or i not in positions:
                raise FoundryError("Unrecognized or duplicate embedding index.")
            positions.remove(i)
            vector = row.get("embedding")
            if (
                not isinstance(vector, list)
                or len(vector) != DIMENSIONS
                or not all(type(x) in (float, int) for x in vector)
            ):
                raise FoundryError("Invalid embedding shape or type.")
            try:
                matrix[i] = vector
            except (OverflowError, ValueError):
                raise FoundryError("Invalid embedding value.") from None
        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        if not np.isfinite(norms).all() or np.any(norms <= 1e-8):
            raise FoundryError("Invalid embedding norm.")
        return matrix / norms

    def chat(self, messages, schema=None, max_tokens=1024):
        payload = {
            "model": self.settings.chat,
            "messages": messages,
            "max_completion_tokens": max_tokens,
            "store": False,
        }
        if schema:
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": schema["title"],
                    "strict": True,
                    "schema": schema,
                },
            }
        data = self._post("chat/completions", payload, CHAT)
        try:
            (choice,) = data["choices"]
            message = choice["message"]
            if choice["finish_reason"] != "stop" or message.get("refusal"):
                raise FoundryError("Foundry declined or truncated the answer.")
            content = message["content"]
            if not isinstance(content, str) or not content.strip():
                raise FoundryError("Empty Foundry completion.")
            return content, data.get("usage", {})
        except (AttributeError, IndexError, KeyError, TypeError, ValidationError, ValueError):
            raise FoundryError("Invalid completion from Foundry.") from None

    def generate(self, instruction: str, inputs: dict, schema: type[T], *, max_tokens=1024) -> T:
        content, _ = self.chat(
            [
                {"role": "system", "content": instruction},
                {"role": "user", "content": json.dumps(inputs, ensure_ascii=False)},
            ],
            schema.model_json_schema(),
            max_tokens,
        )
        try:
            return schema.model_validate_json(content, strict=True)
        except ValidationError:
            raise FoundryError("Invalid structured response from Foundry.") from None
