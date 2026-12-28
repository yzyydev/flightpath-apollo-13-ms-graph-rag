# Flightpath on Microsoft Foundry

**Status on 28 December 2026** · The local benchmark is complete. A live Foundry model check, paired results and review are still outstanding. The public site continues to use MiniLM and extractive answers. The benchmark revision pauses automatic Vercel deployments from `main` until review.

## Where to add credentials

Deploy both models under the same resource in [Microsoft Foundry](https://ai.azure.com/). Copy the resource endpoint, the two **deployment names** and a resource key. Flightpath runs outside Foundry, so add the values where Flightpath runs.

| Server variable | Value | Vercel type |
| --- | --- | --- |
| `FOUNDRY_ENDPOINT` | `https://<resource>.services.ai.azure.com` | Config |
| `FOUNDRY_CHAT_DEPLOYMENT` | Your deployment name for `gpt-6.1-luna` | Config |
| `FOUNDRY_EMBEDDING_DEPLOYMENT` | Your deployment name for `text-embedding-3-large` | Config |
| `FOUNDRY_API_KEY` | Key from that resource | Secret |

For testing, set these in the benchmark process and run the [probe](#verify-the-microsoft-foundry-resource). For hosting, open the Vercel project’s **Settings → Environment Variables** and select the intended environment. [Secrets](https://vercel.com/docs/environment-variables/sensitive-environment-variables) are write-only. A separate benchmark process needs its own secure copy. [Existing deployments](https://vercel.com/docs/environment-variables) keep their original values.

Keep `FLIGHTPATH_SEARCH_BACKEND` unset or `local` until [release review](#private-release). Never use a `VITE_` prefix for these settings or paste keys into chat, Git or browser forms in the demo.

## What changes

Flightpath keeps the reviewed Apollo 13 graph fixed. This makes changes in retrieval and answers easier to attribute to the new models. The [Microsoft GraphRAG 3.3.0 defaults](https://github.com/microsoft/graphrag/blob/v3.3.0/packages/graphrag/graphrag/config/defaults.py#L31-L37) specify `text-embedding-3-large`. MiniLM is Flightpath’s small, local alternative.

| Stage | Current service | Foundry candidate |
| --- | --- | --- |
| Search index | 384-dimensional MiniLM | Independent 3,072-dimensional `text-embedding-3-large` index |
| Search | GraphRAG Local, Global, DRIFT and Basic | Same engines, vocabulary, retrieval budgets, graph and corpus |
| First result | Reviewed relationship statements and transcript excerpts | The selected evidence is available as soon as retrieval finishes |
| Final answer | The evidence itself | GPT-6.1 Luna can write up to two cited claims, decline or leave the original evidence visible |
| Radio and model audit | MiniLM and two saved Qwen3 experiments | Unchanged so historical studies can be reproduced |

The candidate embeds all 2,545 passages, 65 entities, 144 relationships and 14 community reports. It never mixes vector spaces. A comparison can share one question vector and identical summary work. DRIFT batches follow-up embeddings. New summary text never changes a reviewed relationship or source. **View evidence** exposes the input behind the summary. **How this answer was found** shows retrieval and synthesis time.

## Establish the baseline

Follow the [local setup](../README.md#run-it). These commands run without Foundry credentials. The last command additionally requires the [local Qwen environment](standard.md#run-locally).

```sh
uv run --locked python -m atlas.foundry benchmark --baseline-only --repeats 3
uv run --locked python -m scripts.foundry_report --baseline-only
uv run --locked python -m atlas.foundry standard --baseline-only
```

### Measured local results

These timings describe [the original measurement revision](https://github.com/yzyydev/flightpath-apollo-13-ms-graph-rag/tree/8a8de0c5fc74a5e7fd4a8f9a21a99a012a25bcb8). Rerun the paired benchmark on the release revision so the baseline and candidate share the same code and lockfile.

This run used Python 3.12, Microsoft GraphRAG 3.3.0, single-threaded BLAS and a warm process. It cleared the question-vector cache before each request and used no saved answers. The timer wraps Flightpath’s actual server search and streaming logic. Network transfer to the browser, worker startup and interface animation are measured separately. The median and nearest-rank 95th percentile below include unsuccessful lookups. The 366 searches with nonempty answers had a median of 66.8 ms and a 95th percentile of 248.9 ms.

| Local service measurement | Samples | Median | 95th percentile |
| --- | ---: | ---: | ---: |
| Single search, all modes | 480 | 51.8 ms | 242.9 ms |
| Local | 120 | 78.8 ms | 143.4 ms |
| Global | 120 | 23.8 ms | 53.0 ms |
| DRIFT | 120 | 199.0 ms | 307.6 ms |
| Basic | 120 | 16.3 ms | 40.1 ms |
| Compare, first evidence | 18 | 56.5 ms | 279.8 ms |
| Compare, all four results | 18 | 335.4 ms | 520.6 ms |

All three passes produced identical evidence and citations. Each pass included [30 published questions](../data/evaluation.psv) and [10 additional checks](../data/foundry_checks.psv). The original 120 results matched [the public evaluation](evaluation.md) in every pass. There were no search errors.

| Method | Target evidence retrieved | Target evidence cited | All targets cited | Declined when unsupported | Literal checks matched |
| --- | ---: | ---: | ---: | ---: | ---: |
| Local | 51/51 | 47/51 | 29/32 | 7/8 | 9/11 |
| Global | 38/51 | 35/51 | 18/32 | 7/8 | 7/11 |
| DRIFT | 49/51 | 45/51 | 27/32 | 7/8 | 9/11 |
| Basic | 18/51 | 12/51 | 7/32 | 7/8 | 2/11 |
| Total per pass | 156/204 | 139/204 | 81/128 | 28/32 | 27/44 |

The additional checks exposed two useful failures. Every method offered related evidence when asked to invent a tape serial number, though none invented one. All four missed the date in a paraphrased question about reaching the Pacific. These results set a baseline for testing abstention and retrieval separately. Each target is a group of acceptable source IDs. Literal checks look for expected words or numbers. They can miss paraphrases or match an irrelevant number. Neither measure establishes whether a sentence is true.

### Reading the answers

An AI reviewer read all 160 distinct results with the search method visible. This is a subjective review of the local setup. The [criteria and notes](foundry-review.csv) record what a reader could learn from each displayed answer and speaker label without opening a source. A direct answer gives all requested information. A partial answer provides useful but incomplete information. A miss includes silence, unrelated facts or an answer that omits the requested fact. The 32 unsupported cases are counted separately above. The original 30 questions are a development set, so these results have limited value for predicting performance on new topics.

| Mode | Direct | Partial | Missed |
| --- | ---: | ---: | ---: |
| Local | 28 | 3 | 1 |
| Global | 17 | 5 | 10 |
| DRIFT | 26 | 4 | 2 |
| Basic | 5 | 10 | 17 |
| All answerable cases | 76 | 22 | 30 |

Two examples show why the review matters. Basic cites the correct filter passage B7367 but returns the later pressure below 2 mm Hg. The question asks for the immediate reading of about 0.1 mm Hg. In the other direction, Basic gives the time and high reading for the oxygen gauge from a valid passage outside the reference set. The offline viewer includes these ratings only when the text, source IDs and speaker labels match the reviewed local run in every repetition. The paired review uses the same criteria with provider labels hidden.

A separate warm Chromium session measured one visit from click to a usable result. Guided Local took 357 ms. Opening Compare after the tour took 1,430 ms and reused the completed Local result. A new DRIFT question took 350 ms, followed by 537 ms to compare it. These are individual browser observations with animations and local networking. A delayed test provider exercised both rendering stages and was excluded from all measurements.

### Separate Standard indexing study

The separate seven-passage Standard study on CPU rebuilt the Qwen3 index in 83.932 s. Four passages yielded no proposed claims. The graph had 9 entities, 5 relationships and 4 reports. Local search took 9.792 s on the repair question and 8.707 s on the timing question. Qwen got hour 93 right but introduced unsupported “additional carriages” in the repair explanation. This study runs independently of normal hosted Explorer searches.

## Verify the Microsoft Foundry resource

Use a resource on `*.services.ai.azure.com`. The client accepts the resource URL, `/models`, `/api/projects/<project>` or `/openai/v1/`. It uses [Foundry Models’ OpenAI-compatible v1 route](https://github.com/microsoft/generative-ai-for-beginners/blob/899f0de456385848e639b37ec639ad6ea097f97a/20-mistral/README.md#L55-L87) on that same resource. It rejects standalone Azure OpenAI and public OpenAI hosts, HTTP, redirects, query strings, and credentials embedded in URLs. No provider discovery or fallback is enabled.

Deployment names are aliases. The probe requires the resource to return `gpt-6.1-luna` and `text-embedding-3-large`, optionally with dated revisions. The [public SDK model list](https://github.com/openai/openai-python/blob/main/src/openai/types/shared/chat_model.py) includes `gpt-6-luna`. [Microsoft’s provider tests](https://github.com/microsoft/amplifier-module-provider-openai/blob/a539e3b01e061f05110a0a25c0d171884c5cfe64/tests/test_request_policy.py#L39-L47) treat `gpt-6.1-luna` as unrecognized. Confirm availability in the actual resource. A similarly named deployment alone cannot establish identity. The probe also checks strict structured outputs, cited text, and embedding dimensions.

Use a protected process secret `FOUNDRY_API_KEY` or a file readable only by the operator outside the checkout. Choose exactly one. Keep keys out of browser configuration, commands, build arguments, Git and logs. With the file option, set these server-side values in the shell used for model calls.

```sh
export FOUNDRY_ENDPOINT='https://<resource>.services.ai.azure.com'
export FOUNDRY_CHAT_DEPLOYMENT='<exact-chat-deployment>'
export FOUNDRY_EMBEDDING_DEPLOYMENT='<exact-embedding-deployment>'
export FOUNDRY_API_KEY_FILE='/absolute/path/outside/the/repo'
uv run --locked python -m atlas.foundry probe
```

## Run the paired comparison

These commands incur model usage. Build the candidate once. Valid completed embedding batches can be reused after interruption. Start with one paired pass and inspect errors, quota and response quality before increasing repetitions.

```sh
uv run --locked python -m atlas.foundry index
uv run --locked python -m atlas.foundry benchmark
uv run --locked python -m scripts.foundry_report
uv run --locked python -m atlas.foundry standard
```

Each paired pass alternates the order of the systems and rotates the search modes. Each system performs 160 single searches and 6 four-way comparisons, including the guided question. Cloud latency, quota errors and summary timeouts count. The model probe runs before the measurement window. Calls and token usage are recorded separately for embeddings and chat. The candidate runs with live request deadlines and no automatic retries. Offline indexing permits bounded retries on throttling and temporary service errors. A later `benchmark --repeats 3` replaces the paired report. Keep a separate copy of earlier runs when comparing revisions.

Inspect the following in `artifacts/foundry/`. This directory is excluded from Git and Docker build input.

- `baseline.html` and `benchmark.html` are self-contained review pages. Choose a method, question and pass to see its measured response and read the original passages offline. For blind review, hide these pages until scoring is complete.
- `baseline.json` holds the local-only run. `benchmark.json` holds the paired run, raw results, timings, status counts, model identities, usage and candidate-minus-baseline deltas. Review error counts alongside percentiles. Final latency summaries exclude failed responses. Timing also appears per row.
- `delta.paired` compares the same question, method and pass. It counts improvements, regressions, ties and failed pairs separately, and reports the median and 95th percentile of the individual time differences. A gain means more expected sources cited or a correct decline. It still needs manual verification.
- `blind.json` presents 160 first-pass answer pairs with their references. Score both sides for correctness, relevance, coverage and citation support before looking at `key.json`. Check each number, qualification, causal claim and refusal against the [source archive](../public/archive.json). A shorter answer may legitimately cite fewer sources.
- `standard-qwen.json` and `standard-foundry.json` record independent Standard indexing experiments with the same seven passages, prompts and two Local queries. Compare empty extractions, retained links, reports, source support, timings and errors. The model tokenizers differ. The optional `standard --full-archive` performs thousands of potentially billable calls and writes an unreviewed research index. It is separate from the Explorer release.

Use `npm run build` and `uv run --locked python -m atlas.server --foundry` for a loopback-only candidate. Run `node scripts/measure-search.mjs` from another terminal against this server and repeat with the default server. Use fresh processes and identical browser conditions. The script measures click-to-evidence and, for Foundry, click-to-final and final statuses. Repeat with `--paced` to allow time for onboarding. Verify that the walkthrough still exposes A5934 and B7367 and compare all modes on a question outside the saved set.

## Private release

Keep the current site live while reviewing results. Hold a release on failed requests, unsupported answers, incorrect citations or a material quality or latency regression. Review per-method and user-visible differences alongside aggregate scores. A person must decide whether any trade-off is worthwhile. The release command cannot make that judgment.

1. Review the exact live report and run `uv run --locked python -m atlas.foundry package --reviewed <sha256>` with the digest printed by the paired benchmark. This is a separate, billable step. It checks matching code, data, model versions, deployments, index and complete measurements. It rejects mock transports, errors, failed abstentions and missing guided evidence.
2. Review all 29 × 4 startup answers in `data/foundry/`. Git ignores this directory. The [Docker build](../.dockerignore) accepts only `examples.json`, `manifest.json` and `vectors.npz` from it. Supply the reviewed bundle to the private build context separately when building from a clean clone. No key, deployment name or endpoint is required to build it. The server verifies the manifest and exact question set at startup. Run `npm run verify` and the [hosted container checks](implementation.md#public-vercel-deployment).
3. Use a separate, access-controlled deployment for Foundry review. The live demo is public. Supply the four Foundry values as server-side runtime settings, using `FOUNDRY_API_KEY` for the key. Set `FLIGHTPATH_SEARCH_BACKEND=foundry` only for the measured release. The [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration) currently disables automatic deployment from `main`. Remove the temporary `git.deploymentEnabled.main` entry in the reviewed release commit to restore the previous behavior.
4. Verify the protected staged build before promotion. Check `/api/health` on the staging deployment, both search timings and source links. For rollback, return to the last known-good deployment or restore `FLIGHTPATH_SEARCH_BACKEND=local` and rebuild. The local index remains available.

In Foundry mode the server sends questions, derived follow-ups and relevant public evidence to the selected Microsoft resource. Avoid personal or confidential input. The browser stores up to 20 searches locally. The server holds a bounded in-memory cache of query vectors indexed by digest. Chat requests set `store: false`. Check the resource’s retention rules independently. The 120-request-per-minute guard is per running server process. Use provider budgets and appropriate access controls before widening access.
