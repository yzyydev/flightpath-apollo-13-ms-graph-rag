"""Hold the Local question, instructions and source rows fixed. Vary only the generated tables."""

import json
from hashlib import sha256
from itertools import product
from time import perf_counter

from atlas import llama
from atlas.corpus import PUBLIC, ROOT


def split_prompt(messages):
    """Preserve every character within each block, including its trailing separators."""
    if [m["role"] for m in messages] != ["system", "user"]:
        raise ValueError("Expected the two messages of the recorded Local search.")
    text = messages[0]["content"]
    boundaries = ["-----Reports-----", "-----Entities-----", "-----Sources-----"]
    if any(text.count(item) != 1 for item in boundaries):
        raise ValueError("The recorded prompt must contain each section exactly once.")
    r, g, s = map(text.index, boundaries)
    if not 0 < r < g < s or "-----Relationships-----" not in text[g:s]:
        raise ValueError("Unexpected Local prompt ordering.")
    return {
        "instructions": text[:r],
        "reports": text[r:g],
        "graph": text[g:s],
        "sources": text[s:],
    }


def select_blocks(parts, reports, graph):
    return "".join(
        [
            parts["instructions"],
            parts["reports"] if reports else "",
            parts["graph"] if graph else "",
            parts["sources"],
        ]
    )


def trial(server, local):
    messages = local["calls"][0]["messages"]
    parts = split_prompt(messages)
    outputs = []
    for reports, graph in product([True, False], repeat=2):
        text = select_blocks(parts, reports, graph)
        pair = [{"role": "system", "content": text}, messages[1]]
        started = perf_counter()
        reply, usage = server.chat(pair, max_tokens=640)
        if not reply:
            raise RuntimeError("The local model did not return text.")
        print(f"Reports {reports}, graph tables {graph}. {reply}", flush=True)
        outputs.append(
            {
                "reports": reports,
                "graph": graph,
                "sha256": sha256(text.encode()).hexdigest(),
                "answer": reply,
                "prompt": usage["prompt_tokens"],
                "output": usage["completion_tokens"],
                "elapsed": round((perf_counter() - started) * 1000),
            }
        )
    return {
        "model": llama.NAME,
        "index": local["index"],
        "run": local["run"],
        "question": messages[1]["content"],
        "sources": local["calls"][0]["sources"],
        "variants": outputs,
    }


def main():
    data = json.loads((PUBLIC / "model-methods.json").read_text(encoding="utf-8"))
    local = next(r for r in data if r["mode"] == "local")
    if local["model"] != llama.NAME:
        raise ValueError("The recorded model has changed.")
    dest = ROOT / "artifacts"
    dest.mkdir(exist_ok=True)
    with llama.serve(dest / "variants.log") as server:
        result = trial(server, local)
    output = dest / "prompt-variants.json"
    output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Saved unverified model output to {output}")


if __name__ == "__main__":
    main()
