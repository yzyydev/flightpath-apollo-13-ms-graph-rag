"""Model and vector-store adapters for Microsoft GraphRAG 3.3.

An offline completion emits only records present in its native context. No
completion can invent a mission fact, citation identifier or source quote.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict

from graphrag_llm.types import (
    LLMCompletionChunk,
    LLMEmbeddingResponse,
)
from graphrag_llm.utils import create_completion_response
from graphrag_vectors import VectorStoreDocument, VectorStoreSearchResult
from tokenizers import Tokenizer

from atlas.corpus import SPEAKERS
from atlas.embeddings import MODEL
from atlas.ranking import Archive, normalize, phrase, terms, top

VOICE_LABELS = {**SPEAKERS, "F": "Flight director", "SC": "Crew", "R": "Recovery"}


class TokenBudget:
    """Count WordPiece tokens without the 256-token limit used for embedding."""

    def __init__(self):
        self.codec = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
        self.codec.no_truncation()
        self.codec.no_padding()

    def encode(self, text):
        return self.codec.encode(text, add_special_tokens=False).ids

    def num_tokens(self, text):
        return len(self.encode(text))

    def decode(self, tokens):
        return self.codec.decode(tokens)


class Embedder:
    def __init__(self, encoder):
        self.encoder = encoder

    def embedding(self, *, input, **kwargs):
        return LLMEmbeddingResponse(
            object="list",
            model=self.encoder.model_name,
            data=[
                {"object": "embedding", "index": i, "embedding": self.encoder.vector(s).tolist()}
                for i, s in enumerate(input)
            ],
            usage={"total_tokens": 0, "prompt_tokens": 0},
        )


class Lookup:
    """Read-only in-memory similarity search over a few thousand vectors."""

    def __init__(self, model, kind):
        self.model = model
        self.kind = kind

    def similarity_search_by_text(self, text, text_embedder, k, **kwargs):
        rank = self.model.rank(text)
        scores = rank.units if self.kind == "units" else rank.nodes
        chosen = top(scores, k)
        if self.kind == "nodes":
            self.model.seeds.update(chosen)
        else:
            self.model.sources.update(chosen)
        return [
            VectorStoreSearchResult(
                document=VectorStoreDocument(id=key, vector=None), score=scores[key]
            )
            for key in chosen
        ]


def ids_from_context(context):
    """IDs in native tables, serialized community findings or map outputs."""
    edges = set(re.findall(r"(?m)^(R\d+)\|", context))
    edges.update(re.findall(r"\[(R\d+)\]", context))
    groups = {int(g) for g in re.findall(r"\[C(\d+)\]", context)}
    refs = set(re.findall(r"(?m)^([ABF]\d+)\|", context))
    return edges, groups, refs


async def stream_content(content):
    yield LLMCompletionChunk(
        id="extract",
        model="evidence-selector",
        created=0,
        object="chat.completion.chunk",
        choices=[{"index": 0, "delta": {"content": content}, "finish_reason": "stop"}],
    )


class BasicCompletion:
    """BasicSearch.search in 3.3 iterates the stream without first awaiting it."""

    def __init__(self, model):
        self.model = model

    async def completion_async(self, **params):
        async for part in await self.model.completion_async(**params):
            yield part


class EvidenceModel:
    """One query's extractive completion adapter and its inspectable trace."""

    def __init__(self, archive: Archive, question, tokenizer):
        self.archive = archive
        self.question = question
        self.tokenizer = tokenizer
        self.ranks = {}
        self.main = self.rank(question)
        self.seeds = set()
        self.edges = set()
        self.sources = set()
        self.groups = set()
        self.followups = []
        self.steps = []
        self.owners = defaultdict(set)
        for gid, group in archive.groups.items():
            if group["level"] == 0:
                for eid in group["highlights"]:
                    self.owners[eid].add(gid)

    def rank(self, text):
        if text not in self.ranks:
            self.ranks[text] = self.archive.rank(text)
        return self.ranks[text]

    def finding(self, key):
        return f"[{key}] {self.archive.edges[key]['description']}"

    def follow_up(self, key):
        e = self.archive.edges[key]
        a = self.archive.nodes[e["source"]]["name"]
        b = self.archive.nodes[e["target"]]["name"]
        if a.startswith("The "):
            a = "the " + a[4:]
        if b.startswith("The "):
            b = "the " + b[4:]
        return f"How are {a} and {b} connected?"

    def select(self, allowed, limit=3, *, diverse=False, scores=None):
        """Keep related findings, removing repetition from overlapping sources."""
        final = scores is None
        scores = scores or self.main.edges
        ids = top(scores, len(allowed), allowed)
        if not ids:
            return []
        best = scores[ids[0]]
        # A report may share only generic language with the question. Do
        # not force its least-bad finding into an answer when it has no
        # strong match. Leave the trace intact for the visitor to inspect.
        if final and best < max(0.35, 0.44 * max(self.main.edges.values())):
            return []
        chosen = []
        covered = set()
        while ids and len(chosen) < limit:

            def utility(key):
                similarity = max(
                    (
                        float(
                            self.archive.vectors["edges"][int(key[1:]) - 1]
                            @ self.archive.vectors["edges"][int(eid[1:]) - 1]
                        )
                        for eid in chosen
                    ),
                    default=0,
                )
                shared = len(covered & self.owners[key]) if diverse else 0
                return scores[key] - 0.22 * max(0, similarity) - 0.17 * shared

            key = max(ids, key=utility)
            ids.remove(key)
            if (
                final
                and key not in self.main.focused
                and self.main.focused
                and scores[key] < best * 0.68
            ):
                continue
            if final and not self.main.focused and chosen and scores[key] < best * 0.76:
                continue
            if chosen and scores[key] < max(0.36, best * 0.39):
                continue
            if any(
                set(self.archive.edges[key]["refs"]) == set(self.archive.edges[eid]["refs"])
                for eid in chosen
            ):
                continue
            chosen.append(key)
            covered.update(self.owners[key])
        return chosen

    def excerpt(self, refs):
        # Basic uses only the top-k original passages supplied by BasicSearch.
        # Rank a whole line or sentence within each passage for readability.
        words = self.main.terms - {"apollo", "13", "crew", "mission", "astronauts"}
        voices = self.main.speakers
        if voices:
            words = words - {
                "ask",
                "mention",
                "tell",
                "report",
                "say",
                "said",
                "flight",
                "director",
                "control",
            }
            for role in voices:
                words -= terms(VOICE_LABELS.get(role, role))
        candidates = []
        for key in top(self.main.units, len(refs), refs):
            unit = self.archive.units[key]
            if "rows" in unit:
                lines = [
                    (line, f"{stamp} · {VOICE_LABELS.get(role, role)}")
                    for stamp, role, line in unit["rows"]
                    if not voices or role in voices
                ]
            elif voices or self.main.quote:
                continue
            else:
                lines = [
                    (part.strip(), unit["section"])
                    for part in re.split(r"(?<=[.!?])\s+(?=[A-Z])|\n\n", unit["text"])
                ]
            for line, label in lines:
                if self.main.quote:
                    if not phrase(normalize(line), self.main.quote):
                        continue
                elif len(line) < 28 and not voices:
                    continue
                overlap = terms(line) & words
                if voices and words and not self.main.quote and not overlap:
                    continue
                strength = sum(1 / (1 + self.archive.frequency[w] / 100) for w in overlap)
                score = self.main.units[key] + 0.19 * strength - 0.0003 * max(0, len(line) - 230)
                candidates.append((score, key, label, line))
        blocks = []
        for _, key, label, line in sorted(candidates, reverse=True):
            if key in {b["refs"][0] for b in blocks}:
                continue
            if len(line) > 420 and not self.main.quote:
                line = line[:416].rsplit(" ", 1)[0] + "…"
            blocks.append({"text": line, "quote": label, "refs": [key]})
            if len(blocks) >= 2:
                break
        return blocks

    def render(self, eids):
        return json.dumps(
            [
                {
                    "text": self.archive.edges[k]["description"],
                    "edge": k,
                    "refs": self.archive.edges[k]["refs"],
                }
                for k in eids
            ]
        )

    def record(self, phase, context):
        edges, groups, refs = ids_from_context(context)
        edges &= self.archive.edges.keys()
        groups &= self.archive.groups.keys()
        refs &= self.archive.units.keys()
        self.edges.update(edges)
        self.groups.update(groups)
        self.sources.update(refs)
        self.steps.append(
            {
                "phase": phase,
                "relationships": len(edges),
                "reports": len(groups),
                "passages": len(refs),
                "edgeIds": top(self.main.edges, len(edges), edges),
                "groupIds": sorted(groups),
                "passageIds": top(self.main.units, len(refs), refs),
            }
        )
        return edges, refs

    async def completion_async(self, *, messages, stream=False, response_format=None, **kwargs):
        """Shape model output for each of the upstream query engines."""
        parsed = None
        if isinstance(messages, str):
            if response_format:
                # DRIFT primer with its own typed Pydantic response format.
                edges, _ = self.record("Primer", messages)
                choices = top(self.main.edges, 3, edges)
                self.followups = [self.follow_up(key) for key in choices]
                if hasattr(self.archive.encoder, "prefetch"):
                    self.archive.encoder.prefetch(self.followups)
                parsed = response_format(
                    intermediate_answer="\n".join(map(self.finding, choices)),
                    score=80,
                    follow_up_queries=self.followups,
                )
                content = parsed.model_dump_json()
            else:
                # HyDE expansion: use the names already matched by the question.
                # Ignore the random template selected by the library.
                names = [self.archive.nodes[k]["name"] for k in top(self.main.nodes, 4)]
                content = self.question + " " + " ".join(names)
                self.steps.append(
                    {"phase": "Expand query", "relationships": 0, "reports": 0, "passages": 0}
                )
        else:
            phase, _, context = messages[0]["content"].partition("\n")
            edges, refs = self.record(phase, context)
            spoken = self.main.quote or self.main.speakers
            if phase == "Passages" or (phase == "Neighborhood" and spoken):
                content = json.dumps(self.excerpt(refs))
            elif phase == "Synthesize" and spoken:
                content = json.dumps(self.excerpt(self.sources))
            elif phase == "Reduce reports" and spoken:
                # A topic match cannot establish who spoke the words.
                # Only quote a report if it reproduces the requested line.
                matching = {
                    key
                    for key in edges
                    if self.main.quote
                    and not self.main.speakers
                    and phrase(normalize(self.archive.edges[key]["description"]), self.main.quote)
                }
                content = self.render(self.select(matching, limit=1))
            elif phase == "Map reports":
                points = [
                    {
                        "description": self.finding(k),
                        "score": min(100, max(1, round(self.main.edges[k] * 60))),
                    }
                    for k in top(self.main.edges, 5, edges)
                ]
                content = json.dumps({"points": points})
            elif phase == "Follow up":
                query = messages[-1]["content"]
                self.steps[-1]["question"] = query
                rank = self.rank(query)
                scores = {k: (0.55 * self.main.edges[k] + 0.45 * rank.edges[k]) for k in edges}
                choices = self.select(edges, limit=4, scores=scores)
                content = json.dumps(
                    {
                        "response": "\n".join(map(self.finding, choices)),
                        "score": 70,
                        "follow_up_queries": [self.follow_up(k) for k in choices[1:]],
                    }
                )
            else:
                limit = 4 if phase in ("Reduce reports", "Synthesize") else 3
                if {"Mission overview", "Mission challenges", "Returning alive"} & set(
                    self.main.topics
                ):
                    limit = 4
                choices = self.select(edges, limit, diverse=phase == "Reduce reports")
                # Put strongly matched facets in the order of the underlying
                # process when the query maps cleanly to one topic.
                if len(self.main.topics) == 1:
                    tags = next(
                        links
                        for title, _, links in self.archive.topics
                        if title == self.main.topics[0]
                    )
                    related = [key for key in tags if key in edges]
                    if related and choices and choices[0] in tags:
                        choices = sorted(
                            choices, key=lambda k: tags.index(k) if k in tags else len(tags)
                        )
                # A relation question needs an ordered chain, and only if
                # every link survived the native context budget.
                if self.main.route and set(self.main.route) <= edges:
                    choices = self.main.route
                content = self.render(choices)
        if stream:
            return stream_content(content)
        response = create_completion_response(content)
        response.model = "evidence-selector"
        response.formatted_response = parsed
        return response
