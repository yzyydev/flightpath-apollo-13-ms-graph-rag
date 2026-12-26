"""Small, auditable hybrid index for the local extractive completion adapter."""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from dataclasses import dataclass

import numpy as np

from atlas.corpus import DATA, PUBLIC, as_text, embedding_inputs, passages, table
from atlas.embeddings import Encoder


def normalize(text):
    text = text.lower().replace("₂", "2").replace("co 2", "co2")
    return " ".join(re.findall(r"[a-z0-9]+", text))


STOP = {
    "i",
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "about",
    "be",
    "been",
    "by",
    "can",
    "could",
    "did",
    "do",
    "does",
    "during",
    "explain",
    "find",
    "for",
    "from",
    "get",
    "give",
    "go",
    "had",
    "happen",
    "happened",
    "has",
    "have",
    "help",
    "how",
    "in",
    "into",
    "is",
    "it",
    "its",
    "me",
    "of",
    "on",
    "one",
    "or",
    "please",
    "say",
    "see",
    "show",
    "tell",
    "that",
    "the",
    "their",
    "them",
    "then",
    "there",
    "they",
    "this",
    "to",
    "up",
    "use",
    "used",
    "us",
    "was",
    "were",
    "what",
    "when",
    "where",
    "which",
    "who",
    "why",
    "will",
    "with",
    "would",
    "you",
    "your",
    "s",
    "t",
    "we",
    "any",
    "anything",
    "story",
    "information",
    "details",
}


def terms(text):
    return {w for w in normalize(text).split() if w not in STOP and (len(w) > 1 or w.isdigit())}


def phrase(text, term):
    return " " + term + " " in " " + text + " "


def top(scores, limit, allowed=None):
    ranked = sorted(
        (key for key in scores if allowed is None or key in allowed), key=scores.get, reverse=True
    )
    return ranked[:limit]


@dataclass
class Ranking:
    nodes: dict
    edges: dict
    units: dict
    topics: list[str]
    supported: bool
    graph_match: bool
    terms: set[str]


class Archive:
    """Immutable data shared by requests. Scores and native search state stay per question."""

    def __init__(self):
        graph = json.loads((PUBLIC / "graph.json").read_text(encoding="utf-8"))
        units = passages()
        self.graph = graph
        self.units = {u["id"]: u for u in units}
        self.texts = {u["id"]: as_text(u) for u in units}
        self.nodes = {n["id"]: n for n in graph["nodes"]}
        self.edges = {e["id"]: e for e in graph["edges"]}
        self.groups = {g["id"]: g for g in graph["groups"]}
        self.encoder = Encoder()
        self.vectors = {}
        with np.load(DATA / "vectors.npz", allow_pickle=False) as arrays:
            for name, texts in embedding_inputs(graph, units).items():
                digest = hashlib.sha256(json.dumps(texts).encode()).hexdigest()
                if digest != arrays[name + "_hash"].item():
                    raise RuntimeError(f"Stale {name} vectors. Run python -m atlas.index.")
                self.vectors[name] = arrays[name].astype(np.float32)
        self.topics = [
            (r["topic"], {normalize(t) for t in r["phrases"].split(",")}, r["links"].split())
            for r in table("topics")
        ]
        self.aliases = {
            key: {normalize(t) for t in [n["name"], *n["aliases"].split(",")]}
            for key, n in self.nodes.items()
        }
        self.edge_terms = {
            k: terms(e["description"] + " " + e["relation"]) for k, e in self.edges.items()
        }
        self.unit_terms = {k: terms(txt) for k, txt in self.texts.items()}
        self.frequency = Counter(w for words in self.unit_terms.values() for w in words)
        self.vocabulary = set.union(*self.edge_terms.values())

    def similarities(self, kind, vector):
        # BLAS thread startup costs more than these small matrix products.
        return np.einsum("ij,j->i", self.vectors[kind], vector)

    def rank(self, question):
        text = normalize(question)
        vector = self.encoder.vector(question)
        words = terms(text)
        useful = words - {
            "apollo",
            "13",
            "mission",
            "crew",
            "astronauts",
            "astronaut",
            "flight",
            "space",
            "nasa",
        }
        literal = {
            key for key, labels in self.aliases.items() if any(phrase(text, tag) for tag in labels)
        }
        if "apollo" in literal and useful:
            literal.remove("apollo")
        # A controlled vocabulary resolves abbreviations and engineering terms.
        # It boosts relevant *relationships*, never returns a stored answer.
        boosts = Counter()
        matched = []
        for title, aliases, links in self.topics:
            hits = [tag for tag in aliases if phrase(text, tag)]
            if not hits:
                continue
            strength = 1 if max(len(h.split()) for h in hits) > 1 else 0.83
            if title == "Personnel" and not re.search(
                r"\b(who|names?|crew members|pilots|commander)\b", text
            ):
                continue
            if (
                title == "Recovery"
                and "how long" in hits
                and useful - {"long", "last", "take", "duration", "days", "trip"}
            ):
                continue
            if title == "Accident sequence" and useful - {
                "wrong",
                "went",
                "accident",
                "disaster",
                "bang",
                "blast",
                "failed",
            }:
                strength *= 0.28
            if (
                title == "Ignition"
                and not (set(hits) - {"cause", "caused", "root cause"})
                and not words.intersection(
                    {
                        "tank",
                        "explosion",
                        "explode",
                        "problem",
                        "accident",
                        "disaster",
                        "failure",
                        "fire",
                        "emergency",
                    }
                )
            ):
                continue
            if title == "Returning alive" and words & {
                "tape",
                "mailbox",
                "co2",
                "water",
                "suit",
                "filters",
                "filter",
            }:
                continue
            matched.append(title)
            for i, key in enumerate(links):
                boosts[key] += strength * (0.93 - 0.105 * i)
        edges = {}
        for key, sim in zip(self.edges, self.similarities("edges", vector), strict=True):
            e = self.edges[key]
            hits = len(useful & self.edge_terms[key]) / max(len(useful), 1)
            exact = len({e["source"], e["target"]} & literal)
            edges[key] = float(sim) + 0.22 * hits + 0.14 * exact + boosts[key]
        nodes = {}
        for key, sim in zip(self.nodes, self.similarities("nodes", vector), strict=True):
            nodes[key] = float(sim) * 0.57 + 0.32 * (key in literal)
        for key, e in self.edges.items():
            for node in [e["source"], e["target"]]:
                # Incident edges promote entities even when their names are
                # absent from a visitor's question.
                nodes[node] = max(nodes[node], 0.8 * edges[key] + 0.14 * (node in literal))
        raw = self.similarities("units", vector)
        units = {k: float(v) for k, v in zip(self.units, raw, strict=True)}
        graph_match = bool(
            matched or literal or (useful & self.vocabulary and max(edges.values()) > 0.43)
        )
        overlap = any(self.frequency[w] for w in useful)
        passage_hits = [useful & self.unit_terms[k] for k in top(units, 8)]
        supported = graph_match or (
            overlap
            and raw.max() > 0.30
            and any(len(hit) >= min(2, len(useful)) for hit in passage_hits)
        )
        if useful and not overlap and not matched and not (literal - {"apollo"}):
            supported = False
        # A question about another destination must not be satisfied by
        # superficial overlap with "crew", "flight" or "land".
        if words & {"mars", "jupiter", "pluto", "venus", "neptune", "mercury", "exoplanet"}:
            supported = False
        if not words:
            supported = False
        return Ranking(nodes, edges, units, matched, bool(supported), bool(graph_match), words)
