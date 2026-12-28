"""Small, auditable hybrid index for the local extractive completion adapter."""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter, defaultdict, deque
from dataclasses import dataclass

import numpy as np

from atlas.corpus import DATA, PUBLIC, as_text, embedding_inputs, passages, table
from atlas.embeddings import Encoder
from atlas.scope import Limit, scope_limit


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


def requested_speakers(text: str) -> set[str]:
    """Constrain direct requests for a particular voice to transcript role codes."""
    speaker = re.search(
        r"(?:^|\b(?:what|when|where) )did (?:the )?([a-z ]{2,24}?) (?:say|ask|mention|tell|report)\b",
        text,
    )
    if not speaker:
        return set()
    name = speaker[1]
    for names, roles in [
        ({"houston", "capcom", "mission control"}, {"CC", "CAPCOM"}),
        ({"crew", "astronauts"}, {"CDR", "CMP", "LMP", "SC"}),
        ({"lovell", "jim lovell", "commander", "jim"}, {"CDR"}),
        ({"swigert", "jack swigert", "jack"}, {"CMP"}),
        ({"haise", "fred haise", "fred"}, {"LMP"}),
        ({"flight director"}, {"F", "FLIGHT"}),
    ]:
        if name in names:
            return roles
    return set()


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
    route: list[str]
    focused: set[str]
    quote: str
    speakers: set[str]
    original_words: str
    scope: Limit | None


class Archive:
    """Immutable data shared by requests. Scores and native search state stay per question."""

    def __init__(self, *, encoder=None, vectors_file=DATA / "vectors.npz"):
        graph = json.loads((PUBLIC / "graph.json").read_text(encoding="utf-8"))
        units = passages()
        self.graph = graph
        self.units = {u["id"]: u for u in units}
        self.texts = {u["id"]: as_text(u) for u in units}
        self.nodes = {n["id"]: n for n in graph["nodes"]}
        self.edges = {e["id"]: e for e in graph["edges"]}
        self.groups = {g["id"]: g for g in graph["groups"]}
        # A query encodes short strings. Parallelism is across methods and
        # visitors here. Extra ONNX threads spin while competing for the same
        # small CPU allocation. Bulk index builds retain their own thread pool.
        self.encoder = encoder if encoder is not None else Encoder(threads=1)
        self.vectors = {}
        with np.load(vectors_file, allow_pickle=False) as arrays:
            for name, texts in embedding_inputs(graph, units).items():
                digest = hashlib.sha256(json.dumps(texts).encode()).hexdigest()
                if digest != arrays[name + "_hash"].item():
                    raise RuntimeError(f"Stale {name} vectors. Rebuild the selected index.")
                rows = arrays[name].astype(np.float32)
                if rows.shape != (len(texts), self.encoder.dimensions) or not np.allclose(
                    np.linalg.norm(rows, axis=1), 1, atol=0.002
                ):
                    raise RuntimeError(f"Invalid {name} vectors for the selected encoder.")
                self.vectors[name] = rows
        self.topics = [
            (r["topic"], {normalize(t) for t in r["phrases"].split(",")}, r["links"].split())
            for r in table("topics")
        ]
        self.aliases = {
            key: {normalize(t) for t in [n["name"], *n["aliases"].split(",")]}
            for key, n in self.nodes.items()
        }
        # Surnames and common names such as "power" can be queried on
        # their own. Avoid generic flight and mission aliases for paths.
        for key in ["lovell", "swigert", "haise", "duke"]:
            self.aliases[key].add(self.nodes[key]["name"].split()[-1].lower())
        self.aliases["power"].add("power")
        self.neighbors = defaultdict(list)
        for key, edge in sorted(self.edges.items(), key=lambda item: -item[1]["weight"]):
            a, b = edge["source"], edge["target"]
            self.neighbors[a].append((b, key))
            self.neighbors[b].append((a, key))
        self.edge_terms = {
            k: terms(e["description"] + " " + e["relation"]) for k, e in self.edges.items()
        }
        # Rare technical vocabulary and concrete nouns deserve more weight
        # than words such as "crew". Include aliases for both endpoints.
        labels = {key: terms(" ".join(aliases)) for key, aliases in self.aliases.items()}
        self.link_terms = {
            k: self.edge_terms[k] | labels[e["source"]] | labels[e["target"]]
            for k, e in self.edges.items()
        }
        self.link_frequency = Counter(w for words in self.link_terms.values() for w in words)
        self.unit_terms = {k: terms(txt) for k, txt in self.texts.items()}
        self.frequency = Counter(w for words in self.unit_terms.values() for w in words)
        self.vocabulary = set.union(*self.edge_terms.values())

        self.known_terms = self.vocabulary | set(self.frequency)
        for _, aliases, _ in self.topics:
            for tag in aliases:
                self.known_terms.update(terms(tag))
        for aliases in self.aliases.values():
            for tag in aliases:
                self.known_terms.update(terms(tag))

    def resolve(self, text):
        """Longest distinct names first, so 'oxygen tank 2' is one entity."""
        hits = []
        for key, aliases in self.aliases.items():
            for label in aliases:
                if label in {"mission", "flight", "nasa", "rescue"}:
                    continue
                i = (" " + text + " ").find(" " + label + " ")
                if i != -1:
                    hits.append((i, i + len(label), key))
        matches = []
        for i, j, key in sorted(hits, key=lambda hit: hit[0] - hit[1]):
            if not any(i < end and start < j for start, end, _ in matches):
                matches.append((i, j, key))
        return list(dict.fromkeys(key for _, _, key in sorted(matches)))

    def route(self, start, end):
        """Mirror the map's shortest path, prioritizing heavier links on ties."""
        queue = deque([(start, [])])
        seen = {start}
        while queue:
            node, path = queue.popleft()
            if node == end:
                return path
            for other, key in self.neighbors[node]:
                if other not in seen:
                    seen.add(other)
                    queue.append((other, [*path, key]))
        return []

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
        names = self.resolve(text)
        trail = []
        if len(names) == 2 and re.search(
            r"\b(connect|connected|connection|relation|related|relationship|link|linked|path)\b",
            text,
        ):
            trail = self.route(*names)
        asks_when = bool(re.search(r"\b(when|time|hour|hours|how far into)\b", text))
        asks_cause = bool(re.search(r"\b(cause|caused|why|because|reason|ignite)\b", text))
        # A specific question about a named entity should outrank an incidental
        # mention of the crew, a failure, or the mission as a whole.
        query_is_name = re.sub(
            r"^(tell me about|explain|describe|what is|what was|who is|who was) (the )?", "", text
        )
        exact_name = next((k for k in names if query_is_name in self.aliases[k]), None)
        # A controlled vocabulary resolves abbreviations and engineering terms.
        # It boosts relevant *relationships*, never returns a stored answer.
        boosts = Counter()
        matched = []
        for title, aliases, links in self.topics:
            hits = sorted(tag for tag in aliases if phrase(text, tag))
            if title == "Accident timing" and asks_when and "accident" in names and not asks_cause:
                hits = ["accident time"]
            if not hits:
                continue
            strength = 1 if max(len(h.split()) for h in hits) > 1 else 0.83
            if (
                title == "Personnel"
                and useful - {"describe", "roster", "members"}
                and not re.search(
                    r"\b(who|names?|crew members|pilots?|commander|roles|onboard|aboard|how many|on board)\b",
                    text,
                )
            ):
                continue
            if title == "Personnel" and (
                words & {"replaced", "replace", "died", "die", "killed", "reported", "survived"}
                or "what did" in text
            ):
                continue
            if title == "Personnel" and not literal & {"lovell", "swigert", "haise"}:
                # The lead finding names all three roles. Without this preference
                # the word "flew" can favor a single pilot from the same passage
                # and the duplicate-source filter then drops the full roster.
                boosts[links[0]] += 0.45
            if title in {"Filter design", "Adapter supplies"} and not words.intersection(
                {"filter", "filters", "mailbox", "adapter", "co2", "canisters", "tape", "scrubber"}
            ):
                continue
            if title == "Adapter supplies":
                strength *= 1.5
            if title == "Module roles":
                if not (
                    {"aquarius", "odyssey"} <= literal
                    or words & {"modules", "spacecraft", "capsules"}
                ):
                    continue
                strength *= 1.8
            if title in {"Carbon dioxide limit", "Scrubber performance"}:
                # Oxygen, water and power have their own distinct limits. Keep
                # the operating rule separate from the observed drop in CO2.
                if not (
                    literal & {"co2", "filter", "mailbox"}
                    or words & {"filter", "scrubber", "scrubbers", "canisters"}
                ):
                    continue
                strength *= 1.65
            if title == "Ignition" and asks_when and not asks_cause:
                strength *= 0.28
            if title == "Mission overview" and "tell me about apollo 13" in hits and useful:
                continue
            if title == "Mission overview" and "what was apollo 13" in hits and useful:
                strength *= 0.18
            if title == "Survival outcome":
                strength *= 1.4
            if (
                title == "Recovery"
                and set(hits) <= {"safe", "alive"}
                and not re.search(
                    r"\b(crew|they|survive|astronauts|men|everyone|all three)\b", text
                )
            ):
                continue
            if (
                title == "Recovery"
                and "how long" in hits
                and useful - {"long", "last", "take", "duration", "days", "trip"}
            ):
                continue
            if (
                title == "Accident sequence"
                and hits == ["what happened"]
                and "what happened to apollo 13" in text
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
                "failures",
                "problem",
                "main",
                "emergency",
                "malfunction",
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
        for key in trail:
            boosts[key] += 1.4
        # Explicit quotations can identify a passage even when its vocabulary
        # has little in common with the wording of a reviewed statement.
        quote = ""
        original_words = ""
        quote_links = set()
        speakers = requested_speakers(text)
        quoted = re.search(r'["“]([^"“”]+)["”]', question)
        if quoted and re.search(r"\b(said|say|spoke|quote|speaker|words|line)\b", text):
            sought = normalize(quoted.group(1))
            if len(sought.split()) >= 2:
                # Preserve the constraint even when these words were never spoken.
                quote = sought
                original_words = quoted.group(1).strip()
                matching = {
                    uid
                    for uid, u in self.units.items()
                    if "rows" in u
                    and any(
                        (not speakers or role in speakers) and phrase(normalize(line), sought)
                        for _, role, line in u["rows"]
                    )
                }
                for key, e in self.edges.items():
                    if matching.intersection(e["refs"]):
                        boosts[key] += 1.8
                        quote_links.add(key)
        edges = {}
        for key, sim in zip(self.edges, self.similarities("edges", vector), strict=True):
            e = self.edges[key]
            hits = len(useful & self.edge_terms[key]) / max(len(useful), 1)
            exact = len({e["source"], e["target"]} & literal)
            named = exact_name in (e["source"], e["target"])
            rare = sum(
                1 / (1 + self.link_frequency[word] / 6) for word in useful & self.link_terms[key]
            )
            edges[key] = (
                float(sim)
                + 0.22 * hits
                + 0.14 * exact
                + boosts[key]
                + 0.48 * named
                + 0.31 * min(1.7, rare)
            )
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
            boosts or literal or (useful & self.vocabulary and max(edges.values()) > 0.43)
        )
        if quote:
            graph_match = bool(quote_links)
        overlap = any(self.frequency[w] for w in useful)
        passage_hits = [useful & self.unit_terms[k] for k in top(units, 8)]
        supported = graph_match or (
            overlap
            and raw.max() > 0.30
            and any(len(hit) >= min(2, len(useful)) for hit in passage_hits)
        )
        if useful and not overlap and not matched and not (literal - {"apollo"}):
            supported = False
        novel = (
            useful
            - self.known_terms
            - {
                "related",
                "describe",
                "summarise",
                "names",
                "relationship",
                "connection",
                "connect",
                "link",
                "connections",
                "part",
            }
        )
        proper = {w.lower() for w in re.findall(r"(?<=\s)[A-Z][A-Za-z]{2,}", question)}
        if novel & proper or (len(novel) >= 2 and not matched and not trail):
            supported = False
        # A request to identify exact words is distinct from asking us to
        # establish the facts in the quotation. It must still match a line.
        scope = None if quote else scope_limit(text, words, names)
        if scope or (not words and not matched and not quote):
            supported = False
        return Ranking(
            nodes,
            edges,
            units,
            matched,
            bool(supported),
            bool(graph_match),
            words,
            trail,
            set(boosts),
            quote,
            speakers,
            original_words,
            scope,
        )
