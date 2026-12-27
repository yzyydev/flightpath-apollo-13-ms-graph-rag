"""Warm-up results for the private image, generated from its own reviewed index."""

import asyncio
import json
import sys
from pathlib import Path


async def build(questions):
    from atlas.search import MODES, Search

    engine = Search()
    return {
        question: {mode: await engine.ask(question, mode) for mode in MODES}
        for question in questions
    }


if __name__ == "__main__":
    prompts = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    results = asyncio.run(build(prompts))
    Path(sys.argv[2]).write_text(json.dumps(results, ensure_ascii=False), encoding="utf-8")
