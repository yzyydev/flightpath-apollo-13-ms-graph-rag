"""Catch broken links when a source module, guide or section moves."""

import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from atlas.corpus import ROOT


def headings(page: Path) -> set[str]:
    titles = re.findall(r"^#{1,6} +(.+)$", page.read_text(encoding="utf-8"), flags=re.MULTILINE)
    return {re.sub(r"[^\w -]", "", t.lower()).replace(" ", "-") for t in titles}


def test_local_documentation_links_resolve():
    pages = [*ROOT.glob("*.md"), *ROOT.glob("docs/**/*.md"), ROOT / "data/README.md"]
    broken = []
    for page in pages:
        text = page.read_text(encoding="utf-8")
        for link in re.findall(r"\[[^\]\n]*\]\(([^\s)]+)", text):
            url = urlsplit(link)
            if url.scheme or url.netloc:
                continue
            target = page.parent / unquote(url.path) if url.path else page
            if not target.exists() or (
                url.fragment
                and target.suffix == ".md"
                and unquote(url.fragment) not in headings(target)
            ):
                broken.append(f"{page.relative_to(ROOT)} → {link}")
    assert not broken, "\n".join(broken)
