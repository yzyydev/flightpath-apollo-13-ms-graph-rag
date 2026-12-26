"""Flightpath • interactive Apollo 13 evidence explorer."""

import os

# GraphRAG can import LiteLLM even for local searches. Use the packaged price
# list instead of contacting a remote service when importing any entry point.
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
