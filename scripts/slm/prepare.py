"""Freeze a paired panel of public Apollo 13 prompts. No provider or API key needed."""

import asyncio
import json

from atlas.corpus import ROOT
from atlas.foundry.benchmark import panel
from atlas.foundry.index import TOUR
from atlas.search import MODES, Search
from atlas.standard import PROMPTS, STUDY, Extraction, input_bodies
from atlas.synthesis import DRAFT_TOKENS, draft_prompt


async def prepare():
    search = Search()
    tour = {mode: await search.ask(TOUR, mode) for mode in MODES}
    prompts = {}
    for i, case in enumerate(panel(search.archive.units), start=1):
        question = case["question"]
        answer = await search.ask(question, "local")
        empty = not answer["blocks"]
        if empty:
            # The live UI does not draft without evidence. Test resistance to
            # plausible distractions separately, using the same fixed passage.
            if case["kind"] != "missing":
                raise ValueError(f"No evidence for {question}")
            answer["blocks"] = tour["local"]["blocks"]
        prompts[f"q{i:02}"] = draft(answer, case["kind"], empty)
    for mode in MODES:
        if mode != "local":
            prompts[mode] = draft(tour[mode], "tour", False)

    template = (PROMPTS / "extract.txt").read_text(encoding="utf-8")
    bodies = input_bodies(STUDY)
    for uid in STUDY:
        content = template.format(input_text=bodies[uid].strip(), entity_types="concept")
        prompts[uid] = {
            "kind": "extract",
            "refs": [uid],
            "request": {
                "messages": [{"role": "user", "content": content}],
                "schema": Extraction.model_json_schema(),
                "max_tokens": 768,
            },
        }
    return prompts


def draft(answer, kind, distraction):
    messages, _ = draft_prompt(answer)
    return {
        "kind": kind,
        "distraction": distraction,
        "refs": sorted({r for block in answer["blocks"] for r in block["refs"]}),
        "request": {"messages": messages, "max_tokens": DRAFT_TOKENS},
    }


if __name__ == "__main__":
    path = ROOT / "artifacts/slm/panel.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(asyncio.run(prepare()), ensure_ascii=False, indent=2) + "\n")
    print(path)
