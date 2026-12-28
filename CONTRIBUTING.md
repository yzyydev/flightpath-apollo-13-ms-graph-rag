# Contributing to Flightpath

Follow [Run from source](README.md#run-from-source) and try the [guided search](docs/walkthrough.md). The default setup includes the data, runs on CPU and requires no credentials.

## Find the right file

| If you want to change | Start here |
| --- | --- |
| Overview, onboarding or navigation | [Launch](src/Launch.tsx), [App](src/App.tsx) and [design notes](docs/design.md) |
| Questions, answers or citations | [Explorer](src/explorer/), [browser requests](src/api.ts) and [shared types](src/model.ts) |
| Map, camera or label placement | [Graph](src/graph/) and [geometry tests](tests/browser/graph.spec.ts) |
| Flight events or radio search | [Timeline](src/timeline/) and [radio retrieval](atlas/radio.py) |
| Query behavior | [API routes](atlas/server.py) → [method execution](atlas/dispatch.py) → [GraphRAG engines](atlas/search.py) → [ranking](atlas/ranking.py) |
| Index lab and recorded experiments | [Lab](src/lab/), [Standard indexing](docs/standard.md) and [search replay](docs/model-methods.md) |
| Source records, graph or evaluation | [Provenance](data/README.md), [rebuild instructions](docs/implementation.md#rebuild-the-graph) and [evaluation criteria](docs/evaluation.md) |

## Check a change

```sh
npm run check                   # Prettier and Ruff
npm test                        # Python, data contracts and API
npm run evaluate                # 30 questions across four methods
npx playwright install chromium # once, unless Chromium is already configured
npm run test:e2e                # production build and browser tests
```

`npm run verify` runs all four checks and verifies the local encoder. Playwright starts its own server on port 4173. It uses `CHROMIUM_PATH`, `/usr/bin/chromium` or the Playwright download, in that order. To run one browser suite, build with `npm run build` and run `npx playwright test tests/browser/search.spec.ts`.

For a map change, run the [expanded layout checks](docs/validation.md#reading-the-graph). For startup examples, `npm run check:examples` compares saved and live evidence. The [local Qwen tests](docs/standard.md#run-locally) and [Foundry experiment](docs/foundry.md) are optional.

## Send a focused change

- Explain the problem, how to reproduce it and which checks you ran. Include a phone or desktop screenshot for a visible change.
- Preserve stable passage and relationship IDs. Cite a source for factual corrections. Regenerate affected snapshots from their inputs and explain any changes in citation coverage.
- Keep credentials, model weights, raw benchmark logs and private material out of commits. Follow the [security guidance](SECURITY.md) for sensitive reports.
