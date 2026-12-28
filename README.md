# Flightpath · Apollo 13 with Microsoft GraphRAG

**How did duct tape save three astronauts?** The crew’s radio calls describe how they built a makeshift carbon dioxide filter. The Review Board’s report records what happened next. Flightpath connects the two so you can check each claim against the original evidence.

[Run it](#run-it) · [Guided walkthrough](docs/walkthrough.md) · [Watch the demo](docs/flightpath.mp4) · [Captions](docs/flightpath.vtt)

![Flightpath connects gray tape and the improvised filter to the change in carbon dioxide. Numbered citations match the answer to the graph.](docs/answer.jpg)

## Run it

The repository includes 2,545 passages, the reviewed graph and its vectors. The default app runs locally on CPU without an API key. Initial setup needs internet access to install dependencies and verify the 23 MB MiniLM encoder.

```sh
git clone --depth 1 https://github.com/yzyydev/ms-graph-rag-demo.git
cd ms-graph-rag-demo
docker compose up --build
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Choose **Start exploring → Open Explorer → Ask the graph**, then open a numbered citation. Stop the container with `docker compose down`.

### Run from source

Use Node.js 24, Python 3.12 and [uv](https://docs.astral.sh/uv/getting-started/installation/). Stop the container first, then run these commands from the repository root.

```sh
npm ci
uv sync --locked
npm run setup:model
npm run dev
```

Open [localhost:3000](http://localhost:3000). Vite starts the Python API automatically. Restart it after editing Python.

## Try three investigations

- **Explorer** — Ask “How did oxygen loss affect power?” Choose **Compare methods** to see how the citations change across Local, Global, DRIFT and Basic.
- **Timeline → Radio search** — Select **Venting**. Follow [two calls nine seconds apart](docs/walkthrough.md#what-could-you-have-known) and see what was known at each moment.
- **Index lab → Model audit** — Check a generated claim against a NASA record. Can a model retrieve the right passage and still give the wrong answer?

## How it works

[Microsoft GraphRAG 3.3.0](https://github.com/microsoft/graphrag/tree/v3.3.0) clusters 65 curated entities and 144 sourced relationships using its [Bring Your Own Graph workflow](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/index/byog.md). Its four search engines retrieve passages, related entities or community reports. Flightpath’s default adapter uses MiniLM and text matching to select reviewed statements and quotations. It can miss relevant evidence or decline a question.

The [optional local Draft](docs/standard.md#ask-new-questions-without-rebuilding) uses Liquid AI’s LFM2.5-230M to help select excerpts. The Index lab keeps its original Qwen3 experiments. See [Qwen and Liquid AI on Vercel](docs/small-models.md) for the prompt trials, timings and limitations. The [Microsoft Foundry comparison](docs/foundry.md) still needs a live run.

[Implementation and API](docs/implementation.md) · [Evaluation](docs/evaluation.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License and sources

Flightpath’s original code is [MIT licensed](LICENSE). The [mission records and media](data/README.md), [film credits](docs/social/README.md) and [third-party software](public/third-party.txt) have separate terms. This independent educational project is unaffiliated with NASA and Microsoft.
