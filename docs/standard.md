# Model audit · two Standard GraphRAG runs

Can a model find the right record and still get the answer wrong? Open **Index lab → Model audit**. For this exercise, a small language model ran the complete Microsoft GraphRAG 3.3.0 Standard pipeline twice on seven real passages about adapting carbon dioxide filters. Both runs then answered the same two questions through Microsoft's Local search.

![An interactive check against a paragraph of the Apollo 13 Review Board report](model-audit.jpg)

Try the source check, then open **Compare two runs**. Select **Trace a passage into the graph** to see how each [saved run](../public/model-study.json) processed the same words. The commands below reproduce the experiment on CPU and accept new questions. The Explorer's live answers use a [separate reviewed graph](implementation.md). Nothing in these generated reports, entities or answers is promoted to the historical record.

## What happened

| Observed on this machine | Run 1 | Run 2 |
| --- | ---: | ---: |
| Allowed proposals per passage | 0–3 | 2–3 |
| Proposed links | 6 | 19 |
| Retained links | 5 | 14 |
| Entities | 9 | 20 |
| Communities and reports | 4 | 7 |
| Passages retrieved for the explanation | 2 | 5 |
| LLM input tokens including both queries | 5,618 | 8,659 |
| LLM output tokens including both queries | 1,472 | 2,848 |

1. **Look up a time.** Both searches had `B7367` in context. Both correctly returned 93 hours for the modification, as stated by the Review Board. Earlier radio calls record the work in progress.
2. **Explain the fix.** Run 1 had no link for the crew's readback (`A5995`) and missed the passage. One generated report confused oxygen with carbon dioxide and “carriages” with cartridges. The second error reappeared in the answer. Run 2 retrieved the actual readback, yet described the cue card as a communication tool. Swigert described an arch secured with tape. Compare `A5995` with the instructions in the surrounding calls.
3. **Inspect the proposals.** Select `A6017` and **Proposed**. The second run produced three unusable pairs made of braces. A schema can constrain the form of a response without validating its meaning. The adapter rejected these self-links. It cannot catch every plausible but incorrect relationship.

This is a small, deliberately inspectable case study. One variable changed in the extraction schema. The downstream records, token budgets consumed and model outputs consequently differ. These results cannot establish typical accuracy, the effect of model size or a universal advantage for a particular indexing choice.

## Run locally

To repeat the same seven-passage study with different weights, see [Qwen and Liquid AI](small-models.md#repeat-the-experiment).

Use the [local tools setup](../README.md#run-it), including the encoder download. The additional dependency is [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13723) with `llama-server` on your PATH. The saved runs used [b13723](https://github.com/ggml-org/llama.cpp/commit/a08d6ab729313aececdd998b2c803edce9600b87) on Linux. A matching precompiled release can work. To build the tested target from the project root with Git, a C++ toolchain, CMake, Ninja and OpenMP, use the following commands.

```sh
git clone --depth 1 --branch b13723 https://github.com/ggml-org/llama.cpp.git artifacts/llama.cpp
cmake -S artifacts/llama.cpp -B artifacts/llama.cpp/build -G Ninja \
  -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=ON -DGGML_CCACHE=OFF \
  -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_TESTS=OFF \
  -DGGML_OPENMP=ON -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_SERVER=ON
cmake --build artifacts/llama.cpp/build --parallel 3 --target llama-server
export PATH="$PWD/artifacts/llama.cpp/build/bin:$PATH"
llama-server --version
```

Run each experiment. The first run downloads and verifies a 397 MB quantized [Qwen3-0.6B](../data/README.md#local-language-model) file. Allow several minutes per run on CPU. No API credentials, GPU or remote completion service are needed. The web server and Docker image do not require llama.cpp.

```sh
npm run index:standard
npm run index:standard -- --require-pairs
```

To ask another question, reuse either index. Include `--require-pairs` to target run 2. Try asking about the bag or lithium hydroxide. Questions are limited to 400 characters.

```sh
npm run index:standard -- --query-only --question "What was the maximum allowable carbon dioxide partial pressure?"
npm run index:standard -- --require-pairs --query-only --question "Which supplies did Houston ask the crew to gather?"
```

[atlas/llama.py](../atlas/llama.py) starts an authenticated, loopback-only process on an ephemeral port for the duration of the command. It uses three threads, a single 8,192-token slot, CPU layers, reasoning disabled, temperature zero and seed 13. It stops the process on exit. The search prompt and responses are saved under `artifacts/`. Treat the local logs and cache as potentially sensitive if you supply your own questions.

## Ask new questions without rebuilding

Open **Index lab → Model audit → Ask your own** in the default app. Enter a question, choose one to eight starting entities and click **Search both**. Each search runs the native Local context builder over the corresponding seven-passage index. The displayed counts describe the selected context. Changing the number of starting entities changes the neighborhood. **Hide shared names and passages** compares exact strings and source IDs, leaving the full counts intact. **Inspect context** reveals the actual prompt tables. The JSON export includes those tables, the question, selected records and original source IDs.

With `llama-server` on PATH, choose one local service. The first launch verifies the weights and downloads them if needed. Use the loopback address in the console. To change the port, append `-- --port 4279`.

- `npm run start:model` enables **Draft with LFM2.5-230M** in Explorer. Read the [LFM Open License](https://huggingface.co/LiquidAI/LFM2.5-230M-GGUF/blob/03502067c64ce32ac4fe87b0cec0310a1a13d3e9/LICENSE) before downloading the 153 MB file. The model picks a sentence or declines. Flightpath checks for gaps and assembles excerpts. See the [prompt comparison](small-models.md#tuning-draft).
- `npm run start:qwen` enables the original Qwen3 draft, Study and Search replay on the [published tables](../public/standard-indexes.zip). There is no need to run `index:standard` first.

The [model endpoints](implementation.md#compare-the-two-standard-indexes) serve different experiments. Study uses the native Microsoft `LocalSearch` class to retrieve and generate on the unreviewed indexes. Draft summarizes the selected evidence from any Explorer method after retrieval. A [comparison of all four methods](model-methods.md) captures individual Qwen3 calls inside the native engines. All three can make mistakes. The service uses a temporary folder for the live LanceDB collections and llama.cpp log. Stop it with Ctrl+C. The default Docker, Vite and Python servers leave generation off.

![A real local model run comparing two GraphRAG contexts for the pressure limit](live-answers.jpg)

In this example, **Generate with Qwen3** returned 7.5 mm Hg on both indexes. Run 2 included an extra source, `B5328`, and spent more tokens to produce the same answer. The common `B7354` passage sets that limit. The similar number in `B7367` describes a measurement. You can also use **Ask the Explorer** to search the full archive.

To check the real Qwen3 service, run `npm run test:model` after the local model setup and Chromium installation. Playwright starts an isolated server on port 4174, generates one Explorer draft, opens an original passage and generates a new answer from each published Standard index. A second test runs Basic, Local, Global and DRIFT from **Search replay**. It checks the prompts and replies on screen against the API response and verifies the exported calls. The tests check context IDs, token usage and accessibility without requiring a particular generated sentence. Allow several minutes on CPU. The first run may download the model.

## Follow the workflow

[atlas/standard.py](../atlas/standard.py) uses the upstream `GraphRagConfig`, `api.build_index` and `api.local_search`. The [four prompts](../data/prompts/) are customized for the mission and the small model. The adapter registers the llama.cpp tokenizer and completion server and a local MiniLM embedding provider in this dedicated process.

1. The input consists of `A5934`, `A5995`, `A6017`, `A7597`, `B5328`, `B7354` and `B7367`. A call retains its time and speaker label. The script checks that each file produces one native text unit. The chunk size is 1,024 tokens with zero overlap.
2. Qwen proposes source, target and description triples. Run 2 sets `minItems` to 2 on the same JSON schema. The adapter escapes record separators, normalizes whitespace and case, drops empty fields, self-links and repeated directed pairs within a passage, and uses the endpoints as `CONCEPT` entities. It gives each edge weight 1 and joins incident descriptions for each entity. Microsoft's `GraphExtractor` parses those records with no extra gleaning pass.
3. GraphRAG finalizes the graph and applies hierarchical Leiden with seed 13 and a maximum cluster size of eight. It retains disconnected components. Covariate extraction is disabled. The workflow entry still appears in the plan. Reports use GraphRAG's response schema with one or two findings. The description summarizer only runs if its threshold is met.
4. GraphRAG generates 384-dimensional embeddings and stores them in LanceDB. Local search requests five starting entities, four ranked relationships in the neighborhood expansion and a 4,500-token context. The source and community shares are 55% and 20%. The final answer uses free-form generation. A displayed source indicates inclusion in context. It does not certify the answer.
5. The snapshot maps native human-readable IDs back to the original passages. It includes all proposed and retained links, community membership, report summaries, per-query context IDs, model and prompt digests, call counts and token usage. The two example questions read this saved JSON. The service starts Qwen3 for this experiment only on explicit launch with `--model`.

## Inspect the files

Download [the portable indexes](../public/standard-indexes.zip) from this repository or **Tables and vectors (ZIP)** in the audit. Each run includes its original six Parquet tables, the `id` and 384-dimensional `vector` columns of all three LanceDB collections as Parquet, and a `result.json` mapping native records to the archive. Creation dates and periods in the tables describe indexing time. Read the text of the transmissions for mission time. The generated descriptions and summaries contain errors.

After building both indexes locally, `npm run pack:standard` writes your own `artifacts/standard-indexes.zip`. It checks every document against the source archive, matches the tables to the run summary and verifies that the vectors cover each table’s IDs. Internal UUIDs and timestamps vary across rebuilds. The tests compare the published archive against the complete browser study.

Look in `artifacts/standard/` and `artifacts/standard-required/`.

| Path | Contents |
| --- | --- |
| `input/` | Exact seven input documents |
| `output/` | Parquet files for the six GraphRAG tables and raw extraction snapshots |
| `vectors/` | Native LanceDB indexes |
| `model-calls/` | Content-addressed model requests, schemas, responses and token counts |
| `result.json` | Compact run summary with both default queries |
| `query.json` | Most recent `--query-only` result, counting just that query's calls |
| `logs/` and `llama.log` | Pipeline and model diagnostics |

The cache reuses matching model, stage, prompt and schema inputs. To force a fresh run, move the corresponding run directory to a new name before rebuilding. Generated tokens, record order and cluster labels can vary with platform, server version and numerical differences. Inspect fresh outputs before using them to teach the exercise. Running these commands leaves the reviewed graph, browser snapshots and tests unchanged.
