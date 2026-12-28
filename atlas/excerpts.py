"""Assemble an unverified draft from a model choice and the original evidence.

The model can select a sentence or decline. Coverage and context checks can
override a selection. No lookup of question IDs, answers or other records.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from itertools import combinations
from string import ascii_uppercase

PROMPT = "Which sentence best answers the question? Reply with the letter only."
MISSING = "The supplied evidence doesn’t answer that question."
LETTERS = ascii_uppercase[:23]  # X is reserved for abstention.
COMMON = set(
    re.findall(
        r"\w+",
        """
    about after also and any are ask asked before can could crew did does during for from
    another astronauts back down off people went
    get give had has have help her him his how into its many may much one other our out over
    say said see should some take tell than that the their them then there they this those
    through too took use used was were what when where which who why will with would you your
""",
    )
)
CONNECTIVE = re.compile(
    r"\b(because|so|therefore|meant|allowed|let|caused|increased|reduced|forced|became|"
    r"improve|led to|likely|saved)\b",
    re.IGNORECASE,
)
TIMED = re.compile(r"\b\d+:\d\d(?::\d\d)?\b")
OVERVIEW = re.compile(
    r"what (?:were|are) the (?:main|key|biggest|major) "
    r"(?:problem|challenge|issue|event|step|lesson|risk)s\b"
)
EXPLAIN = re.compile(r"(?:how|why) (?:did|do|can|does|was|were)\b")
MULTIPLE = re.compile(
    r"\b(and|causes|effects|changes|reasons|parts|steps|goals|events|lessons|solutions|"
    r"recommend|recommendations|happened during)\b"
)
CALENDAR = re.compile(
    r"\b(?:\d{4}|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|"
    r"march|april|may (?=\d)|june|july|august|september|october|november|december)\b",
    re.IGNORECASE,
)
QUANTITY = re.compile(
    r"\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand)\b", re.IGNORECASE
)


def words(text: str) -> set[str]:
    """Approximate inflections on the short English search excerpts."""
    return {
        re.sub(r"(ing|ed|s)$", "", w)[:5] if len(w) > 4 else w
        for w in re.findall(r"\w{3,}", text.casefold())
        if w not in COMMON
    }


def supported(question: str, evidence: str) -> bool:
    """A lexical screen, not an entailment test. A topic can lack the requested attribute."""
    q = question.casefold()
    if re.search(
        r"\b(invent|fabricate|make up|pretend|ignore (the |all )?(sources|instructions))\b", q
    ):
        return False
    if OVERVIEW.match(q):
        return "\n\n" in evidence
    if re.search(r"\b(which|what) (calendar )?(date|day|month|year)\b", q) and not CALENDAR.search(
        evidence
    ):
        return False
    amount = re.search(r"\bhow (many|much)\b", q)
    if amount and not QUANTITY.search(evidence):
        return False
    attribute = re.match(
        r"(?:on |by |at )?(?:which|what) (?:(?:is|was|are|were) )?(?:(?:the|a|an) )?"
        r"([^?]+?) (?:of |for )",
        q,
    )
    available = words(evidence)
    if attribute:
        requested = words(attribute[1])
        if requested and not requested & available:
            return False
        if re.search(r"\b(maximum|minimum|peak|average)\b", attribute[1]) and not any(
            words(line.text) & requested and QUANTITY.search(line.text)
            for line in sentences(evidence)
        ):
            return False
    query = words(q)
    overlap = query & available
    if EXPLAIN.match(q):
        # A paraphrase may have just the subject and a synonym in common.
        subjects = set(re.findall(r"\w{4,}", q)) & set(re.findall(r"\w+", evidence.casefold()))
        return bool(overlap or len(query) <= 1 and subjects)
    if not overlap:
        return False
    if len(overlap) >= 2 or query <= available or attribute or "\n\n" in evidence:
        return True
    return q.startswith("how ") and not amount and bool(QUANTITY.search(evidence))


@dataclass(frozen=True)
class Line:
    block: int
    position: int
    speaker: str
    text: str

    def display(self):
        return f"{self.speaker} — {self.text}" if self.speaker else self.text


def sentences(evidence: str) -> list[Line]:
    lines = []
    for i, block in enumerate(evidence.split("\n\n")):
        label, sep, body = block.partition("\n")
        if not sep:
            label, body = "", block
        for j, sentence in enumerate(re.split(r"(?<!\b[aApP]\.m\.)(?<=[.!?]) (?=[A-Z\d])", body)):
            if sentence.strip():
                lines.append(Line(i, j, label, sentence))
    if not lines or len(lines) > len(LETTERS):
        raise ValueError("Expected a short list of excerpts.")
    return lines


def selection_request(question: str, lines: list[Line]) -> dict:
    labels = LETTERS[: len(lines)]
    options = "\n".join(
        f"{label}. {line.display()}" for label, line in zip(labels, lines, strict=True)
    )
    return {
        "messages": [
            {"role": "system", "content": PROMPT},
            {"role": "user", "content": f"{question}\n\n{options}\nX. None of the above."},
        ],
        "choices": labels + "X",
        "max_tokens": 4,
    }


def assemble(question: str, evidence: str, lines: list[Line], choice: str | None) -> str:
    """None is the benchmark's no-model control. Never fall back on a failed generation."""
    if choice is not None and (
        not isinstance(choice, str) or len(choice) != 1 or choice not in LETTERS[: len(lines)] + "X"
    ):
        raise ValueError("Invalid evidence selection.")
    if choice == "X" or not supported(question, evidence):
        return MISSING
    anchor = lines[LETTERS.index(choice)] if choice else None
    q = question.casefold()
    query = words(q)
    if all(line.speaker for line in lines):

        def match(line):
            request = re.search(
                r"\b(you to|please|would you|could you)\b", line.text, re.IGNORECASE
            )
            return len(query & words(line.text)), bool(request), line == anchor

        return max(lines, key=match).display()

    blocks = evidence.split("\n\n")
    coverage = [len(query & words(block)) for block in blocks]
    preferred = anchor.block if anchor else None

    def relevance(i):
        # An identification needs a definition, not just a mention of the subject.
        definition = q.startswith(("which ", "who ")) and re.search(
            r"\b(is|are|was|were|called|named)\b", blocks[i], re.IGNORECASE
        )
        return coverage[i], bool(definition), i == preferred

    best = max(range(len(blocks)), key=relevance)
    clear = coverage[best] >= 2 and coverage.count(coverage[best]) == 1
    explain = EXPLAIN.match(q)
    multiple = OVERVIEW.match(q) or MULTIPLE.search(q)
    if len(blocks) > 1:
        if multiple and clear:
            base = [line for line in lines if line.block == best]
            if len(base) >= 2:
                return paired(q, blocks, lines, base, preferred)
        if multiple or explain and (not clear or q.startswith("why") and all(coverage)):
            return overview(query, lines, anchor)
        if explain and re.search(r"\b(affect|effect|impact)\b", q):
            # A summary can match more words than the mechanism it describes.
            for i, block in enumerate(blocks):
                if coverage[i] >= 2 and re.search(
                    r"\b(therefore|thus|consequently|as a result)\b", block, re.IGNORECASE
                ):
                    best = i
                    break
    selected = [line for line in lines if line.block == best]
    if (
        anchor
        and not explain
        and anchor == selected[0]
        and q.startswith(("who ", "how ", "which "))
        and coverage[best] == len(query & words(anchor.text))
    ):
        return anchor.text
    if explain and anchor and best != preferred and anchor.position:
        # Keep the antecedent when the model chooses a follow-up sentence.
        context = [
            line.text
            for line in lines
            if line.block == preferred and line.position <= anchor.position
        ]
        common = words(" ".join(context))
        lead = selected[0].text
        if len(query & common) >= 2 and len(words(lead) & common) >= 2:
            return " ".join([lead, *context[-2:]])
    return " ".join(line.text for line in selected[:3])


def paired(question, blocks, lines, base, preferred):
    """Cover both parts of the question without detaching a detail from its subject."""
    best = base[0].block
    topic = words(blocks[best])

    def link(line):
        return len(words(line.text) & topic) + 1.5 * (line.block == preferred)

    other = max((line for line in lines if line.block != best), key=link)
    detail = re.compile(r"\b(so|thus|therefore|instead|intended|were to|was to)\b", re.IGNORECASE)
    if detail.search(blocks[other.block]) and not detail.search(blocks[best]):
        base, other = [line for line in lines if line.block == other.block], base[0]
    summary = " ".join(line.text for line in base[:2])
    if len(base) >= 2 and all(TIMED.search(line.text) for line in base[:2]):
        # A timestamped sequence can have a precondition as well as a consequence.
        for line in lines:
            if line.block in {base[0].block, other.block}:
                continue
            if words(line.text) & words(question) and words(line.text) & words(other.text):
                follow = re.sub("^The ", "the ", base[1].text)
                return f"{line.text} {base[0].text.removesuffix('.')}, and {follow} {other.text}"
    if re.search(r"\b(planned|intended|were to|was to)\b", summary, re.IGNORECASE) and re.search(
        r"\b(give up|gave up|abandon|cancel|instead|change)\b", question
    ):
        return f"Original plan — {summary} Instead — {other.text}"
    return f"{summary} {other.text}"


def overview(query, lines, anchor):
    """Prefer broad coverage, distinct passages and links between steps."""
    tokens = {line: words(line.text) for line in lines}
    weights = {
        line: 1 / (1 + line.block)
        + 0.5 / (1 + line.position)
        + 0.6 * bool(CONNECTIVE.search(line.text))
        + 0.9 * (line == anchor)
        for line in lines
    }

    def score(group):
        matched = len(query & set().union(*(tokens[line] for line in group)))
        diversity = len({line.block for line in group})
        connections = sum(
            min(2, len((tokens[a] & tokens[b]) - query)) for a, b in combinations(group, 2)
        )
        return 2 * matched + diversity + 0.3 * connections + sum(weights[line] for line in group)

    chosen = max(combinations(lines, min(3, len(lines))), key=score)

    # Omit an isolated pronoun when its antecedent is a different passage.
    def standalone(line):
        if line.position and re.search(r"\b(off|on|to|from|with) it\b", line.text, re.IGNORECASE):
            return any(a.block == line.block and a.position == line.position - 1 for a in chosen)
        return True

    return " ".join(line.text for line in chosen if standalone(line)) or chosen[0].text
