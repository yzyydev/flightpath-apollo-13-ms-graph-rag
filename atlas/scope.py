"""Declared limits of the Apollo 13 collection, shared by Explorer methods."""

from __future__ import annotations

import re
from typing import TypedDict


class Limit(TypedDict):
    reason: str
    lookup: str


def scope_limit(text: str, words: set[str], names: list[str]) -> Limit | None:
    """Identify a missing facet even when the subject has a good graph match.

    A lookup is a useful starting point for inspecting the original records.
    These are scope notes for the UI, never answers or model inputs.
    """
    if words & {"mars", "jupiter", "pluto", "venus", "neptune", "mercury", "exoplanet"}:
        return {
            "reason": "The collection covers Apollo 13’s journey to the Moon and back to Earth.",
            "lookup": "Moon",
        }
    if re.search(
        r"\b(how old|age of|born|birthday|married|ages|height of|favou?rite|wife|husband|net worth|biography)\b",
        text,
    ):
        surname = next(
            (
                name.title()
                for name in names
                if name in {"lovell", "swigert", "haise", "duke", "mattingly"}
            ),
            "",
        )
        return {
            "reason": "This collection covers flight duties and events. It can’t verify personal background or preferences.",
            "lookup": surname,
        }
    if re.search(r"\b(farthest|furthest|how far|maximum distance)\b", text) and "earth" in names:
        return {
            "reason": "This demo has no complete distance record for the flight. Individual position reports can’t establish a maximum.",
            "lookup": "distance",
        }
    if "tape" in names and re.search(
        r"\b(brand|manufacturer|manufactured|who made the duct tape)\b", text
    ):
        return {
            "reason": "The instructions describe the tape. They don’t establish its brand or supplier.",
            "lookup": "gray tape",
        }
    # Controllers discuss the cost of operating equipment in power and water.
    # Limit only monetary or project-wide requests, not resource trade-offs.
    project = words & {"apollo", "mission", "nasa", "project", "program", "trip"} or (
        "flight" in words and "director" not in words
    )
    monetary = words & {"dollars", "money", "funding", "price", "financial"}
    if (
        monetary or (project and words & {"cost", "costs", "budget", "expensive", "paid"})
    ) and not (
        words & {"water", "power", "electricity", "oxygen", "fuel", "time", "battery"}
        and not monetary
    ):
        return {
            "reason": "These records don’t establish a financial budget for the mission. Controllers also use “cost” to discuss resources on board.",
            "lookup": "cost",
        }
    if re.fullmatch(
        r"(?:(?:who (?:was|is|were|are)|name|name of) (?:the )?(?:apollo 13 )?flight directors?|(?:the )?flight director s (?:full )?name)(?: on apollo 13)?",
        text,
    ):
        return {
            "reason": "The Mission Control transcript identifies the flight director by role. It can’t establish a name for each shift.",
            "lookup": "Flight director",
        }
    if (
        words & {"diagnosis", "diagnosed", "sick", "illness", "infection", "infected"}
        and (set(names) & {"haise", "lovell", "swigert"} or words & {"crew", "astronauts"})
        and not words & {"measles", "rubella"}
    ):
        return {
            "reason": "The flight conversations include medical exchanges. A crew assignment or a mention of symptoms can’t establish a diagnosis.",
            "lookup": "medical",
        }
    if "where" in text.split() and words & {"built", "assembled", "manufactured", "made"}:
        for module, term in [
            ("odyssey", "command module"),
            ("aquarius", "lunar module"),
            ("service", "service module"),
        ]:
            if module in names and not set(names) & {"filter", "mailbox", "tape", "tank1", "tank2"}:
                return {
                    "reason": "The reviewed graph describes what the module did during the flight. It doesn’t establish where the module was built.",
                    "lookup": term,
                }
    return None
