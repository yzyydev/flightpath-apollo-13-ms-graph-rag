"""Reproduce the corpus from pinned, public mirrors of NASA materials.

Only NASA words/role codes/times and CC0 materials are retained. The app
needs no upstream connection. This command is for maintainers.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "artifacts" / "downloads"
LOOP = "issa-tseng/apollo13rt/84173fdcd83fab47f4be482737776cd11f69f0b5"
SOURCES = {
    "voice": (
        "paddyredbeard/apollo-13.json/420525c168d4109131f5a39b8126ef9e95cdf56f/apollo-13-tecatg.min.json",
        "22a38adaf45175ec32fe72d0f0ef5d82047ffdaf855a937100ff39acb737d9e6",
    ),
    "control": (
        LOOP + "/script/flight-director-loop.json",
        "b391958c5c6d995bf1af9b9c3a673f16e6f55f05ca336598082e116252fd800d",
    ),
    "board": (
        "abeljgeorge/Mission-Lessons-RAG/6b712cd7544dcacdc9f7afdaa5b9f7ee12cfe207/data/REPORT OF APOLLO 13 REVIEW BOARD.txt",
        "5c01602edc5577fdf001b2ac5a6b8bdcdb3ff38fcb854863b0465b345ae2a358",
    ),
    "samples": (
        LOOP + "/guide/tm.csv",
        "63a7a4d761ffb25e5132072a5aa24fab17d6fe7ebdebea04850f882463bf8f4f",
    ),
}
BOARD_SECTIONS = {
    3359: "3 · Space vehicle and mission",
    3376: "3.1 · Saturn V and spacecraft",
    3880: "3.2 · Mission description",
    4053: "4.1 · Review of the accident",
    4077: "4.2 · History of oxygen tank 2",
    4465: "4.3 · Flight chronology",
    4885: "4.4 · Analysis of the accident",
    5189: "4.5 · Recovery",
    5365: "5.1 · Findings and determinations",
    5552: "5.2 · Assessment of the accident",
    5935: "5.3 · Supporting considerations",
    7681: "5.4 · Recommendations",
}


def get(name: str) -> bytes:
    path, checksum = SOURCES[name]
    target = CACHE / name
    if not target.exists():
        url = f"https://raw.githubusercontent.com/{quote(path)}"
        with urlopen(url, timeout=60) as request:
            contents = request.read()
    else:
        contents = target.read_bytes()
    if hashlib.sha256(contents).hexdigest() != checksum:
        raise ValueError(f"{name} failed its SHA-256 integrity check")
    target.write_bytes(contents)
    return contents


def seconds(stamp: str) -> int:
    h, m, s = map(int, stamp.split(":"))
    return h * 3600 + m * 60 + s


def elapsed(t: int) -> str:
    return f"{t // 3600:03d}:{t // 60 % 60:02d}:{t % 60:02d}"


def voice():
    for index, row in enumerate(json.loads(get("voice"))["transcript"], start=1):
        # Keep even the three odd original clock strings for source inspection.
        yield index, row["timestamp"], row["speaker"], row["text"]


def control():
    starts = {}
    for row in json.loads(get("control")):
        if "start" in row:
            starts[row["id"]] = row["start"]
        # Interrupted turns resume without a new timestamp. Use the speaker's
        # original start time, not an interpolated time from a different speaker.
        stamp = elapsed(starts[row["id"]])
        message = re.sub(r"[{}]", "", row["message"])
        yield row["line"], stamp, row["source"], message


def dialogue(prefix: str, turns):
    """Split at pauses or intact turns, never midway through someone's reply."""
    group = []
    words = 0
    start = previous = 0
    for line, stamp, role, message in turns:
        now = seconds(stamp)
        if group and (now - previous > 90 or words >= 110 or len(group) >= 12):
            yield {"id": f"{prefix}{start}", "rows": group}
            words = 0
            group = []
        if not group:
            start = line
        group.append([stamp, role, message.strip()])
        words += len(message.split())
        previous = now
    if group:
        yield {"id": f"{prefix}{start}", "rows": group}


def board():
    """Paragraph-aligned chunks with a stable 1-based line link to NASA's text."""
    lines = get("board").decode("utf-8-sig").splitlines()
    start = 3359
    current = []
    section = BOARD_SECTIONS[start]
    for line, raw in enumerate(lines, start=1):
        if line < 3359:
            continue
        if current and (line in BOARD_SECTIONS or (not raw.strip() and len(current) >= 6)):
            yield {"id": f"B{start}", "section": section, "text": clean(current)}
            current = []
        if line in BOARD_SECTIONS:
            section = BOARD_SECTIONS[line]
        if raw.strip():
            if not current:
                start = line
            current.append(raw.strip())
        elif current and current[-1]:
            current.append("")
    if current:
        yield {"id": f"B{start}", "section": section, "text": clean(current)}


def clean(lines: list[str]) -> str:
    # Preserve the report's wording. Join line wraps within paragraphs only.
    text = "\n".join(lines).strip()
    text = re.sub(r"(?<=[a-z])-\n(?=[a-z])", "", text)
    text = re.sub(r"(?<!\n)\n(?!\n)", " ", text)
    return re.sub(r"(?<=\d)�", "°", text)


def samples():
    # The second sensor is called "task2psia" in the original file.
    rows = csv.reader(io.StringIO(get("samples").decode()))
    next(rows)
    for stamp, *values in rows:
        yield [seconds(stamp), *[float(x) if x else None for x in values]]


def write_json(name, records):
    dest = ROOT / "public" / (name + ".json")
    dest.write_text(
        "[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in records) + "\n]\n",
        encoding="utf-8",
    )


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    records = [*dialogue("A", voice()), *dialogue("F", control()), *board()]
    if len({r["id"] for r in records}) != len(records):
        raise ValueError("Text unit identifiers must be unique")
    write_json("archive", records)
    write_json("telemetry", samples())
    print("Passages", Counter(r["id"][0] for r in records))
    print("Radio lines", sum(len(r.get("rows", [])) for r in records))


if __name__ == "__main__":
    main()
