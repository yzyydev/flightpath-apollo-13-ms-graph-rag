# Flightpath · Apollo 13 with Microsoft GraphRAG

**How did duct tape save three astronauts?** About 90 hours after launch, Houston asked for gray tape, plastic bags and a cardboard cue card. A different record, written after the flight, reports the drop in carbon dioxide pressure after the improvised filter went into service. Flightpath lets you connect those records, read the evidence and see how four search methods approach the same question.

**[Run the interactive app](#run-it)** · [Two-minute walkthrough](docs/flightpath.mp4) · [Text captions](docs/flightpath.vtt)

[**Nine Seconds**](docs/social/README.md) follows two radio calls to the cause of the power loss in 82 seconds. [Watch in landscape](docs/social/flightpath-x.mp4) or [watch in 4∶5](docs/social/flightpath-linkedin.mp4).

![Flightpath overview with the docked Apollo 13 spacecraft and the Start exploring button](docs/flightpath.jpg)

Built with [Microsoft GraphRAG 3.3.0](https://github.com/microsoft/graphrag/tree/v3.3.0), React, TypeScript and FastAPI. The default demo needs **no API key or GPU**. The historical data, reviewed graph, phrase indexes and vectors ship with the repository. After setup, searches run locally on CPU.

[Five-minute walkthrough](docs/walkthrough.md) · [Interface design](docs/design.md) · [Research notes](docs/research.md) · [Data and attribution](data/README.md) · [Implementation](docs/implementation.md) · [Evaluation](docs/evaluation.md) · [Run a local LLM](docs/standard.md) · [Replay four searches](docs/model-methods.md)

## Run it

Clone the project and enter the directory.

```sh
git clone https://github.com/yzyydev/ms-graph-rag-demo.git
cd ms-graph-rag-demo
```

**With Docker Compose** use a recent Docker installation with BuildKit.

```sh
docker compose up --build
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) after the server starts. Stop with `docker compose down`. Set `FLIGHTPATH_PORT` to choose another host port. The build downloads dependencies and the encoder. The service runs as a non-root user on a read-only filesystem.

**With local tools** use Node.js 22.12+ (tested with 24), Python 3.11–3.13 (tested with 3.12) and [uv](https://docs.astral.sh/uv/getting-started/installation/).

```sh
npm ci
uv sync --locked --python 3.12
uv run --locked python -m atlas.embeddings
npm run dev
```

Follow the Vite URL, normally [localhost:3000](http://localhost:3000). The encoder command downloads and verifies a 23 MB MiniLM model once. The development server starts Python automatically. Restart it after editing Python. To serve a production build, stop Vite and run `npm run build` followed by `npm start`. The Python service serves both `dist/` and the search API.

## What to try

Choose **Start exploring**. Three short screens introduce Microsoft GraphRAG, show an original Apollo 13 radio call and let you try a citation. On your first visit, **Open Explorer** starts a [guided search](docs/walkthrough.md). Follow the crew from a roll of tape to the Review Board’s measurement, one connection at a time.

Prefer to look around? Choose **Explore on my own**. The map opens with 14 landmarks. Search across the whole index or choose **Show all 65**. Returning visitors go straight to the map and can replay the **Guided tour** from the header.

![A Local answer with matching numbered records in the answer and on the graph](docs/answer.jpg)

| Open | Try | What to look for |
| --- | --- | --- |
| **Guided tour** | Follow a roll of tape from a radio call to a measured result. | Numbered citations open the original passages. |
| **Explorer** | Ask “How did oxygen loss affect power?” Switch to **Communities**, then use **Find path**. | An oxygen tank, fuel cells and a power bus can be connected through evidence. A link alone does not establish cause. |
| **Compare methods** | Ask “How did the crew get home?” Open **Compare citations** or select a method for the full answer. | Which methods cited flight conversations? Which relied on later findings? Expand **How this answer was found** to inspect and export a trace. |
| **Timeline** | Advance one event to the call at `055:55:35`, then open **Telemetry**. | What the crew knew in flight differs from what investigators later concluded. The route and telemetry are illustrative. |
| **Timeline → Radio search** | Select **Venting** and press **Next mention** twice. | [Nine seconds separate the two records](docs/walkthrough.md#what-could-you-have-known). Why did a similarity search miss both? |
| **Sources** | Search for `A829` or a mission time. Open **Filters** to pick a speaker or Board section. | One crew member was worried about filing his taxes. |
| **Index lab** | Compare **Houston** and **Roger**. Filter to phrases linked only in passages. | The same words produce very different graphs when you change the unit of text. |
| **Model audit** | In Index lab, find two mistakes in a generated report. Try **Ask your own** with one starting entity, then five. | Both runs found the time. Even with the instructions in context, the larger graph yielded the wrong explanation. Inspect exactly what each search retrieved. |
| **Index lab → Search replay** | Select **All four answers**, then **Compare prompts**. Switch off community reports. | Basic and Local read the same five passages. Only Basic described how to bend the card. Follow [all 12 model calls](docs/model-methods.md) to see where the answers diverged. |
| **How it works** | Try **Example** for a short lesson or **Methods** for sample questions. | Connect a text passage to an entity, a relationship and a community report. |

## Where GraphRAG comes in

- **Reviewed graph.** The app uses Microsoft’s [Bring Your Own Graph workflow](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/index/byog.md). Microsoft’s hierarchical Leiden implementation clusters 65 entities and 144 sourced links into 7 top-level communities and 7 subcommunities. The entity list, relationships, weights, report prose, aliases and graph layout are curated for this archive.
- **Retrieval.** Every Explorer answer uses a Microsoft query engine. Basic searches passages. Local gathers an entity neighborhood. Global maps and reduces community reports. DRIFT uses a report primer and three local follow-ups. A missing graph match can switch to Basic, which the UI identifies.
- **Comparing methods.** The [comparison stream](docs/implementation.md#comparing-methods) fills one row at a time and reuses results for the current question. While a hosted worker starts, built-in examples can display a **Saved GraphRAG run** from the same build. New questions run live.
- **Evidence over time.** Radio search compares exact text matches with Microsoft’s Basic context builder as of a chosen second. It trims later lines and embeds the resulting passages again. Toggle between the crew channel and Mission Control to trace an observation as it spreads.
- **Answer generation.** A deterministic extractive adapter selects reviewed statements or quotes from the retrieved evidence. It uses MiniLM, text matching and a mission-specific vocabulary. It can miss relevant facts, abstain or return related material that fails to answer the question. Each question stands alone.
- **Independent extraction experiment.** Microsoft’s FastGraphRAG NLP workflow processed the same 15,143 lines twice. It found 32,760 distinct phrase pairs in individual calls and 82,358 in grouped passages. The lab exposes the underlying exchanges. The Explorer keeps these unreviewed connections separate.
- **Standard GraphRAG with a language model.** Two runs with Qwen3, Microsoft’s full Standard indexing pipeline, MiniLM and LanceDB produced the [model audit](docs/standard.md). Ask new questions of the [two indexes](public/standard-indexes.zip) in the browser. The seven-passage experiment shows every proposal, retained link and retrieved source. Each search can export the tables it assembled for the model.

### Optional generation

The normal setup runs both live searches and shows the saved model answers. For fresh text generation, install [llama.cpp](docs/standard.md#run-locally) with `llama-server` on your PATH, then run `npm run start:model` in place of `npm run dev`. It downloads verified Qwen3 weights once (397 MB) and runs on a local CPU. The bundled indexes let you skip extraction.

- In **Index lab → Model audit → Ask your own**, select **Search both**. Choose **Generate with Qwen3** on either run to have Microsoft’s Local search answer from its actual context.
- In **Index lab → Search replay**, open **Run a live search** and enter a question. Choose either Standard index and any of the four methods. Inspect and export each model call. The [command-line equivalents](docs/model-methods.md#reproduce-the-searches) are `npm run compare:model` for retrieval and generation, and `npm run compare:prompts` for the four fixed-input variations.
- In **Explorer**, try **Draft with Qwen3** on a cited answer from any method. This separate step summarizes only the selected evidence. Compare the draft with the inputs and verify it against the original records.

The model can misread units, invent details or give a wrong answer even when it retrieves the right passage. Model drafts never modify the reviewed graph.

### Microsoft Foundry comparison

The [Foundry experiment](docs/foundry.md) keeps the Apollo graph fixed, rebuilds its vectors with `text-embedding-3-large` and asks GPT-6.1 Luna to summarize cited evidence. It requires a verified Microsoft Foundry deployment of each model. The default backend remains local. To measure it without a service key, run the following after local setup.

```sh
uv run --locked python -m atlas.foundry benchmark --baseline-only --repeats 3
uv run --locked python -m scripts.foundry_report --baseline-only
```

Open `artifacts/foundry/baseline.html` to inspect timings, compare modes and check each answer against the cited passages offline.

## Private hosting

[Vercel setup and verification](docs/implementation.md#password-protected-vercel-deployment) covers the protected container, password rotation and a live HTTPS smoke test. The browser, media and full Python search API use one origin. The local Compose and Vite commands above stay on loopback and do not require a password.

## Verify and rebuild

[Read the browser checks and search timings](docs/validation.md) or inspect the [interaction checklist](docs/interaction-checks.csv).

For a complete local check, have Chromium available and run `npm run verify`. This checks formatting, Python and data tests, all 120 evaluation searches, the production build and the Playwright suite on port 4173. The browser tests exercise the main interactions, check accessibility with axe and verify the answers to every suggested Explorer and Timeline question. To run individual stages, use the commands below.

```sh
npm run evaluate                # check citation coverage over 120 real queries
npm test                        # Python, data contracts, native queries and API
npx playwright install chromium # skip if /usr/bin/chromium or CHROMIUM_PATH is set
npm run test:e2e                # builds, starts the production API and tests the UI
npm run test:model              # optional, requires llama-server and runs real inference
npm run check                   # Ruff and Prettier
```

Rebuilding indexes is optional. These commands refresh tracked data files. Run them in order when reproducing the whole corpus.

```sh
uv run --locked python scripts/fetch_archive.py
npm run index
npm run index:lab
```

The first command verifies four upstream files by SHA-256. The second writes six GraphRAG Parquet tables under `artifacts/index/` and regenerates the reviewed graph and vectors. The last downloads a verified spaCy model and runs two CPU extractions, which can take several minutes. See [how to inspect the artifacts and API](docs/implementation.md).

## Scope

This is an independent educational demonstration. NASA and Microsoft do not sponsor it. The searchable archive covers the air-to-ground transcript, a partial flight director loop and chapters 3–5 of the Review Board report. It contains transcription errors, uncertain speaker labels and gaps. The photographs and mission insignia are credited to NASA. The spacecraft scene on the overview is an AI illustration. [Source details and limitations](data/README.md) · [Browser dependency notices](public/third-party.txt) · [Hosting and privacy](docs/implementation.md#operations-and-privacy)
