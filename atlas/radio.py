"""Rebuild Microsoft Basic search context as of a flight transcript timestamp."""

from dataclasses import dataclass

import numpy as np
from graphrag.data_model.text_unit import TextUnit
from graphrag.query.structured_search.basic_search.basic_context import BasicSearchContext
from graphrag_vectors import VectorStoreDocument, VectorStoreSearchResult

from atlas.corpus import as_text


def elapsed(stamp: str) -> int:
    # Preserve the three nonstandard stamps verbatim in the transcript. Interpret
    # their fields arithmetically here, just as the browser does in seconds().
    hours, minutes, seconds = map(int, stamp.split(":"))
    return 3600 * hours + 60 * minutes + seconds


@dataclass(frozen=True)
class Segment:
    unit: TextUnit
    rows: list
    vector: np.ndarray
    times: tuple[int, ...]
    first: int
    last: int


def text_unit(uid: str, text: str):
    # No links to a post-flight entity, claim or report enter this context.
    return TextUnit(id=uid, short_id=uid, document_id=uid[0], text=text)


class RadioLookup:
    """A request-local vector store containing only the allowed text."""

    def __init__(self, segments):
        self.segments = segments
        self.scores = {}

    def similarity_search_by_text(self, text, text_embedder, k, **kwargs):
        query = np.asarray(text_embedder(text), dtype=np.float32)
        matrix = np.stack([s.vector for s in self.segments])
        scores = np.einsum("ij,j->i", matrix, query)
        # Embeddings are already unit length. Keep source order for ties.
        for i in np.argsort(-scores, kind="stable")[:k]:
            self.scores[self.segments[i].unit.id] = float(scores[i])
        return [
            VectorStoreSearchResult(document=VectorStoreDocument(id=uid, vector=None), score=score)
            for uid, score in self.scores.items()
        ]


class RadioIndex:
    def __init__(self, search):
        self.embedder = search.embedder
        self.tokenizer = search.tokenizer
        self.segments = []
        a = search.archive
        for i, (uid, passage) in enumerate(a.units.items()):
            if "rows" not in passage:
                continue
            rows = passage["rows"]
            times = tuple(elapsed(row[0]) for row in rows)
            self.segments.append(
                Segment(
                    text_unit(uid, a.texts[uid]),
                    rows,
                    a.vectors["units"][i],
                    times,
                    min(times),
                    max(times),
                )
            )

    def window(self, until, channel):
        """Trim by individual call start times before computing similarities.

        Flight director lines sometimes appear out of order. Neither a passage's
        first row nor a contiguous prefix reliably represents a time window.
        """
        segments = []
        clipped = excluded = 0
        for s in self.segments:
            if s.first > until or (channel != "both" and s.unit.document_id != channel):
                continue
            if s.last <= until:
                segments.append(s)
                continue
            clipped += 1
            keep = [(t, r) for t, r in zip(s.times, s.rows, strict=True) if t <= until]
            rows = [r for t, r in keep]
            times = tuple(t for t, r in keep)
            excluded += len(s.rows) - len(rows)
            text = as_text({"rows": rows})
            vector = self.embedder.encoder.vector(text)
            segments.append(
                Segment(text_unit(s.unit.id, text), rows, vector, times, min(times), max(times))
            )
        return segments, clipped, excluded

    def retrieve(self, question: str, until: int, channel: str = "both"):
        segments, clipped, excluded = self.window(until, channel)
        results = []
        if segments:
            store = RadioLookup(segments)
            builder = BasicSearchContext(
                text_embedder=self.embedder,
                text_unit_embeddings=store,
                text_units=[s.unit for s in segments],
                tokenizer=self.tokenizer,
            )
            context = builder.build_context(query=question, k=3)
            # Basic returns its table in input order. Show only records the
            # context actually contains, ordered by their similarity scores.
            selected = context.context_records["sources"].set_index("id")["text"].to_dict()
            by_id = {s.unit.id: s for s in segments}
            for uid, score in store.scores.items():
                if uid in selected and selected[uid] == by_id[uid].unit.text:
                    results.append({"id": uid, "score": score, "rows": by_id[uid].rows})
        return {
            "question": question,
            "until": until,
            "channel": channel,
            "calls": sum(len(s.rows) for s in segments),
            "passages": len(segments),
            "clipped": clipped,
            "excluded": excluded,
            "results": results,
        }
