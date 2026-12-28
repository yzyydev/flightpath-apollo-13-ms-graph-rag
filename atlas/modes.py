"""The HTTP contract and index checks need these without importing a search engine."""

from typing import Literal, get_args

Mode = Literal["local", "global", "drift", "basic"]
MODES = get_args(Mode)
