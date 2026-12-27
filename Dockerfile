FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
# Optional for networks with a private CA. The bundle never enters an image layer.
RUN --mount=type=secret,id=ca-bundle \
    if [ -f /run/secrets/ca-bundle ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca-bundle; fi && \
    npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src/ src/
COPY public/ public/
COPY docs/flightpath.mp4 docs/flightpath.vtt docs/

FROM frontend AS ui
RUN npm run build

FROM frontend AS hosted-ui
COPY scripts/examples.mjs scripts/
RUN npm run build -- --mode hosted && node scripts/examples.mjs > questions.json

FROM python:3.12-slim-bookworm AS dependencies
ENV UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy UV_NO_CACHE=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=secret,id=ca-bundle \
    if [ -f /run/secrets/ca-bundle ]; then export SSL_CERT_FILE=/run/secrets/ca-bundle PIP_CERT=/run/secrets/ca-bundle; fi && \
    pip install --no-cache-dir uv==0.13.9 && uv sync --locked --no-dev
COPY atlas/__init__.py atlas/embeddings.py atlas/
RUN --mount=type=secret,id=ca-bundle \
    if [ -f /run/secrets/ca-bundle ]; then export SSL_CERT_FILE=/run/secrets/ca-bundle; fi && \
    .venv/bin/python -m atlas.embeddings

FROM python:3.12-slim-bookworm AS runtime
ENV PATH="/app/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    LITELLM_LOCAL_MODEL_COST_MAP=True HOME=/home/flightpath
WORKDIR /app
RUN useradd --create-home --uid 10001 flightpath
COPY atlas/ atlas/
COPY data/ data/
COPY --from=frontend /app/public/graph.json /app/public/archive.json /app/public/standard-indexes.zip public/
# Some checkouts use a private umask. Keep runtime code root-owned but readable.
RUN chmod -R a+rX atlas data public
COPY --from=dependencies /app/artifacts/minilm artifacts/minilm/
COPY --from=dependencies /app/.venv .venv/
USER flightpath
EXPOSE 3000

# Only the protected ASGI entrypoint serves this target. No public static route.
FROM runtime AS private
COPY --from=hosted-ui --chown=flightpath:flightpath /app/dist dist/
ENV OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 RAYON_NUM_THREADS=1
# Generate actual GraphRAG results for built-in prompts outside the web root.
# Keep bytecode for imports used by live searches to reduce cold-start cost.
ENV PYTHONPYCACHEPREFIX=/home/flightpath/pycache
RUN --mount=type=bind,from=hosted-ui,source=/app/questions.json,target=/tmp/questions.json \
    PYTHONDONTWRITEBYTECODE= python -m atlas.examples /tmp/questions.json "$HOME/examples.json"
CMD ["python", "-m", "atlas.hosted"]

FROM runtime AS local
COPY --from=ui --chown=flightpath:flightpath /app/dist dist/
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:3000/api/health',timeout=5).read()"]
CMD ["python", "-m", "atlas.server", "--host", "0.0.0.0"]
