"""One set of stable source identifiers from the UI through to Parquet."""

import csv
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PUBLIC = ROOT / "public"
OUTPUT = ROOT / "artifacts" / "index"
DOCUMENTS = {
    "A": "NASA · Apollo 13 technical air-to-ground voice transcription",
    "F": "Apollo 13 Real-time · Flight director loop",
    "B": "NASA · Report of Apollo 13 Review Board · Chapters 3–5",
}
SPEAKERS = {
    "CDR": "Jim Lovell",
    "CMP": "Jack Swigert",
    "LMP": "Fred Haise",
    "CC": "Houston",
    "IWO": "USS Iwo Jima",
    "FLIGHT": "Flight director",
}


def passages():
    with (PUBLIC / "archive.json").open(encoding="utf-8") as file:
        return json.load(file)


def as_text(unit):
    if "text" in unit:
        return unit["text"]
    return "\n".join(
        f"{clock} {SPEAKERS.get(role, role)} [{role}] {text}" for clock, role, text in unit["rows"]
    )


def table(name):
    with (DATA / f"{name}.psv").open(encoding="utf-8") as file:
        return list(csv.DictReader(file, delimiter="|"))


def load_reviewed_graph(units):
    nodes = table("entities")
    names = {node["id"] for node in nodes}
    if len(names) != len(nodes) or len({n["name"] for n in nodes}) != len(nodes):
        raise ValueError("Duplicate entity identifier or name")
    edges = table("relationships")
    references = defaultdict(list)
    unique = set()
    source_ids = {row["id"] for row in units}
    for index, edge in enumerate(edges, 1):
        edge["id"] = f"R{index}"
        edge["weight"] = int(edge["weight"])
        edge["refs"] = edge["refs"].split()
        pair = frozenset([edge["source"], edge["target"]])
        if len(pair) != 2 or not pair <= names or pair in unique:
            raise ValueError(f"Unknown, self or duplicate pair {pair}")
        if not edge["refs"] or not set(edge["refs"]) <= source_ids or not edge["description"]:
            raise ValueError(f"Missing evidence for {edge['id']}")
        unique.add(pair)
        for endpoint in pair:
            references[endpoint].extend(edge["refs"])
    if names != references.keys():
        raise ValueError("Isolated entities need supporting evidence")
    for node in nodes:
        node["refs"] = list(dict.fromkeys(references[node["id"]]))
        node["degree"] = sum(node["id"] in pair for pair in unique)
    return nodes, edges


def report_text(group, edges):
    """Make each finding traceable, including in global and DRIFT prompts."""
    return f"[C{group['id']}] {group['title']}. {group['summary']}\n" + "\n".join(
        f"[{key}] {edges[key]['description']}" for key in group["highlights"]
    )


def embedding_inputs(graph, units):
    edges = {e["id"]: e for e in graph["edges"]}
    return {
        "units": [as_text(u) for u in units],
        "nodes": [f"{n['name']}. {n['aliases']}. {n['description']}" for n in graph["nodes"]],
        "edges": [e["description"] for e in graph["edges"]],
        "groups": [report_text(g, edges) for g in graph["groups"]],
    }
